//! 把 Claude Code（终端版和 Claude 桌面版的 Code 标签页）的工作状态同步给桌宠。
//!
//! Claude Code 的 hook 把事件 POST 到本机回环端口。提示词、代码和工具结果收到后即丢弃，
//! 不落盘；工具名和参数只在内存里用来判断在做什么，会话怎么归并见 `sessions`。

mod sessions;

use std::{
    fs,
    hash::{BuildHasher, Hasher},
    io::{self, Read, Write},
    net::{Ipv4Addr, TcpListener, TcpStream},
    path::{Path, PathBuf},
    sync::{
        mpsc::{self, RecvTimeoutError},
        Mutex,
    },
    time::{Duration, Instant, SystemTime},
};

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

use sessions::{ClaudeState, ClaudeStatus, HookEvent, Sessions};

const BASE_PORT: u16 = 47621;
const PORT_TRIES: u16 = 10;
const MAX_HEADER: usize = 16 * 1024;
/// 事件里带着完整的工具参数和结果，读大文件时会有几 MB。
const MAX_BODY: usize = 16 * 1024 * 1024;
/// 写进 hook URL 的路径，也是卸载时识别「我们自己的条目」的唯一标记。
const HOOK_PATH: &str = "/yierbubu/claude";
const TOKEN_HEADER: &str = "X-Yierbubu-Token";
const BACKUP_SUFFIX: &str = "yierbubu-bak";
const HOOK_EVENTS: [&str; 13] = [
    "UserPromptSubmit",
    "PreToolUse",
    "PermissionRequest",
    "Notification",
    "PostToolUse",
    "PostToolUseFailure",
    "PermissionDenied",
    "PostToolBatch",
    "SubagentStop",
    "Stop",
    "StopFailure",
    "Interrupt",
    "SessionEnd",
];

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum HookInstall {
    Installed,
    /// 装过，但端口或口令和当前不一致，需要重新安装。
    Outdated,
    Missing,
    Unreadable,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeBridgeInfo {
    status: ClaudeStatus,
    listening: bool,
    hooks: HookInstall,
    settings_path: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(default)]
struct BridgeConfig {
    port: u16,
    token: String,
    enabled: bool,
}

impl Default for BridgeConfig {
    fn default() -> Self {
        Self {
            port: BASE_PORT,
            token: random_token(),
            enabled: true,
        }
    }
}

struct Inner {
    config: BridgeConfig,
    config_path: PathBuf,
    listening: Option<u16>,
    sessions: Sessions,
    published: ClaudeStatus,
    /// 会话有变化时叫醒计时线程，重新算下一次到期。
    wake: mpsc::Sender<()>,
}

impl Inner {
    fn status(&self) -> ClaudeStatus {
        self.sessions.status(Instant::now(), self.config.enabled)
    }

    fn save_config(&self) -> io::Result<()> {
        write_atomically(&self.config_path, &serde_json::to_vec_pretty(&self.config)?)
    }
}

pub struct ClaudeBridge(Mutex<Inner>);

pub fn start(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let config_path = app.path().app_config_dir()?.join("claude-bridge.json");
    let mut config = fs::read(&config_path)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<BridgeConfig>(&bytes).ok())
        .unwrap_or_default();
    if config.token.len() < 16 {
        config.token = random_token();
    }

    // 先试上次的端口，hook 里写的就是它；被占用时再依次往后找。
    let candidates = std::iter::once(config.port)
        .chain((0..PORT_TRIES).map(|offset| BASE_PORT + offset));
    let mut listener = None;
    for port in candidates {
        if let Ok(bound) = TcpListener::bind((Ipv4Addr::LOCALHOST, port)) {
            listener = Some((bound, port));
            break;
        }
    }
    let listening = listener.as_ref().map(|(_, port)| *port);
    if let Some(port) = listening {
        config.port = port;
    } else {
        eprintln!("Claude 联动：{BASE_PORT} 起的 {PORT_TRIES} 个端口都被占用");
    }

    let (wake, woken) = mpsc::channel();
    let sessions = Sessions::default();
    let inner = Inner {
        published: sessions.status(Instant::now(), config.enabled),
        config,
        config_path,
        listening,
        sessions,
        wake,
    };
    if let Err(error) = inner.save_config() {
        eprintln!("保存 Claude 联动配置失败: {error}");
    }
    app.manage(ClaudeBridge(Mutex::new(inner)));

    if let Some((listener, _)) = listener {
        let handle = app.clone();
        std::thread::Builder::new()
            .name("claude-bridge".into())
            .spawn(move || {
                for stream in listener.incoming().flatten() {
                    if let Err(error) = serve(&handle, stream) {
                        if !matches!(error.kind(), io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut) {
                            eprintln!("Claude 联动请求失败: {error}");
                        }
                    }
                }
            })?;
    }

    let handle = app.clone();
    std::thread::Builder::new()
        .name("claude-bridge-expiry".into())
        .spawn(move || loop {
            // 没有会话时一直睡着，不轮询。
            let deadline = {
                let bridge = handle.state::<ClaudeBridge>();
                let inner = bridge.0.lock().unwrap();
                inner.sessions.next_deadline(Instant::now())
            };
            let wait = match deadline {
                Some(at) => woken.recv_timeout(at.saturating_duration_since(Instant::now())),
                None => woken.recv().map_err(|_| RecvTimeoutError::Disconnected),
            };
            match wait {
                Ok(()) => {}
                Err(RecvTimeoutError::Timeout) => {
                    let bridge = handle.state::<ClaudeBridge>();
                    let mut inner = bridge.0.lock().unwrap();
                    inner.sessions.expire(Instant::now());
                    let changed = publish(&handle, &mut inner);
                    drop(inner);
                    if changed {
                        refresh_menu(&handle);
                    }
                }
                Err(RecvTimeoutError::Disconnected) => break,
            }
        })?;
    Ok(())
}

