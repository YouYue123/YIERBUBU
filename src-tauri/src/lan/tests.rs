//! 用真实的 UDP 端口跑两只桌宠。

use std::sync::Arc;

use super::*;

#[derive(Default)]
struct Seen {
    incoming: Vec<Action>,
    sent: Vec<Outcome>,
    status: LanStatus,
}

struct FakeShell(Arc<Mutex<Seen>>);

impl Shell for FakeShell {
    fn local(&self) -> (Character, bool) {
        (Character::布布, false)
    }
    fn incoming(&self, action: Action, _: Character) {
        self.0.lock().unwrap().incoming.push(action);
    }
    fn sent(&self, _: Action, outcome: Outcome) {
        self.0.lock().unwrap().sent.push(outcome);
    }
    fn status(&self, status: LanStatus) {
        self.0.lock().unwrap().status = status;
    }
    fn save(&self, _: &Config) {}
    fn memos(&self, _: &Engine) -> bool {
        true
    }
    fn memo_gone(&self, _: &str) {}
}

fn pet(name: &str) -> (mpsc::UnboundedSender<Command>, Arc<Mutex<Seen>>) {
    let (commands, inbox) = mpsc::unbounded_channel();
    let seen = Arc::new(Mutex::new(Seen::default()));
    let engine = Engine::new(Config::default(), name.into(), Instant::now());
    tokio::spawn(run(engine, inbox, FakeShell(seen.clone())));
    (commands, seen)
}

async fn until(what: &str, check: impl Fn() -> bool) {
    for _ in 0..200 {
        if check() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    panic!("等不到：{what}");
}

/// 会真的在局域网里广播，所以平时不跑：`cargo test -- --ignored real_sockets`。
#[tokio::test]
#[ignore = "需要能广播的网络"]
async fn real_sockets_pair_and_talk() {
    let (a, seen_a) = pet("A");
    let (b, seen_b) = pet("B");
    a.send(Command::Host).ok();
    until("配对码", || seen_a.lock().unwrap().status.code.is_some()).await;
    let code = seen_a.lock().unwrap().status.code.clone().unwrap();
    b.send(Command::Join { code, ip: None }).ok();
    until("两边都在线", || {
        seen_a.lock().unwrap().status.online && seen_b.lock().unwrap().status.online
    })
    .await;
    assert_eq!(seen_a.lock().unwrap().status.peer_name.as_deref(), Some("B"));

    let (reply, saved) = oneshot::channel();
    a.send(Command::Memo { change: MemoChange::Write { text: "下楼吃饭".into(), for_self: false }, reply }).ok();
    assert!(saved.await.unwrap());
    until("便利贴", || !seen_b.lock().unwrap().incoming.is_empty()).await;
    until("回执", || !seen_a.lock().unwrap().sent.is_empty()).await;
    b.send(Command::Act(Action::Rub)).ok();
    until("爱心", || !seen_a.lock().unwrap().incoming.is_empty()).await;
    assert_eq!(seen_a.lock().unwrap().incoming, [Action::Rub]);
    assert!(matches!(&seen_b.lock().unwrap().incoming[..], [Action::Note { text, .. }] if text == "下楼吃饭"));
    assert_eq!(seen_a.lock().unwrap().sent, [Outcome::Shown]);
}
