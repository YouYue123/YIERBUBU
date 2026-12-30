//! 双人互动：同一个 Wi-Fi 下的两只桌宠互相串门、贴便利贴、送爱心，还有一本共用的小本本。
//!
//! 没有服务器，两台电脑直接用 UDP 说话；没配对时不开端口也不发包。协议见 `engine`。

mod engine;
mod memos;

use std::{
    io,
    net::{IpAddr, Ipv4Addr, SocketAddr, SocketAddrV4},
    path::{Path, PathBuf},
    sync::Mutex,
    time::{Duration, Instant},
};

use serde::Serialize;
use socket2::{Domain, Protocol, Socket, Type};
use tauri::{async_runtime, AppHandle, Emitter, Manager, State, WebviewWindow};
use tokio::{
    net::UdpSocket,
    sync::{mpsc, oneshot},
};

use crate::{
    claude_bridge::write_atomically,
    desktop::{Character, Desktop},
};
pub use engine::{clean, random_id, unix_ms, Action, Prank};
use engine::{Config, Engine, Outcome, Output, PORT};
use memos::{Book, Memo};

const MAX_PACKET: usize = 4096;
const BLOCKED: &str =
    "发不出去。请确认已连上 Wi-Fi，并在系统里允许 YIERBUBU 访问本地网络（macOS：隐私与安全性 → 本地网络）。";

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Mode {
    #[default]
    Off,
    Hosting,
    Joining,
    Paired,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LanStatus {
    mode: Mode,
    code: Option<String>,
    peer_name: Option<String>,
    peer_character: Option<Character>,
    online: bool,
    quiet: bool,
    outdated: bool,
    unread: usize,
    notice: Option<String>,
}

impl LanStatus {
    fn of(engine: &Engine, blocked: bool) -> Self {
        let peer = engine.config.peer.as_ref();
        Self {
            mode: if peer.is_some() {
                Mode::Paired
            } else if engine.hosting_code().is_some() {
                Mode::Hosting
            } else if engine.joining() {
                Mode::Joining
            } else {
                Mode::Off
            },
            code: engine.hosting_code().map(str::to_owned),
            peer_name: peer.map(|peer| peer.name.clone()).filter(|name| !name.is_empty()),
            peer_character: peer.map(|peer| peer.character),
            online: engine.online(),
            quiet: engine.config.quiet,
            outdated: engine.outdated(),
            unread: engine.book.unread(),
            notice: if blocked { Some(BLOCKED) } else { engine.notice }.map(str::to_owned),
        }
    }
}

enum Command {
    Host,
    Join { code: String, ip: Option<IpAddr> },
    Cancel,
    Unpair,
    Quiet(bool),
    Act(Action),
    /// 回复有没有存好。
    Memo { change: MemoChange, reply: oneshot::Sender<bool> },
}

enum MemoChange {
    Write { text: String, for_self: bool },
    Delete(String),
    Undo(String),
    Read(Vec<String>),
}

pub struct Lan {
    commands: mpsc::UnboundedSender<Command>,
    status: Mutex<LanStatus>,
    memos: Mutex<Vec<MemoView>>,
}

/// 小本本窗口里的一张。
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct MemoView {
    id: String,
    mine: bool,
    for_self: bool,
    character: Character,
    text: String,
    at: u64,
    unread: bool,
    /// 还没送到对方那里。
    waiting: bool,
    /// 对方的本子里也有（或将会有）。
    shared: bool,
}

fn memo_views(engine: &Engine) -> Vec<MemoView> {
    let view = |memo: &Memo| {
        let shared = engine.config.peer.as_ref().is_some_and(|peer| memo.shared_with(&peer.id));
        MemoView {
            id: memo.id.clone(),
            mine: memo.mine,
            for_self: memo.for_self,
            character: memo.character,
            text: memo.text.clone(),
            at: memo.at,
            unread: memo.unread(),
            waiting: shared && !memo.synced(),
            shared,
        }
    };
    engine.book.memos.iter().filter(|memo| !memo.deleted).map(view).collect()
}

/// 网络循环和应用之间的接口，测试里换成假的。
trait Shell: Send + 'static {
    fn local(&self) -> (Character, bool);
    fn incoming(&self, action: Action, from: Character);
    fn sent(&self, action: Action, outcome: Outcome);
    fn status(&self, status: LanStatus);
    fn save(&self, config: &Config);
    /// 小本本变了；返回有没有存好。
    fn memos(&self, engine: &Engine) -> bool;
    fn memo_gone(&self, id: &str);
}