fn serve(app: &AppHandle, mut stream: TcpStream) -> io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(1)))?;
    stream.set_write_timeout(Some(Duration::from_secs(1)))?;
    let mut buffer = Vec::with_capacity(2048);
    let mut chunk = [0u8; 4096];
    let header_end = loop {
        let read = stream.read(&mut chunk)?;
        if read == 0 {
            return Ok(());
        }
        buffer.extend_from_slice(&chunk[..read]);
        if let Some(index) = buffer.windows(4).position(|w| w == b"\r\n\r\n") {
            break index + 4;
        }
        if buffer.len() > MAX_HEADER {
            return respond(&mut stream, "431 Request Header Fields Too Large");
        }
    };

    let Ok(head) = std::str::from_utf8(&buffer[..header_end]) else {
        return respond(&mut stream, "400 Bad Request");
    };
    let mut lines = head.split("\r\n");
    let mut request = lines.next().unwrap_or_default().split(' ');
    let (method, path) = (request.next().unwrap_or_default(), request.next().unwrap_or_default());
    let mut content_length = 0usize;
    let mut token = None;
    let mut has_origin = false;
    for line in lines {
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        let value = value.trim();
        if name.eq_ignore_ascii_case("content-length") {
            content_length = value.parse().unwrap_or(usize::MAX);
        } else if name.eq_ignore_ascii_case(TOKEN_HEADER) {
            token = Some(value.to_owned());
        } else if name.eq_ignore_ascii_case("origin") {
            has_origin = true;
        }
    }

    if method != "POST" || path != HOOK_PATH {
        return respond(&mut stream, "404 Not Found");
    }
    // 浏览器里的网页总会带 Origin，借此挡住本机网页伪造事件。
    if has_origin {
        return respond(&mut stream, "403 Forbidden");
    }
    let bridge = app.state::<ClaudeBridge>();
    let expected = bridge.0.lock().unwrap().config.token.clone();
    if !token.is_some_and(|token| constant_time_eq(token.as_bytes(), expected.as_bytes())) {
        return respond(&mut stream, "401 Unauthorized");
    }
    if content_length > MAX_BODY {
        return respond(&mut stream, "413 Payload Too Large");
    }

    let mut body = buffer.split_off(header_end);
    while body.len() < content_length {
        let read = stream.read(&mut chunk)?;
        if read == 0 {
            break;
        }
        body.extend_from_slice(&chunk[..read]);
    }
    body.truncate(content_length);
    // 先回应，hook 永远不用等桌宠处理。
    respond(&mut stream, "200 OK")?;
    drop(stream);

    if let Ok(event) = serde_json::from_slice::<HookEvent>(&body) {
        apply(app, event);
    }
    Ok(())
}

fn respond(stream: &mut TcpStream, status: &str) -> io::Result<()> {
    write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
    )?;
    stream.flush()
}

fn apply(app: &AppHandle, event: HookEvent) {
    let bridge = app.state::<ClaudeBridge>();
    let mut inner = bridge.0.lock().unwrap();
    if !inner.config.enabled {
        return;
    }
    let done = inner.sessions.apply(event, Instant::now());
    let changed = publish(app, &mut inner);
    let _ = inner.wake.send(());
    drop(inner);
    if let Some(done) = done {
        let _ = app.emit_to("main", "claude-done", done);
    }
    if changed {
        refresh_menu(app);
    }
}

