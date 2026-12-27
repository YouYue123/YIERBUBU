//! Claude Code 会话状态机：把 hook 事件归并成桌宠要表演的一个状态。
//!
//! 不碰网络和窗口，时间由调用方传入，方便单测。工具参数只在内存里算一个哈希，
//! 用来把「请求批准」和「工具执行完」对上号，不保存也不外传。

use std::{
    collections::{hash_map::DefaultHasher, HashMap},
    hash::{Hash, Hasher},
    path::Path,
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// 「等你确认」的气泡显示多久后自动收起。
///
/// Claude 弹出批准框约 6 秒仍没人理，会再发一次 permission_prompt 通知；
/// 这里略长于 6 秒，通知到了就能无缝续上，没到则说明多半已经批准。
pub const ALERT: Duration = Duration::from_secs(8);
const BUSY_TTL: Duration = Duration::from_secs(30 * 60);
const WAIT_TTL: Duration = Duration::from_secs(2 * 60 * 60);
const MAX_SESSIONS: usize = 64;
const MAX_WAITS: usize = 32;
/// 对不上具体工具的等待（沙盒联网、MCP 表单）。
const UNKNOWN_CALL: u64 = 0;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ClaudeState {
    Idle,
    Busy,
    /// 气泡正显示着，等你处理。
    Attention,
    /// 气泡已自动收起，但确定还在等你；桌宠安静待着，不假装在干活。
    Waiting,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Activity {
    Thinking,
    Editing,
    Command,
    Testing,
    Reading,
    Web,
    Team,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Ask {
    Permission,
    Question,
    Plan,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeStatus {
    pub state: ClaudeState,
    pub activity: Activity,
    pub ask: Option<Ask>,
    /// 还没结束的会话数，包括在等你的。
    pub active_count: usize,
    pub cwd_name: Option<String>,
    pub enabled: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeDone {
    pub ok: bool,
    pub cwd_name: Option<String>,
}

#[derive(Default, Deserialize)]
#[serde(default)]
pub struct HookEvent {
    pub hook_event_name: String,
    pub session_id: String,
    pub agent_id: Option<String>,
    pub cwd: Option<String>,
    pub notification_type: Option<String>,
    pub message: Option<String>,
    pub tool_name: Option<String>,
    pub tool_input: Value,
    pub tool_use_id: Option<String>,
}

struct Wait {
    agent: Option<String>,
    call: u64,
    id: Option<String>,
    ask: Ask,
    /// 确定仍在等你：Claude 发来了通知，或工具本身就是提问。
    confirmed: bool,
    until: Instant,
}

struct Session {
    active: bool,
    activity: Activity,
    cwd_name: Option<String>,
    last_event: Instant,
    waits: Vec<Wait>,
}

impl Session {
    fn state(&self, now: Instant) -> ClaudeState {
        if self.waits.iter().any(|w| now < w.until) {
            ClaudeState::Attention
        } else if self.waits.iter().any(|w| w.confirmed) {
            ClaudeState::Waiting
        } else if self.active {
            ClaudeState::Busy
        } else {
            ClaudeState::Idle
        }
    }

    fn expires_at(&self) -> Instant {
        self.last_event + if self.waits.is_empty() { BUSY_TTL } else { WAIT_TTL }
    }

    fn wait_for(&mut self, wait: Wait) {
        let known = self
            .waits
            .iter_mut()
            .find(|w| w.agent == wait.agent && w.call == wait.call);
        // AskUserQuestion 会先后触发 PreToolUse 和 PermissionRequest，只算一次。
        if let Some(known) = known {
            known.confirmed |= wait.confirmed;
            known.id = known.id.take().or(wait.id);
            known.until = known.until.max(wait.until);
        } else if self.waits.len() < MAX_WAITS {
            self.waits.push(wait);
        }
    }
}

#[derive(Default)]
pub struct Sessions {
    entries: HashMap<String, Session>,
}

impl Sessions {
    pub fn clear(&mut self) {
        self.entries.clear();
    }

    pub fn status(&self, now: Instant, enabled: bool) -> ClaudeStatus {
        let rank = |state| match state {
            ClaudeState::Attention => 3,
            ClaudeState::Busy => 2,
            ClaudeState::Waiting => 1,
            ClaudeState::Idle => 0,
        };
        let lead = self
            .entries
            .values()
            .max_by_key(|s| (rank(s.state(now)), s.last_event))
            .filter(|s| s.state(now) != ClaudeState::Idle);
        ClaudeStatus {
            state: lead.map_or(ClaudeState::Idle, |s| s.state(now)),
            activity: lead.map_or(Activity::Thinking, |s| s.activity),
            ask: lead.and_then(|s| {
                s.waits
                    .iter()
                    .max_by_key(|w| w.until)
                    .map(|w| w.ask)
            }),
            active_count: self
                .entries
                .values()
                .filter(|s| s.state(now) != ClaudeState::Idle)
                .count(),
            cwd_name: lead.and_then(|s| s.cwd_name.clone()),
            enabled,
        }
    }

    /// 下一个需要重新计算状态的时间点；没有会话时不必唤醒。
    pub fn next_deadline(&self, now: Instant) -> Option<Instant> {
        self.entries
            .values()
            .flat_map(|s| {
                s.waits
                    .iter()
                    .map(|w| w.until)
                    .filter(|&until| until > now)
                    .chain([s.expires_at()])
            })
            .min()
    }

    pub fn expire(&mut self, now: Instant) {
        self.entries.retain(|_, s| {
            // 没有后续通知，多半已经批准：直接回到干活。
            s.waits.retain(|w| w.confirmed || now < w.until);
            now < s.expires_at()
        });
    }

    pub fn apply(&mut self, event: HookEvent, now: Instant) -> Option<ClaudeDone> {
        if event.session_id.is_empty() {
            return None;
        }
        self.expire(now);
        let name = event.hook_event_name.as_str();
        if name == "SessionEnd" {
            self.entries.remove(&event.session_id);
            return None;
        }
        let starts = matches!(
            name,
            "UserPromptSubmit" | "PreToolUse" | "PermissionRequest" | "Notification"
        );
        if !starts && !self.entries.contains_key(&event.session_id) {
            return None;
        }
        if self.entries.len() >= MAX_SESSIONS && !self.entries.contains_key(&event.session_id) {
            let oldest = self
                .entries
                .iter()
                .min_by_key(|(_, s)| (s.active, s.last_event))
                .map(|(id, _)| id.clone())?;
            self.entries.remove(&oldest);
        }

        let session = self
            .entries
            .entry(event.session_id)
            .or_insert_with(|| Session {
                active: false,
                activity: Activity::Thinking,
                cwd_name: None,
                last_event: now,
                waits: Vec::new(),
            });
        session.last_event = now;
        if let Some(name) = event.cwd.as_deref().and_then(|cwd| Path::new(cwd).file_name()) {
            session.cwd_name = Some(name.to_string_lossy().into_owned());
        }

        let agent = event.agent_id;
        let tool = event.tool_name.as_deref().unwrap_or_default();
        let ask = match tool {
            "AskUserQuestion" => Ask::Question,
            "ExitPlanMode" => Ask::Plan,
            _ => Ask::Permission,
        };
        let interactive = ask != Ask::Permission;
        match name {
            "UserPromptSubmit" => {
                session.active = true;
                session.activity = Activity::Thinking;
                session.waits.clear();
            }
            "PreToolUse" => {
                if agent.is_none() {
                    session.active = true;
                    session.activity = classify(tool, &event.tool_input);
                }
                // 收起气泡后又开始用别的工具，说明你已经处理过了。
                session.waits.retain(|w| w.agent != agent || now < w.until);
                if interactive {
                    session.wait_for(Wait {
                        agent,
                        call: call_key(tool, &event.tool_input),
                        id: event.tool_use_id,
                        ask,
                        confirmed: true,
                        until: now + ALERT,
                    });
                }
            }
            "PermissionRequest" => {
                session.active |= agent.is_none();
                session.wait_for(Wait {
                    agent,
                    call: call_key(tool, &event.tool_input),
                    id: event.tool_use_id,
                    ask,
                    confirmed: interactive,
                    until: now + ALERT,
                });
            }
            "Notification" => match notice(event.notification_type.as_deref(), event.message.as_deref()) {
                Notice::Permission => {
                    // 通知里没有工具信息，算在最近那次请求头上。
                    if let Some(wait) = session.waits.last_mut() {
                        wait.confirmed = true;
                        wait.until = now + ALERT;
                    } else {
                        session.wait_for(unknown_wait(now));
                    }
                }
                Notice::Form => session.wait_for(unknown_wait(now)),
                Notice::FormClosed => session.waits.retain(|w| w.call != UNKNOWN_CALL),
                Notice::Other => {}
            },
            "PostToolUse" | "PostToolUseFailure" | "PermissionDenied" => {
                let call = call_key(tool, &event.tool_input);
                session.waits.retain(|w| {
                    let same = w.agent == agent
                        && (w.call == call || (w.id.is_some() && w.id == event.tool_use_id));
                    !same && w.call != UNKNOWN_CALL
                });
            }
            // 这一批工具都有结果了，包括被你拒绝、不会再有 PostToolUse 的。
            "PostToolBatch" => {
                session.waits.retain(|w| w.agent != agent);
                if agent.is_none() {
                    session.activity = Activity::Thinking;
                }
            }
            "SubagentStop" => session.waits.retain(|w| w.agent.is_none() || w.agent != agent),
            "Interrupt" => {
                session.active = false;
                session.waits.clear();
            }
            "Stop" | "StopFailure" => {
                let was_active = std::mem::replace(&mut session.active, false);
                session.waits.retain(|w| w.agent.is_some());
                // 重复的 Stop（如后台通知唤醒后立刻结束）不再弹提醒。
                return was_active.then(|| ClaudeDone {
                    ok: name == "Stop",
                    cwd_name: session.cwd_name.clone(),
                });
            }
            _ => {}
        }
        None
    }
}

fn unknown_wait(now: Instant) -> Wait {
    Wait {
        agent: None,
        call: UNKNOWN_CALL,
        id: None,
        ask: Ask::Permission,
        confirmed: true,
        until: now + ALERT,
    }
}

enum Notice {
    Permission,
    Form,
    FormClosed,
    Other,
}

/// 「空闲等待输入」发生在任务完成之后，不算等你。
fn notice(kind: Option<&str>, message: Option<&str>) -> Notice {
    match kind {
        Some("permission_prompt") => Notice::Permission,
        Some("elicitation_dialog" | "elicitation_url_dialog") => Notice::Form,
        Some("elicitation_response" | "elicitation_complete") => Notice::FormClosed,
        Some(_) => Notice::Other,
        // 旧版本没有类型字段，只能看文字。
        None if message.is_some_and(|m| m.to_ascii_lowercase().contains("permission")) => {
            Notice::Permission
        }
        None => Notice::Other,
    }
}

/// 同一次调用在 PreToolUse、PermissionRequest、PostToolUse 里的工具名和参数相同。
fn call_key(tool: &str, input: &Value) -> u64 {
    fn feed(value: &Value, hasher: &mut DefaultHasher) {
        match value {
            Value::Object(map) => {
                // 字段顺序不影响结果。
                let mut keys: Vec<_> = map.keys().collect();
                keys.sort_unstable();
                keys.len().hash(hasher);
                for key in keys {
                    key.hash(hasher);
                    feed(&map[key], hasher);
                }
            }
            Value::Array(items) => {
                items.len().hash(hasher);
                items.iter().for_each(|item| feed(item, hasher));
            }
            Value::String(text) => text.hash(hasher),
            other => other.to_string().hash(hasher),
        }
    }
    let mut hasher = DefaultHasher::new();
    tool.hash(&mut hasher);
    feed(input, &mut hasher);
    hasher.finish().max(UNKNOWN_CALL + 1)
}

fn classify(tool: &str, input: &Value) -> Activity {
    match tool {
        "Edit" | "MultiEdit" | "Write" | "NotebookEdit" => Activity::Editing,
        "Read" | "Grep" | "Glob" | "LS" | "NotebookRead" => Activity::Reading,
        "WebFetch" | "WebSearch" => Activity::Web,
        "Task" | "Agent" => Activity::Team,
        "Bash" | "PowerShell" => {
            let command = input.get("command").and_then(Value::as_str).unwrap_or_default();
            if runs_tests(command) {
                Activity::Testing
            } else {
                Activity::Command
            }
        }
        "AskUserQuestion" | "ExitPlanMode" | "TodoWrite" => Activity::Thinking,
        _ => Activity::Command,
    }
}

/// 粗略看命令里有没有直接调用测试工具，只影响表演哪个动作。
fn runs_tests(command: &str) -> bool {
    command.split(['&', ';', '|', '\n']).any(|part| {
        let mut words = part
            .split_whitespace()
            .skip_while(|word| word.contains('=') && !word.starts_with('-'));
        let Some(program) = words.next() else {
            return false;
        };
        let program = program.rsplit(['/', '\\']).next().unwrap_or(program);
        let mut args = words.filter(|word| !word.starts_with('-'));
        let first = args.next().unwrap_or_default();
        let is_test = |word: &str| word == "test" || word == "tests" || word.starts_with("test:");
        match program {
            "npm" | "pnpm" | "yarn" | "bun" => {
                is_test(first) || (first == "run" && args.next().is_some_and(is_test))
            }
            "cargo" => matches!(first, "test" | "nextest"),
            "go" | "dotnet" | "swift" | "deno" | "mvn" | "gradle" | "gradlew" | "make" | "xcodebuild" => {
                is_test(first)
            }
            "node" => part.split_whitespace().any(|word| word == "--test"),
            "python" | "python3" | "uv" | "poetry" | "npx" | "pnpx" | "bunx" => part
                .split_whitespace()
                .any(|word| matches!(word, "pytest" | "unittest" | "jest" | "vitest" | "playwright")),
            "pytest" | "jest" | "vitest" | "playwright" | "rspec" | "phpunit" => true,
            _ => false,
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn event(value: Value) -> HookEvent {
        serde_json::from_value(value).unwrap()
    }

    fn tool(name: &str, tool: &str, input: Value, id: Option<&str>) -> HookEvent {
        event(json!({
            "hook_event_name": name, "session_id": "s", "cwd": "/work/YIERBUBU",
            "tool_name": tool, "tool_input": input, "tool_use_id": id,
        }))
    }

    fn plain(name: &str) -> HookEvent {
        event(json!({ "hook_event_name": name, "session_id": "s", "cwd": "/work/YIERBUBU" }))
    }

    fn prompt_notice() -> HookEvent {
        event(json!({
            "hook_event_name": "Notification", "session_id": "s",
            "notification_type": "permission_prompt",
        }))
    }

    struct Rig {
        sessions: Sessions,
        now: Instant,
    }

    impl Rig {
        fn new() -> Self {
            let mut rig = Self { sessions: Sessions::default(), now: Instant::now() };
            rig.send(plain("UserPromptSubmit"));
            rig
        }
        fn send(&mut self, event: HookEvent) -> Option<ClaudeDone> {
            self.sessions.apply(event, self.now)
        }
        fn pass(&mut self, seconds: u64) {
            self.now += Duration::from_secs(seconds);
            self.sessions.expire(self.now);
        }
        fn state(&self) -> ClaudeState {
            self.sessions.status(self.now, true).state
        }
    }

    #[test]
    fn answered_prompt_dismisses_itself_and_returns_to_work() {
        let mut rig = Rig::new();
        let input = json!({ "command": "cargo build" });
        rig.send(tool("PreToolUse", "Bash", input.clone(), Some("1")));
        rig.send(tool("PermissionRequest", "Bash", input, None));
        assert_eq!(rig.state(), ClaudeState::Attention);
        assert_eq!(rig.sessions.next_deadline(rig.now), Some(rig.now + ALERT));
        rig.pass(7);
        assert_eq!(rig.state(), ClaudeState::Attention);
        rig.pass(1);
        assert_eq!(rig.state(), ClaudeState::Busy);
    }

    #[test]
    fn unanswered_prompt_stays_up_longer_then_waits_quietly() {
        let mut rig = Rig::new();
        let input = json!({ "command": "rm x" });
        rig.send(tool("PreToolUse", "Bash", input.clone(), Some("1")));
        rig.send(tool("PermissionRequest", "Bash", input.clone(), None));
        rig.pass(6);
        rig.send(prompt_notice());
        rig.pass(7);
        assert_eq!(rig.state(), ClaudeState::Attention);
        rig.pass(1);
        assert_eq!(rig.state(), ClaudeState::Waiting);
        assert_eq!(rig.sessions.status(rig.now, true).active_count, 1);
        rig.send(tool("PostToolUse", "Bash", input, Some("1")));
        assert_eq!(rig.state(), ClaudeState::Busy);
    }

    #[test]
    fn other_calls_do_not_clear_a_prompt() {
        let mut rig = Rig::new();
        rig.send(tool("PermissionRequest", "Bash", json!({ "command": "a" }), None));
        rig.send(tool("PreToolUse", "Read", json!({ "file_path": "b" }), Some("2")));
        rig.send(tool("PostToolUse", "Read", json!({ "file_path": "b" }), Some("2")));
        rig.send(tool("PostToolUse", "Bash", json!({ "command": "c" }), Some("3")));
        assert_eq!(rig.state(), ClaudeState::Attention);
        rig.send(tool("PostToolUse", "Bash", json!({ "command": "a" }), Some("1")));
        assert_eq!(rig.state(), ClaudeState::Busy);
    }

    #[test]
    fn denied_prompt_clears_with_its_batch() {
        let mut rig = Rig::new();
        rig.send(tool("PermissionRequest", "Bash", json!({ "command": "a" }), None));
        rig.send(event(json!({ "hook_event_name": "PostToolBatch", "session_id": "s", "agent_id": "sub" })));
        assert_eq!(rig.state(), ClaudeState::Attention);
        rig.send(plain("PostToolBatch"));
        assert_eq!(rig.state(), ClaudeState::Busy);
    }

    #[test]
    fn questions_and_plans_wait_until_answered() {
        for (name, ask) in [("AskUserQuestion", Ask::Question), ("ExitPlanMode", Ask::Plan)] {
            let mut rig = Rig::new();
            let input = json!({ "questions": [{ "question": "?" }] });
            rig.send(tool("PreToolUse", name, input.clone(), Some("q")));
            rig.send(tool("PermissionRequest", name, input, None));
            assert_eq!(rig.sessions.status(rig.now, true).ask, Some(ask));
            rig.pass(8);
            assert_eq!(rig.state(), ClaudeState::Waiting);
            // 回答会写进参数里，靠调用 id 对上。
            rig.send(tool("PostToolUse", name, json!({ "answers": {} }), Some("q")));
            assert_eq!(rig.state(), ClaudeState::Busy);
        }
    }

    #[test]
    fn interrupt_stops_work_without_a_done_bubble() {
        let mut rig = Rig::new();
        rig.send(tool("PermissionRequest", "Bash", json!({ "command": "a" }), None));
        assert_eq!(rig.send(plain("Interrupt")), None);
        assert_eq!(rig.state(), ClaudeState::Idle);
        assert_eq!(rig.send(plain("Stop")), None);
        // 迟到的工具结果不会让会话复活。
        rig.send(tool("PostToolUse", "Bash", json!({ "command": "a" }), Some("1")));
        assert_eq!(rig.state(), ClaudeState::Idle);
    }

    #[test]
    fn done_is_reported_once_per_turn() {
        let mut rig = Rig::new();
        let done = rig.send(plain("Stop")).unwrap();
        assert_eq!(done, ClaudeDone { ok: true, cwd_name: Some("YIERBUBU".into()) });
        assert_eq!(rig.send(plain("Stop")), None);
        rig.send(plain("UserPromptSubmit"));
        assert!(!rig.send(plain("StopFailure")).unwrap().ok);
    }

    #[test]
    fn attention_names_the_waiting_session() {
        let mut rig = Rig::new();
        rig.send(event(json!({
            "hook_event_name": "PermissionRequest", "session_id": "other", "cwd": "/work/blog",
            "tool_name": "Bash", "tool_input": { "command": "a" },
        })));
        rig.now += Duration::from_secs(1);
        rig.send(tool("PreToolUse", "Edit", json!({}), Some("1")));
        let status = rig.sessions.status(rig.now, true);
        assert_eq!((status.state, status.active_count), (ClaudeState::Attention, 2));
        assert_eq!(status.cwd_name.as_deref(), Some("blog"));
    }

    #[test]
    fn mcp_forms_close_with_their_response() {
        let mut rig = Rig::new();
        let form = |kind| event(json!({
            "hook_event_name": "Notification", "session_id": "s", "notification_type": kind,
        }));
        rig.send(form("elicitation_url_dialog"));
        assert_eq!(rig.state(), ClaudeState::Attention);
        rig.send(form("elicitation_response"));
        assert_eq!(rig.state(), ClaudeState::Busy);
        rig.send(plain("Stop"));
        rig.send(form("idle_prompt"));
        assert_eq!(rig.state(), ClaudeState::Idle);
    }

    #[test]
    fn silent_sessions_expire() {
        let mut rig = Rig::new();
        rig.pass(BUSY_TTL.as_secs());
        assert_eq!(rig.state(), ClaudeState::Idle);
        assert_eq!(rig.sessions.next_deadline(rig.now), None);
    }

    #[test]
    fn activity_follows_the_tool() {
        let mut rig = Rig::new();
        for (name, input, expected) in [
            ("Write", json!({}), Activity::Editing),
            ("Grep", json!({}), Activity::Reading),
            ("WebSearch", json!({}), Activity::Web),
            ("Agent", json!({}), Activity::Team),
            ("Bash", json!({ "command": "ls -la" }), Activity::Command),
            ("Bash", json!({ "command": "cd app && CI=1 npm run test:unit" }), Activity::Testing),
            ("Bash", json!({ "command": "cargo test --locked" }), Activity::Testing),
            ("Bash", json!({ "command": "echo test" }), Activity::Command),
        ] {
            rig.send(tool("PreToolUse", name, input, Some("1")));
            assert_eq!(rig.sessions.status(rig.now, true).activity, expected, "{name}");
        }
        rig.send(plain("PostToolBatch"));
        assert_eq!(rig.sessions.status(rig.now, true).activity, Activity::Thinking);
    }

    #[test]
    fn call_key_ignores_field_order() {
        assert_eq!(
            call_key("Bash", &json!({ "a": 1, "b": [true, null] })),
            call_key("Bash", &json!({ "b": [true, null], "a": 1 })),
        );
        assert_ne!(call_key("Bash", &json!({ "a": 1 })), call_key("Read", &json!({ "a": 1 })));
    }
}