struct AppShell {
    app: AppHandle,
    config_path: PathBuf,
    memos_path: PathBuf,
}

#[derive(Clone, Serialize)]
struct Incoming {
    #[serde(flatten)]
    action: Action,
    from: Character,
}

#[derive(Clone, Serialize)]
struct Sent {
    #[serde(flatten)]
    action: Action,
    outcome: Outcome,
}

impl Shell for AppShell {
    fn local(&self) -> (Character, bool) {
        self.app.state::<Desktop>().lan_presence()
    }

    fn incoming(&self, action: Action, from: Character) {
        let _ = self.app.emit_to("main", "lan-incoming", Incoming { action, from });
    }

    fn sent(&self, action: Action, outcome: Outcome) {
        let _ = self.app.emit_to("main", "lan-sent", Sent { action, outcome });
    }

    fn status(&self, status: LanStatus) {
        let lan = self.app.state::<Lan>();
        let menu_changed = {
            let mut current = lan.status.lock().unwrap();
            let changed = menu_state(&current) != menu_state(&status);
            *current = status;
            changed
        };
        if menu_changed {
            #[cfg(any(windows, target_os = "macos"))]
            if let Err(error) = crate::desktop::refresh_tray_menu(&self.app) {
                eprintln!("failed to refresh tray menu: {error}");
            }
        }
    }

    fn save(&self, config: &Config) {
        if let Err(error) = save_config(&self.config_path, config) {
            eprintln!("保存双人互动配置失败: {error}");
        }
    }

    fn memos(&self, engine: &Engine) -> bool {
        *self.app.state::<Lan>().memos.lock().unwrap() = memo_views(engine);
        let _ = self.app.emit_to("memo", "memos-changed", ());
        engine
            .book
            .save(&self.memos_path)
            .inspect_err(|error| eprintln!("保存小本本失败: {error}"))
            .is_ok()
    }

    fn memo_gone(&self, id: &str) {
        let _ = self.app.emit_to("main", "memo-gone", id);
    }
}

fn save_config(path: &Path, config: &Config) -> io::Result<()> {
    write_atomically(path, &serde_json::to_vec_pretty(config)?)
}

pub fn start(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let directory = app.path().app_config_dir()?;
    let (config_path, memos_path) = (directory.join("lan.json"), directory.join("memos.json"));
    let config = std::fs::read(&config_path)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Config>(&bytes).ok())
        .unwrap_or_default();
    let mut engine = Engine::new(config, computer_name(), Instant::now());
    engine.book = Book::load(&memos_path, unix_ms());
    let (commands, inbox) = mpsc::unbounded_channel();
    app.manage(Lan {
        commands,
        status: Mutex::new(LanStatus::of(&engine, false)),
        memos: Mutex::new(memo_views(&engine)),
    });
    let shell = AppShell { app: app.clone(), config_path, memos_path };
    async_runtime::spawn(run(engine, inbox, shell));
    Ok(())
}

struct Net {
    /// 固定端口，收广播；同一台电脑上开两只桌宠也能共用。
    shared: Option<UdpSocket>,
    /// 自己的端口，收发都走它。
    direct: UdpSocket,
}

impl Net {
    fn open() -> io::Result<Self> {
        let shared = bind(PORT, true)
            .inspect_err(|error| eprintln!("双人互动：打不开 {PORT} 端口: {error}"))
            .ok();
        Ok(Self { shared, direct: bind(0, false)? })
    }

    async fn broadcast(&self, data: &[u8]) -> bool {
        let mut sent = false;
        for ip in broadcast_addresses() {
            sent |= self.direct.send_to(data, (ip, PORT)).await.is_ok();
        }
        sent
    }
}