/// 状态有变化时推送给桌宠，返回托盘文字是否需要刷新。
fn publish(app: &AppHandle, inner: &mut Inner) -> bool {
    let status = inner.status();
    if status == inner.published {
        return false;
    }
    let label_changed = menu_label(&status) != menu_label(&inner.published);
    inner.published = status.clone();
    let _ = app.emit_to("main", "claude-status", status);
    label_changed
}

fn refresh_menu(app: &AppHandle) {
    #[cfg(any(windows, target_os = "macos"))]
    if let Err(error) = crate::desktop::refresh_tray_menu(app) {
        eprintln!("failed to refresh tray menu: {error}");
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    let _ = app;
}

fn menu_label(status: &ClaudeStatus) -> String {
    if !status.enabled {
        return "Claude：未连接".into();
    }
    match status.state {
        ClaudeState::Idle => "Claude：空闲".into(),
        ClaudeState::Attention | ClaudeState::Waiting => "Claude：等你确认".into(),
        ClaudeState::Busy if status.active_count > 1 => {
            format!("Claude：{} 个会话进行中", status.active_count)
        }
        ClaudeState::Busy => "Claude：工作中".into(),
    }
}

/// 托盘 / 右键菜单用：（是否连接，状态文字）。
pub fn menu_state(app: &AppHandle) -> (bool, String) {
    let Some(bridge) = app.try_state::<ClaudeBridge>() else {
        return (false, "Claude：不可用".into());
    };
    let inner = bridge.0.lock().unwrap();
    let label = if inner.listening.is_none() {
        "Claude：端口被占用".into()
    } else {
        menu_label(&inner.published)
    };
    (inner.config.enabled, label)
}

pub fn set_enabled(app: &AppHandle, enabled: bool) -> Result<(), String> {
    let bridge = app.state::<ClaudeBridge>();
    let mut inner = bridge.0.lock().unwrap();
    if inner.config.enabled == enabled {
        return Ok(());
    }
    inner.config.enabled = enabled;
    if let Err(error) = inner.save_config() {
        inner.config.enabled = !enabled;
        return Err(error.to_string());
    }
    if !enabled {
        inner.sessions.clear();
    }
    publish(app, &mut inner);
    drop(inner);
    refresh_menu(app);
    Ok(())
}

#[tauri::command]
pub fn get_claude_status(bridge: State<'_, ClaudeBridge>) -> ClaudeStatus {
    bridge.0.lock().unwrap().published.clone()
}

#[tauri::command]
pub fn get_claude_bridge(bridge: State<'_, ClaudeBridge>) -> ClaudeBridgeInfo {
    info(&bridge)
}

#[tauri::command]
pub fn set_claude_enabled(
    window: WebviewWindow,
    bridge: State<'_, ClaudeBridge>,
    enabled: bool,
) -> Result<ClaudeBridgeInfo, String> {
    if window.label() != "settings" {
        return Err("请从桌宠设置调整 Claude 联动".into());
    }
    set_enabled(window.app_handle(), enabled)?;
    Ok(info(&bridge))
}

/// 把 hook 合并写入（或从中移除）Claude Code 的全局 settings.json。设置页会先请用户确认。
#[tauri::command]
pub fn set_claude_hooks(
    window: WebviewWindow,
    bridge: State<'_, ClaudeBridge>,
    install: bool,
) -> Result<ClaudeBridgeInfo, String> {
    if window.label() != "settings" {
        return Err("请从桌宠设置安装 Claude 钩子".into());
    }
    let path = claude_settings_path().ok_or("找不到用户主目录")?;
    // 有人把 settings.json 链接到自己的配置仓库，改真正的文件，别把链接换掉。
    let path = fs::canonicalize(&path).unwrap_or(path);
    let (url, token) = {
        let inner = bridge.0.lock().unwrap();
        let port = inner.listening.ok_or("桌宠没能监听本机端口，请重启 YIERBUBU 后再试")?;
        (hook_url(port), inner.config.token.clone())
    };
    let mut settings = match fs::read(&path) {
        Ok(bytes) => {
            let value: Value = serde_json::from_slice(&bytes)
                .map_err(|error| format!("{} 不是有效的 JSON：{error}", path.display()))?;
            if !value.is_object() {
                return Err(format!("{} 的格式无法识别", path.display()));
            }
            fs::copy(&path, backup_path(&path)).map_err(|error| format!("备份失败：{error}"))?;
            value
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => {
            if !install {
                return Ok(info(&bridge));
            }
            json!({})
        }
        Err(error) => return Err(error.to_string()),
    };
    remove_our_hooks(&mut settings);
    if install {
        add_our_hooks(&mut settings, &url, &token);
    }
    let mut text = serde_json::to_string_pretty(&settings).map_err(|error| error.to_string())?;
    text.push('\n');
    write_atomically(&path, text.as_bytes()).map_err(|error| error.to_string())?;
    Ok(info(&bridge))
}

fn info(bridge: &ClaudeBridge) -> ClaudeBridgeInfo {
    let inner = bridge.0.lock().unwrap();
    let path = claude_settings_path();
    let hooks = match &path {
        None => HookInstall::Unreadable,
        Some(path) => inspect_hooks(path, inner.listening.map(hook_url), &inner.config.token),
    };
    ClaudeBridgeInfo {
        status: inner.published.clone(),
        listening: inner.listening.is_some(),
        hooks,
        settings_path: path.map(|path| path.display().to_string()),
    }
}

fn hook_url(port: u16) -> String {
    format!("http://127.0.0.1:{port}{HOOK_PATH}")
}

fn claude_settings_path() -> Option<PathBuf> {
    if let Some(dir) = std::env::var_os("CLAUDE_CONFIG_DIR").filter(|dir| !dir.is_empty()) {
        return Some(PathBuf::from(dir).join("settings.json"));
    }
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .filter(|home| !home.is_empty())?;
    Some(PathBuf::from(home).join(".claude").join("settings.json"))
}

fn backup_path(path: &Path) -> PathBuf {
    let mut name = path.file_name().unwrap_or_default().to_os_string();
    name.push(".");
    name.push(BACKUP_SUFFIX);
    path.with_file_name(name)
}

fn is_our_hook(hook: &Value) -> bool {
    ["url", "command"].into_iter().any(|field| {
        hook.get(field)
            .and_then(Value::as_str)
            .is_some_and(|value| value.contains(HOOK_PATH))
    })
}

/// 桌宠没开时 HTTP hook 每次都会在 Claude 里显示一条报错，curl 则可以安静地放过。
#[cfg(not(windows))]
fn our_hook(url: &str, token: &str) -> Value {
    json!({
        "type": "command",
        // 不能有任何输出：UserPromptSubmit 的 stdout 会被当成上下文交给 Claude。
        "command": format!(
            "curl -s -m 1 --noproxy '*' -o /dev/null -H 'Expect:' -H '{TOKEN_HEADER}: {token}' --data-binary @- '{url}' 2>/dev/null || true"
        ),
        "timeout": 2,
    })
}

// Windows 上 hook 可能跑在 Git Bash 或 PowerShell 里，写法不通用，仍用 HTTP。
#[cfg(windows)]
fn our_hook(url: &str, token: &str) -> Value {
    json!({
        "type": "http",
        "url": url,
        "headers": { TOKEN_HEADER: token },
        "timeout": 1,
    })
}

fn add_our_hooks(settings: &mut Value, url: &str, token: &str) {
    let root = settings.as_object_mut().expect("checked to be an object");
    let hooks = root
        .entry("hooks")
        .or_insert_with(|| Value::Object(Map::new()));
    if !hooks.is_object() {
        *hooks = Value::Object(Map::new());
    }
    let hooks = hooks.as_object_mut().unwrap();
    for event in HOOK_EVENTS {
        let entries = hooks
            .entry(event)
            .or_insert_with(|| Value::Array(Vec::new()));
        if !entries.is_array() {
            *entries = Value::Array(Vec::new());
        }
        // 追加在用户已有的 hook 后面，不动它们。
        entries
            .as_array_mut()
            .unwrap()
            .push(json!({ "hooks": [our_hook(url, token)] }));
    }
}

fn remove_our_hooks(settings: &mut Value) {
    let Some(hooks) = settings.get_mut("hooks").and_then(Value::as_object_mut) else {
        return;
    };
    for entries in hooks.values_mut() {
        let Some(entries) = entries.as_array_mut() else {
            continue;
        };
        entries.retain_mut(|entry| {
            let Some(list) = entry.get_mut("hooks").and_then(Value::as_array_mut) else {
                return true;
            };
            let before = list.len();
            list.retain(|hook| !is_our_hook(hook));
            // 只删除因为去掉我们的 hook 而变空的条目。
            !(before > 0 && list.is_empty())
        });
    }
    hooks.retain(|_, entries| !entries.as_array().is_some_and(Vec::is_empty));
    if hooks.is_empty() {
        settings.as_object_mut().unwrap().remove("hooks");
    }
}

fn inspect_hooks(path: &Path, url: Option<String>, token: &str) -> HookInstall {
    let settings: Value = match fs::read(path) {
        Ok(bytes) => match serde_json::from_slice(&bytes) {
            Ok(value) => value,
            Err(_) => return HookInstall::Unreadable,
        },
        Err(error) if error.kind() == io::ErrorKind::NotFound => return HookInstall::Missing,
        Err(_) => return HookInstall::Unreadable,
    };
    let expected = url.map(|url| our_hook(&url, token));
    let mut found_any = false;
    let mut all_current = true;
    for event in HOOK_EVENTS {
        let ours: Vec<&Value> = settings
            .pointer(&format!("/hooks/{event}"))
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|entry| entry.get("hooks").and_then(Value::as_array))
            .flatten()
            .filter(|hook| is_our_hook(hook))
            .collect();
        found_any |= !ours.is_empty();
        all_current &= ours.len() == 1 && expected.as_ref() == Some(ours[0]);
    }
    match (found_any, all_current) {
        (false, _) => HookInstall::Missing,
        (true, true) => HookInstall::Installed,
        (true, false) => HookInstall::Outdated,
    }
}

pub(crate) fn write_atomically(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if let Some(directory) = path.parent() {
        fs::create_dir_all(directory)?;
    }
    let temp = path.with_extension(format!("{}.tmp", std::process::id()));
    fs::write(&temp, bytes)?;
    // 文件里有口令：沿用原来的权限，新文件只给自己读。
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = fs::metadata(path).map_or(0o600, |meta| meta.permissions().mode());
        fs::set_permissions(&temp, fs::Permissions::from_mode(mode))?;
    }
    fs::rename(&temp, path)
}