fn bind(port: u16, share: bool) -> io::Result<UdpSocket> {
    let socket = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP))?;
    if share {
        socket.set_reuse_address(true)?;
        #[cfg(unix)]
        socket.set_reuse_port(true)?;
    }
    socket.set_broadcast(true)?;
    socket.set_nonblocking(true)?;
    socket.bind(&SocketAddr::V4(SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, port)).into())?;
    UdpSocket::from_std(socket.into())
}

fn local_ipv4() -> Vec<if_addrs::Ifv4Addr> {
    if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter(|interface| !interface.is_p2p())
        .filter_map(|interface| match interface.addr {
            if_addrs::IfAddr::V4(address) if !address.is_loopback() && !address.is_link_local() => Some(address),
            _ => None,
        })
        .collect()
}

/// 开着 VPN 时 255.255.255.255 可能走错网卡，所以每块网卡的子网广播地址也各发一份。
fn broadcast_addresses() -> Vec<Ipv4Addr> {
    let mut addresses: Vec<_> = local_ipv4().into_iter().filter_map(|address| address.broadcast).collect();
    addresses.push(Ipv4Addr::BROADCAST);
    addresses.sort_unstable();
    addresses.dedup();
    addresses
}

async fn receive(socket: Option<&UdpSocket>, buffer: &mut [u8]) -> (usize, SocketAddr) {
    let Some(socket) = socket else {
        return std::future::pending().await;
    };
    loop {
        match socket.recv_from(buffer).await {
            Ok(received) => return received,
            // Windows 会把「对方端口没开」当成接收错误报回来，歇一下接着收。
            Err(_) => tokio::time::sleep(Duration::from_millis(50)).await,
        }
    }
}

async fn wait_until(wake: Option<Instant>) {
    match wake {
        Some(at) => tokio::time::sleep_until(at.into()).await,
        None => std::future::pending().await,
    }
}

async fn run(mut engine: Engine, mut inbox: mpsc::UnboundedReceiver<Command>, shell: impl Shell) {
    let mut net: Option<Net> = None;
    let mut blocked = false;
    let mut waiting: Vec<(u64, Action)> = Vec::new();
    let (mut shared_buffer, mut direct_buffer) = ([0u8; MAX_PACKET], [0u8; MAX_PACKET]);
    loop {
        if !engine.active() {
            net = None;
            blocked = false;
        } else if net.is_none() {
            match Net::open() {
                Ok(opened) => net = Some(opened),
                Err(error) => eprintln!("双人互动：打不开网络: {error}"),
            }
        }

        let sockets = net.as_ref();
        let event = tokio::select! {
            command = inbox.recv() => match command {
                Some(command) => Event::Command(command),
                None => return,
            },
            (length, from) = receive(sockets.and_then(|net| net.shared.as_ref()), &mut shared_buffer) => {
                Event::Packet(from, shared_buffer[..length].to_vec())
            }
            (length, from) = receive(sockets.map(|net| &net.direct), &mut direct_buffer) => {
                Event::Packet(from, direct_buffer[..length].to_vec())
            }
            () = wait_until(engine.next_wake()) => Event::Tick,
        };

        let now = Instant::now();
        let (character, hidden) = shell.local();
        engine.set_local(character, hidden);
        let mut changed = false;
        let mut saved = true;
        let mut memo_reply = None;
        match event {
            Event::Tick => engine.tick(now),
            Event::Packet(from, data) => engine.receive(now, from, &data),
            Event::Command(command) => match command {
                Command::Host => engine.host(now),
                Command::Join { code, ip } => engine.join(now, &code, ip),
                Command::Cancel => engine.cancel_pairing(),
                Command::Unpair => engine.unpair(),
                Command::Quiet(quiet) => engine.set_quiet(quiet),
                Command::Act(action) => {
                    let seq = engine.act(now, action.clone());
                    if action != Action::Rub {
                        waiting.push((seq, action));
                    }
                }
                Command::Memo { change, reply } => {
                    let at = unix_ms();
                    match change {
                        MemoChange::Write { text, for_self } => engine.write_memo(now, at, &text, for_self),
                        MemoChange::Delete(id) => engine.delete_memo(now, at, &id),
                        MemoChange::Undo(id) => engine.undo_delete_memo(now, at, &id),
                        MemoChange::Read(ids) => engine.read_memos(&ids),
                    }
                    memo_reply = Some(reply);
                }
            },
        }

        // 刚开始配对时第一批包就要用到网络。
        if net.is_none() && engine.active() {
            net = Net::open().ok();
        }
        for output in engine.drain() {
            match output {
                Output::Send { to, data } => {
                    if let Some(net) = &net {
                        let _ = net.direct.send_to(&data, to).await;
                    }
                }
                Output::Broadcast { data } => {
                    let sent = match &net {
                        Some(net) => net.broadcast(&data).await,
                        None => false,
                    };
                    changed |= blocked == sent;
                    blocked = !sent;
                }
                Output::Incoming { action, from } => shell.incoming(action, from),
                Output::Delivered { seq, outcome } => {
                    if let Some(index) = waiting.iter().position(|(waiting, ..)| *waiting == seq) {
                        let (_, action) = waiting.remove(index);
                        shell.sent(action, outcome);
                    }
                }
                Output::Changed => changed = true,
                Output::Save => shell.save(&engine.config),
                Output::Memos => {
                    saved = shell.memos(&engine);
                    changed = true;
                }
                Output::MemoArrived { id, text } => {
                    shell.sent(Action::Note { id: Some(id), text }, Outcome::Shown);
                }
                Output::MemoGone { id } => shell.memo_gone(&id),
            }
        }
        if let Some(reply) = memo_reply {
            let _ = reply.send(saved);
        }
        if engine.online() && blocked {
            blocked = false;
            changed = true;
        }
        if changed {
            shell.status(LanStatus::of(&engine, blocked));
        }
    }
}

enum Event {
    Command(Command),
    Packet(SocketAddr, Vec<u8>),
    Tick,
}

/// 只在加密后的消息里告诉已配对的对方。
fn computer_name() -> String {
    #[cfg(windows)]
    let name = std::env::var("COMPUTERNAME").unwrap_or_default();
    #[cfg(target_os = "macos")]
    let name = {
        let mut buffer = [0u8; 256];
        // SAFETY: 缓冲区可写，长度少传一个字节，保证结尾有 0。
        let failed = unsafe { libc::gethostname(buffer.as_mut_ptr().cast(), buffer.len() - 1) } != 0;
        let end = buffer.iter().position(|byte| *byte == 0).unwrap_or(0);
        if failed { String::new() } else { String::from_utf8_lossy(&buffer[..end]).into_owned() }
    };
    #[cfg(not(any(windows, target_os = "macos")))]
    let name = String::new();
    name.trim_end_matches(".local").to_owned()
}

/// 菜单要用到的部分。
#[derive(Clone, Copy, Default, PartialEq, Eq)]
pub struct MenuState {
    pub paired: bool,
    pub online: bool,
    pub quiet: bool,
    /// 小本本里 TA 写来还没看的。
    pub unread: usize,
}

fn menu_state(status: &LanStatus) -> MenuState {
    MenuState {
        paired: status.mode == Mode::Paired,
        online: status.online,
        quiet: status.quiet,
        unread: status.unread,
    }
}

pub fn menu(app: &AppHandle) -> MenuState {
    app.try_state::<Lan>().map_or_else(MenuState::default, |lan| menu_state(&lan.status.lock().unwrap()))
}

pub fn send(app: &AppHandle, action: Action) {
    command(app, Command::Act(action));
}

pub fn toggle_quiet(app: &AppHandle) {
    command(app, Command::Quiet(!menu(app).quiet));
}

fn command(app: &AppHandle, command: Command) {
    if let Some(lan) = app.try_state::<Lan>() {
        let _ = lan.commands.send(command);
    }
}