fn random_token() -> String {
    // RandomState 的种子来自系统随机数；拼两段得到 128 位口令，足够防本机伪造。
    let nanos = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map_or(0, |time| time.as_nanos());
    (0..2u64)
        .map(|round| {
            let mut hasher = std::collections::hash_map::RandomState::new().build_hasher();
            hasher.write_u64(round);
            hasher.write_u128(nanos);
            hasher.write_u32(std::process::id());
            format!("{:016x}", hasher.finish())
        })
        .collect()
}

pub(crate) fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn install_then_uninstall_keeps_user_hooks() {
        let mut settings = json!({
            "model": "opus",
            "hooks": {
                "Stop": [{ "hooks": [{ "type": "command", "command": "it2 handle-agent-hook" }] }]
            }
        });
        let original = settings.clone();
        add_our_hooks(&mut settings, &hook_url(BASE_PORT), "token");
        let stop = settings.pointer("/hooks/Stop").unwrap().as_array().unwrap();
        assert_eq!(stop.len(), 2);
        assert_eq!(stop[0], original.pointer("/hooks/Stop/0").unwrap().clone());
        assert!(settings.pointer("/hooks/SessionEnd").is_some());

        remove_our_hooks(&mut settings);
        assert_eq!(settings, original);
    }

    #[test]
    fn uninstall_drops_empty_hooks_object() {
        let mut settings = json!({ "model": "opus" });
        add_our_hooks(&mut settings, &hook_url(BASE_PORT), "token");
        remove_our_hooks(&mut settings);
        assert_eq!(settings, json!({ "model": "opus" }));
    }

    #[test]
    fn reinstall_replaces_old_http_hooks() {
        let mut settings = json!({ "hooks": { "Stop": [{ "hooks": [{
            "type": "http", "url": hook_url(BASE_PORT), "headers": { TOKEN_HEADER: "old" },
        }] }] } });
        remove_our_hooks(&mut settings);
        add_our_hooks(&mut settings, &hook_url(BASE_PORT), "new");
        assert_eq!(settings.pointer("/hooks/Stop").unwrap().as_array().unwrap().len(), 1);
    }

    #[test]
    fn detects_installed_and_outdated_hooks() {
        let path = std::env::temp_dir().join(format!("yierbubu-hooks-{}.json", random_token()));
        let url = hook_url(BASE_PORT);
        assert!(inspect_hooks(&path, Some(url.clone()), "a") == HookInstall::Missing);
        let mut settings = json!({});
        add_our_hooks(&mut settings, &url, "a");
        write_atomically(&path, settings.to_string().as_bytes()).unwrap();
        assert!(inspect_hooks(&path, Some(url.clone()), "a") == HookInstall::Installed);
        assert!(inspect_hooks(&path, Some(url), "b") == HookInstall::Outdated);
        fs::write(&path, "{").unwrap();
        assert!(inspect_hooks(&path, None, "a") == HookInstall::Unreadable);
        fs::remove_file(&path).unwrap();
    }
}