fn from_settings(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == "settings" {
        Ok(())
    } else {
        Err("请从桌宠设置调整双人互动".into())
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LanInfo {
    #[serde(flatten)]
    status: LanStatus,
    addresses: Vec<String>,
}

#[tauri::command]
pub fn get_lan_status(lan: State<'_, Lan>) -> LanInfo {
    LanInfo {
        status: lan.status.lock().unwrap().clone(),
        addresses: local_ipv4().iter().map(|address| address.ip.to_string()).collect(),
    }
}

#[tauri::command]
pub fn host_lan_pairing(window: WebviewWindow) -> Result<(), String> {
    from_settings(&window)?;
    command(window.app_handle(), Command::Host);
    Ok(())
}

#[tauri::command]
pub fn join_lan_pairing(window: WebviewWindow, code: String, address: String) -> Result<(), String> {
    from_settings(&window)?;
    let code: String = code.chars().filter(|c| !c.is_whitespace()).collect();
    if code.len() != 6 || !code.bytes().all(|byte| byte.is_ascii_digit()) {
        return Err("配对码是 6 位数字。".into());
    }
    let address = address.trim();
    let ip = if address.is_empty() {
        None
    } else {
        Some(address.parse::<Ipv4Addr>().map_err(|_| "IP 地址的样子应该像 192.168.1.23。")?.into())
    };
    command(window.app_handle(), Command::Join { code, ip });
    Ok(())
}

#[tauri::command]
pub fn cancel_lan_pairing(window: WebviewWindow) -> Result<(), String> {
    from_settings(&window)?;
    command(window.app_handle(), Command::Cancel);
    Ok(())
}

#[tauri::command]
pub fn unpair_lan(window: WebviewWindow) -> Result<(), String> {
    from_settings(&window)?;
    command(window.app_handle(), Command::Unpair);
    Ok(())
}

#[tauri::command]
pub fn set_lan_quiet(window: WebviewWindow, quiet: bool) -> Result<(), String> {
    from_settings(&window)?;
    command(window.app_handle(), Command::Quiet(quiet));
    Ok(())
}

#[tauri::command]
pub fn send_lan_rub(window: WebviewWindow) {
    if window.label() == "main" {
        send(window.app_handle(), Action::Rub);
    }
}

fn from_memo_window(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == "memo" {
        Ok(())
    } else {
        Err("请从桌宠菜单打开小本本".into())
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoBook {
    memos: Vec<MemoView>,
    paired: bool,
    online: bool,
    outdated: bool,
}

#[tauri::command]
pub fn get_memo_book(window: WebviewWindow, lan: State<'_, Lan>) -> Result<MemoBook, String> {
    from_memo_window(&window)?;
    let memos = lan.memos.lock().unwrap().clone();
    let status = lan.status.lock().unwrap();
    Ok(MemoBook {
        memos,
        paired: status.mode == Mode::Paired,
        online: status.online,
        outdated: status.outdated,
    })
}

async fn change_memos(app: &AppHandle, change: MemoChange) -> Result<(), String> {
    let (reply, saved) = oneshot::channel();
    command(app, Command::Memo { change, reply });
    match saved.await {
        Ok(true) => Ok(()),
        _ => Err("没存上，请看看磁盘是不是满了。".into()),
    }
}

#[tauri::command]
pub async fn write_memo(window: WebviewWindow, text: String, for_self: bool) -> Result<(), String> {
    from_memo_window(&window)?;
    if memos::tidy(&text).is_empty() {
        return Err("还没写字呢。".into());
    }
    if !for_self && !menu(window.app_handle()).paired {
        return Err("还没和 TA 配对，先写给自己吧。".into());
    }
    change_memos(window.app_handle(), MemoChange::Write { text, for_self }).await
}

#[tauri::command]
pub async fn delete_memo(window: WebviewWindow, id: String) -> Result<(), String> {
    from_memo_window(&window)?;
    change_memos(window.app_handle(), MemoChange::Delete(id)).await
}

#[tauri::command]
pub async fn undo_delete_memo(window: WebviewWindow, id: String) -> Result<(), String> {
    from_memo_window(&window)?;
    change_memos(window.app_handle(), MemoChange::Undo(id)).await
}

/// 在本子里看到了，或者桌宠窗户上的那张看过收起来了。
#[tauri::command]
pub async fn read_memos(window: WebviewWindow, ids: Vec<String>) -> Result<(), String> {
    if window.label() != "main" {
        from_memo_window(&window)?;
    }
    change_memos(window.app_handle(), MemoChange::Read(ids)).await
}

#[tauri::command]
pub fn close_memo_book(window: WebviewWindow) -> Result<(), String> {
    from_memo_window(&window)?;
    window.close().map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests;
