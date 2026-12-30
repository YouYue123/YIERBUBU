//! 双人互动的协议核心：配对、在线状态、动作收发。不碰网络和时钟，方便测试。
//!
//! 配对用 SPAKE2：6 位配对码只能当面一次次试，偷听到的数据包没法离线穷举。
//! 配对后所有内容都用 XChaCha20-Poly1305 加密。每次启动会换一个随机的 `boot`，
//! 对方必须带上它才算数，所以录下来的旧数据包重放无效。

use std::{
    collections::VecDeque,
    net::{IpAddr, SocketAddr},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use chacha20poly1305::{
    aead::{rand_core::RngCore, Aead, KeyInit, OsRng, Payload},
    XChaCha20Poly1305, XNonce,
};
use hkdf::Hkdf;
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use spake2::{Ed25519Group, Identity, Password, Spake2};

use super::memos::{Applied, Book, Page};
use crate::desktop::Character;

/// 两台电脑都监听这个端口，用来互相发现。
pub const PORT: u16 = 47640;
const VERSION: u8 = 1;
const NOTE_MAX_CHARS: usize = 40;
const NAME_MAX_CHARS: usize = 40;

const HOST_FOR: Duration = Duration::from_secs(180);
const JOIN_FOR: Duration = Duration::from_secs(20);
/// 等人来配对时也时不时吱一声：让系统弹出本地网络授权，发不出去时能提示。
const KNOCK_EVERY: Duration = Duration::from_secs(5);
const PAIR_RESEND: Duration = Duration::from_millis(700);
/// 一个配对码最多被试几次。
const MAX_GUESSES: u8 = 5;

const SEEK_EVERY: Duration = Duration::from_secs(4);
const PRESENCE_EVERY: Duration = Duration::from_secs(10);
const ONLINE_FOR: Duration = Duration::from_secs(35);

const ACT_RESEND: Duration = Duration::from_millis(350);
const ACT_TRIES: u8 = 8;
const SEEN_MAX: usize = 128;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Prank {
    Bonk,
    Note,
    Lights,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Action {
    Prank { prank: Prank },
    /// 旧版本直接发的便利贴；现在便利贴走小本本，只在交给桌宠去演时用它，带着本子里的 id。
    Note {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        id: Option<String>,
        text: String,
    },
    /// 正在揉自己的桌宠，对方那边冒爱心。
    Rub,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Outcome {
    Shown,
    /// 对方开了勿扰，或者把桌宠藏起来了。
    Quiet,
    Offline,
    /// 对方刚刚还在，但一直没有回应。
    Lost,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Peer {
    pub id: String,
    key: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub character: Character,
    #[serde(default)]
    ip: Option<IpAddr>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(default)]
pub struct Config {
    pub id: String,
    pub quiet: bool,
    pub peer: Option<Peer>,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            id: random_id(),
            quiet: false,
            peer: None,
        }
    }
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(tag = "t", rename_all = "lowercase")]
enum Packet {
    Knock,
    Hello { v: u8, id: String, msg: String },
    Reply { to: String, id: String, msg: String, tag: String },
    Confirm { to: String, id: String, tag: String },
    Done { to: String, id: String, tag: String },
    Sealed { id: String, n: String, c: String },
}

#[derive(Debug, Deserialize, Serialize)]
struct Message {
    boot: String,
    /// 发送方所知的、接收方这次启动的 `boot`。
    to: Option<String>,
    body: Body,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(tag = "b", rename_all = "lowercase")]
enum Body {
    /// `known`：发送方已经确认过接收方在线。
    /// `memos`：会用小本本；旧版本没有这一项。
    Here {
        known: bool,
        name: String,
        character: Character,
        #[serde(default)]
        memos: bool,
    },
    Act { seq: u64, action: Action },
    Ack { seq: u64, outcome: Outcome },
    Memo { page: Page },
    /// 这一版已经存好了。
    Got { id: String, rev: u32, gone: bool },
}

#[derive(Debug)]
pub enum Output {
    Send { to: SocketAddr, data: Vec<u8> },
    Broadcast { data: Vec<u8> },
    Incoming { action: Action, from: Character },
    Delivered { seq: u64, outcome: Outcome },
    /// 配对或在线状态变了，刷新菜单和设置页。
    Changed,
    Save,
    /// 小本本变了，要存盘。排在回执前面，存好了才告诉对方。
    Memos,
    /// 便利贴送到对方的本子里了。
    MemoArrived { id: String, text: String },
    /// 有一张被删掉了，还贴在窗户上的话要揭下来。
    MemoGone { id: String },
}

struct HostSession {
    joiner: String,
    hello: String,
    reply: Vec<u8>,
    secrets: Secrets,
}

struct Joining {
    code: String,
    until: Instant,
    next_send: Instant,
    ip: Option<IpAddr>,
    hello: String,
    /// 收到对方回应后取走，每次配对只验证一个回应。
    spake: Option<Spake2<Ed25519Group>>,
    agreed: Option<Agreed>,
}

struct Agreed {
    host: String,
    addr: SocketAddr,
    secrets: Secrets,
}

enum Pairing {
    None,
    Host { code: String, until: Instant, next_knock: Instant, guesses: u8, session: Option<HostSession> },
    Join(Joining),
}

struct Live {
    boot: String,
    addr: SocketAddr,
    seen: Instant,
    memos: bool,
}

struct Pending {
    seq: u64,
    action: Action,
    next: Instant,
    tries: u8,
}

pub struct Engine {
    pub config: Config,
    pub book: Book,
    /// 最近一次配对失败的原因，给设置页看。
    pub notice: Option<&'static str>,
    name: String,
    character: Character,
    hidden: bool,
    boot: String,
    seq: u64,
    pairing: Pairing,
    /// 刚配对成功时，对方可能没收到最后一个包而重发，记着怎么回。
    finished: Option<(String, Vec<u8>)>,
    live: Option<Live>,
    next_presence: Instant,
    pending: Vec<Pending>,
    seen: VecDeque<(String, u64, Outcome)>,
    /// 小本本一次只发一张，收到回执再发下一张。
    next_memo: Instant,
    memo_tries: u8,
    out: Vec<Output>,
}

impl Engine {
    pub fn new(config: Config, name: String, now: Instant) -> Self {
        Self {
            config,
            book: Book::default(),
            notice: None,
            name: clean(&name, NAME_MAX_CHARS),
            character: Character::default(),
            hidden: false,
            boot: random_id(),
            seq: 0,
            pairing: Pairing::None,
            finished: None,
            live: None,
            next_presence: now,
            pending: Vec::new(),
            seen: VecDeque::new(),
            next_memo: now,
            memo_tries: 0,
            out: Vec::new(),
        }
    }

    pub fn drain(&mut self) -> Vec<Output> {
        std::mem::take(&mut self.out)
    }

    /// 没配对也不在配对时完全不联网。
    pub fn active(&self) -> bool {
        self.config.peer.is_some() || !matches!(self.pairing, Pairing::None)
    }

    pub fn online(&self) -> bool {
        self.live.is_some()
    }

    /// 对方在线，但版本太旧，没有小本本。
    pub fn outdated(&self) -> bool {
        self.live.as_ref().is_some_and(|live| !live.memos)
    }

    pub fn hosting_code(&self) -> Option<&str> {
        match &self.pairing {
            Pairing::Host { code, .. } => Some(code),
            _ => None,
        }
    }

    pub fn joining(&self) -> bool {
        matches!(self.pairing, Pairing::Join(_))
    }

    pub fn set_local(&mut self, character: Character, hidden: bool) {
        self.character = character;
        self.hidden = hidden;
    }

    pub fn host(&mut self, now: Instant) {
        if self.config.peer.is_some() {
            return;
        }
        self.notice = None;
        self.pairing = Pairing::Host {
            code: format!("{:06}", OsRng.next_u64() % 1_000_000),
            until: now + HOST_FOR,
            next_knock: now,
            guesses: 0,
            session: None,
        };
        self.out.push(Output::Changed);
        self.tick(now);
    }

    pub fn join(&mut self, now: Instant, code: &str, ip: Option<IpAddr>) {
        if self.config.peer.is_some() {
            return;
        }
        self.notice = None;
        let (spake, message) = Spake2::<Ed25519Group>::start_a(&Password::new(code), &joiner(), &hoster());
        self.pairing = Pairing::Join(Joining {
            code: code.to_owned(),
            until: now + JOIN_FOR,
            next_send: now,
            ip,
            hello: to_hex(&message),
            spake: Some(spake),
            agreed: None,
        });
        self.out.push(Output::Changed);
        self.tick(now);
    }

    pub fn cancel_pairing(&mut self) {
        self.stop_pairing(None);
    }

    fn stop_pairing(&mut self, notice: Option<&'static str>) {
        self.pairing = Pairing::None;
        self.notice = notice;
        self.out.push(Output::Changed);
    }

    pub fn unpair(&mut self) {
        self.config.peer = None;
        self.finished = None;
        self.live = None;
        self.notice = None;
        for pending in std::mem::take(&mut self.pending) {
            self.deliver(pending.seq, &pending.action, Outcome::Offline);
        }
        self.out.push(Output::Save);
        self.out.push(Output::Memos);
        self.out.push(Output::Changed);
    }

    pub fn write_memo(&mut self, now: Instant, at: u64, text: &str, for_self: bool) {
        let peer = self.config.peer.as_ref().map(|peer| peer.id.clone());
        if self.book.write(text, for_self, self.character, peer, at) {
            self.memos_changed(now);
        }
    }

    pub fn delete_memo(&mut self, now: Instant, at: u64, id: &str) {
        if self.book.delete(id, at) {
            self.out.push(Output::MemoGone { id: id.to_owned() });
            self.memos_changed(now);
        }
    }

    pub fn undo_delete_memo(&mut self, now: Instant, at: u64, id: &str) {
        if self.book.undo(id, at) {
            self.memos_changed(now);
        }
    }

    pub fn read_memos(&mut self, ids: &[String]) {
        if self.book.read(ids) {
            self.out.push(Output::Memos);
        }
    }

    fn memos_changed(&mut self, now: Instant) {
        self.out.push(Output::Memos);
        self.send_memos_now(now);
    }

    fn send_memos_now(&mut self, now: Instant) {
        self.memo_tries = 0;
        self.next_memo = now;
        self.send_memo(now);
    }

    /// 对方在线、用得了小本本，并且还有没送到的。
    fn next_page(&self) -> Option<Page> {
        self.live.as_ref().filter(|live| live.memos)?;
        self.book.unsent(&self.config.peer.as_ref()?.id)
    }

    fn send_memo(&mut self, now: Instant) {
        if now < self.next_memo {
            return;
        }
        let Some(page) = self.next_page() else {
            return;
        };
        self.memo_tries = self.memo_tries.saturating_add(1);
        // 一直没回音就放慢，但不放弃。
        self.next_memo = now + if self.memo_tries < ACT_TRIES { ACT_RESEND } else { PRESENCE_EVERY };
        self.send_live(Body::Memo { page });
    }

    pub fn set_quiet(&mut self, quiet: bool) {
        self.config.quiet = quiet;
        self.out.push(Output::Save);
        self.out.push(Output::Changed);
    }

    /// 发一个动作，结果稍后通过 `Output::Delivered` 告知。
    pub fn act(&mut self, now: Instant, action: Action) -> u64 {
        self.seq += 1;
        let seq = self.seq;
        if self.live.is_none() {
            self.deliver(seq, &action, Outcome::Offline);
            return seq;
        }
        self.send_act(seq, &action);
        // 爱心错过就错过了，不值得重发。
        if action != Action::Rub {
            self.pending.push(Pending { seq, action, next: now + ACT_RESEND, tries: 1 });
        }
        seq
    }

    fn deliver(&mut self, seq: u64, action: &Action, outcome: Outcome) {
        if *action != Action::Rub {
            self.out.push(Output::Delivered { seq, outcome });
        }
    }

    pub fn next_wake(&self) -> Option<Instant> {
        let pairing = match &self.pairing {
            Pairing::None => None,
            Pairing::Host { until, next_knock, .. } => Some(*until.min(next_knock)),
            Pairing::Join(join) => Some(join.until.min(join.next_send)),
        };
        let presence = self.config.peer.as_ref().map(|_| self.next_presence);
        let expiry = self.live.as_ref().map(|live| live.seen + ONLINE_FOR);
        let resend = self.pending.iter().map(|pending| pending.next).min();
        let memo = self.next_page().map(|_| self.next_memo);
        [pairing, presence, expiry, resend, memo].into_iter().flatten().min()
    }

    pub fn tick(&mut self, now: Instant) {
        match &mut self.pairing {
            Pairing::Host { until, .. } if now >= *until => {
                self.stop_pairing(Some("配对码过期了，请重新生成。"));
            }
            Pairing::Host { next_knock, .. } if now >= *next_knock => {
                *next_knock = now + KNOCK_EVERY;
                self.out.push(Output::Broadcast { data: encode(&Packet::Knock) });
            }
            Pairing::Join(join) if now >= join.until => {
                let notice = if join.agreed.is_some() {
                    "对方没有回应，请两边都重新配对。"
                } else {
                    "没找到对方。请确认两台电脑连着同一个 Wi-Fi，并且对方正显示着配对码。"
                };
                self.stop_pairing(Some(notice));
            }
            Pairing::Join(join) if now >= join.next_send => {
                join.next_send = now + PAIR_RESEND;
                if let Some(agreed) = &join.agreed {
                    let data = encode(&Packet::Confirm {
                        to: agreed.host.clone(),
                        id: self.config.id.clone(),
                        tag: agreed.secrets.tag("join"),
                    });
                    self.out.push(Output::Send { to: agreed.addr, data });
                } else {
                    let data = encode(&Packet::Hello {
                        v: VERSION,
                        id: self.config.id.clone(),
                        msg: join.hello.clone(),
                    });
                    if let Some(ip) = join.ip {
                        self.out.push(Output::Send { to: SocketAddr::new(ip, PORT), data: data.clone() });
                    }
                    self.out.push(Output::Broadcast { data });
                }
            }
            _ => {}
        }

        if self.live.as_ref().is_some_and(|live| now >= live.seen + ONLINE_FOR) {
            self.live = None;
            self.next_presence = now;
            self.out.push(Output::Changed);
        }

        if self.config.peer.is_some() && now >= self.next_presence {
            self.next_presence = now + if self.online() { PRESENCE_EVERY } else { SEEK_EVERY };
            self.announce();
        }

        for mut pending in std::mem::take(&mut self.pending) {
            if now < pending.next {
                self.pending.push(pending);
            } else if pending.tries >= ACT_TRIES || self.live.is_none() {
                self.deliver(pending.seq, &pending.action, Outcome::Lost);
            } else {
                pending.tries += 1;
                pending.next = now + ACT_RESEND;
                self.send_act(pending.seq, &pending.action);
                self.pending.push(pending);
            }
        }
        self.send_memo(now);
    }

    /// 告诉对方我在。在线时只发给对方；找不到对方时广播，也试试上次的地址。
    fn announce(&mut self) {
        if let Some((boot, addr)) = self.live.as_ref().map(|live| (live.boot.clone(), live.addr)) {
            self.send_here(addr, boot, true);
            return;
        }
        let Some(data) = self.seal(None, self.here(false)) else {
            return;
        };
        if let Some(ip) = self.config.peer.as_ref().and_then(|peer| peer.ip) {
            self.out.push(Output::Send { to: SocketAddr::new(ip, PORT), data: data.clone() });
        }
        self.out.push(Output::Broadcast { data });
    }

    fn here(&self, known: bool) -> Body {
        Body::Here { known, name: self.name.clone(), character: self.character, memos: true }
    }

    fn send_here(&mut self, to: SocketAddr, boot: String, known: bool) {
        if let Some(data) = self.seal(Some(boot), self.here(known)) {
            self.out.push(Output::Send { to, data });
        }
    }

    fn send_act(&mut self, seq: u64, action: &Action) {
        self.send_live(Body::Act { seq, action: action.clone() });
    }

    fn send_live(&mut self, body: Body) {
        let Some((boot, to)) = self.live.as_ref().map(|live| (live.boot.clone(), live.addr)) else {
            return;
        };
        if let Some(data) = self.seal(Some(boot), body) {
            self.out.push(Output::Send { to, data });
        }
    }

    fn seal(&self, to: Option<String>, body: Body) -> Option<Vec<u8>> {
        let peer = self.config.peer.as_ref()?;
        let cipher = XChaCha20Poly1305::new_from_slice(&from_hex(&peer.key)?).ok()?;
        let mut nonce = [0u8; 24];
        OsRng.fill_bytes(&mut nonce);
        let message = serde_json::to_vec(&Message { boot: self.boot.clone(), to, body }).ok()?;
        // 发送方的 id 参与校验，自己发出的包被原样弹回来也不会认。
        let payload = Payload { msg: &message, aad: self.config.id.as_bytes() };
        let sealed = cipher.encrypt(XNonce::from_slice(&nonce), payload).ok()?;
        Some(encode(&Packet::Sealed {
            id: self.config.id.clone(),
            n: to_hex(&nonce),
            c: to_hex(&sealed),
        }))
    }

    fn open(&self, id: &str, nonce: &str, sealed: &str) -> Option<Message> {
        let peer = self.config.peer.as_ref().filter(|peer| peer.id == id)?;
        let cipher = XChaCha20Poly1305::new_from_slice(&from_hex(&peer.key)?).ok()?;
        let nonce = from_hex(nonce).filter(|nonce| nonce.len() == 24)?;
        let sealed = from_hex(sealed)?;
        let payload = Payload { msg: &sealed, aad: id.as_bytes() };
        let message = cipher.decrypt(XNonce::from_slice(&nonce), payload).ok()?;
        serde_json::from_slice(&message).ok()
    }

    pub fn receive(&mut self, now: Instant, from: SocketAddr, data: &[u8]) {
        let Ok(packet) = serde_json::from_slice::<Packet>(data) else {
            return;
        };
        match packet {
            Packet::Hello { v, id, msg } if v == VERSION && id != self.config.id => self.on_hello(from, id, msg),
            Packet::Reply { to, id, msg, tag } if to == self.config.id => self.on_reply(now, from, id, msg, &tag),
            Packet::Confirm { to, id, tag } if to == self.config.id => self.on_confirm(now, from, &id, &tag),
            Packet::Done { to, id, tag } if to == self.config.id => self.on_done(now, &id, &tag),
            Packet::Sealed { id, n, c } => {
                if let Some(message) = self.open(&id, &n, &c) {
                    self.on_message(now, from, message);
                }
            }
            _ => {}
        }
    }

    fn on_hello(&mut self, from: SocketAddr, id: String, hello: String) {
        let Pairing::Host { code, guesses, session, .. } = &mut self.pairing else {
            return;
        };
        if let Some(session) = session.as_ref().filter(|session| session.joiner == id && session.hello == hello) {
            self.out.push(Output::Send { to: from, data: session.reply.clone() });
            return;
        }
        let Some(message) = from_hex(&hello) else {
            return;
        };
        if *guesses >= MAX_GUESSES {
            self.stop_pairing(Some("配对码试错太多次，请重新生成。"));
            return;
        }
        *guesses += 1;
        let (spake, answer) = Spake2::<Ed25519Group>::start_b(&Password::new(&*code), &joiner(), &hoster());
        let Ok(key) = spake.finish(&message) else {
            return;
        };
        let answer = to_hex(&answer);
        let secrets = Secrets::new(&key, &[&self.config.id, &id, &hello, &answer]);
        let reply = encode(&Packet::Reply {
            to: id.clone(),
            id: self.config.id.clone(),
            msg: answer,
            tag: secrets.tag("host"),
        });
        self.out.push(Output::Send { to: from, data: reply.clone() });
        *session = Some(HostSession { joiner: id, hello, reply, secrets });
    }

    fn on_reply(&mut self, now: Instant, from: SocketAddr, id: String, answer: String, tag: &str) {
        let Pairing::Join(join) = &mut self.pairing else {
            return;
        };
        let Some(message) = from_hex(&answer) else {
            return;
        };
        let Some(spake) = join.spake.take() else {
            return;
        };
        let secrets = spake
            .finish(&message)
            .ok()
            .map(|key| Secrets::new(&key, &[&id, &self.config.id, &join.hello, &answer]))
            .filter(|secrets| secrets.check("host", tag));
        let Some(secrets) = secrets else {
            self.stop_pairing(Some("配对码不对，请再看一眼对方屏幕上的数字。"));
            return;
        };
        join.agreed = Some(Agreed { host: id, addr: from, secrets });
        join.next_send = now;
        join.code.clear();
        self.tick(now);
    }

    fn on_confirm(&mut self, now: Instant, from: SocketAddr, id: &str, tag: &str) {
        if let Pairing::Host { session: Some(session), .. } = &self.pairing {
            if session.joiner != id || !session.secrets.check("join", tag) {
                return;
            }
            let done = encode(&Packet::Done {
                to: id.to_owned(),
                id: self.config.id.clone(),
                tag: session.secrets.tag("done"),
            });
            let key = session.secrets.key();
            self.out.push(Output::Send { to: from, data: done.clone() });
            self.finish_pairing(now, id.to_owned(), key, from);
            self.finished = Some((id.to_owned(), done));
        } else if let Some((_, done)) = self.finished.as_ref().filter(|(joiner, _)| joiner == id) {
            self.out.push(Output::Send { to: from, data: done.clone() });
        }
    }

    fn on_done(&mut self, now: Instant, id: &str, tag: &str) {
        let Pairing::Join(Joining { agreed: Some(agreed), .. }) = &self.pairing else {
            return;
        };
        if agreed.host == id && agreed.secrets.check("done", tag) {
            let (key, addr) = (agreed.secrets.key(), agreed.addr);
            self.finish_pairing(now, id.to_owned(), key, addr);
        }
    }

    fn finish_pairing(&mut self, now: Instant, id: String, key: String, addr: SocketAddr) {
        self.pairing = Pairing::None;
        self.notice = None;
        self.live = None;
        self.config.peer = Some(Peer {
            id,
            key,
            name: String::new(),
            character: Character::default(),
            ip: Some(addr.ip()),
        });
        self.out.push(Output::Save);
        self.out.push(Output::Memos);
        self.out.push(Output::Changed);
        self.next_presence = now;
        self.tick(now);
    }

    fn on_message(&mut self, now: Instant, from: SocketAddr, message: Message) {
        let known = self.live.as_ref().is_some_and(|live| live.boot == message.boot);
        if message.to.as_ref() != Some(&self.boot) || (!known && matches!(message.body, Body::Act { .. } | Body::Memo { .. })) {
            // 对方还不知道我这次启动的 boot（或者这是重放的旧包）：只报个到，不当真。
            if !matches!(message.body, Body::Ack { .. } | Body::Got { .. }) {
                self.send_here(from, message.boot, false);
            }
            return;
        }
        if !matches!(message.body, Body::Here { .. }) && !known {
            return;
        }
        if !known {
            self.out.push(Output::Changed);
            self.next_presence = now + PRESENCE_EVERY;
        }
        let memos = match message.body {
            Body::Here { memos, .. } => memos,
            _ => self.live.as_ref().is_some_and(|live| live.memos),
        };
        self.live = Some(Live { boot: message.boot.clone(), addr: from, seen: now, memos });

        match message.body {
            Body::Here { known: knows_me, name, character, .. } => {
                if !knows_me {
                    self.send_here(from, message.boot, true);
                }
                self.remember_peer(clean(&name, NAME_MAX_CHARS), character, from.ip());
                if !known {
                    // 刚连上，把离线时攒下的补过去。
                    self.send_memos_now(now);
                }
            }
            Body::Act { seq, action } => self.on_act(from, message.boot, seq, action),
            Body::Ack { seq, outcome } => {
                if let Some(index) = self.pending.iter().position(|pending| pending.seq == seq) {
                    let pending = self.pending.remove(index);
                    self.deliver(seq, &pending.action, outcome);
                }
            }
            Body::Memo { page } => self.on_memo(now, &page),
            Body::Got { id, rev, gone } => self.on_got(now, &id, rev, gone),
        }
    }

    fn on_memo(&mut self, now: Instant, page: &Page) {
        let Some((peer, character)) = self.config.peer.as_ref().map(|peer| (peer.id.clone(), peer.character)) else {
            return;
        };
        match self.book.apply(page, &peer, unix_ms()) {
            Applied::Ignored => return,
            // 自己这边更新：不回执，把自己的发过去，对方会照着改。
            Applied::Stale => return self.memos_changed(now),
            Applied::Same => {}
            Applied::New => {
                self.out.push(Output::Memos);
                let to_me = page.mine && !page.own && !page.gone;
                if to_me && !self.config.quiet && !self.hidden {
                    let text = super::memos::tidy(&page.text);
                    let action = Action::Note { id: Some(page.id.clone()), text };
                    self.out.push(Output::Incoming { action, from: character });
                }
            }
            Applied::Updated => {
                self.out.push(Output::Memos);
                if page.gone {
                    self.out.push(Output::MemoGone { id: page.id.clone() });
                }
            }
        }
        self.send_live(Body::Got { id: page.id.clone(), rev: page.rev, gone: page.gone });
    }

    fn on_got(&mut self, now: Instant, id: &str, rev: u32, gone: bool) {
        let Some(peer) = self.config.peer.as_ref().map(|peer| peer.id.clone()) else {
            return;
        };
        let Some(memo) = self.book.acknowledged(id, rev, gone, &peer) else {
            return;
        };
        let arrived = (memo.mine && !memo.for_self && rev == 0)
            .then(|| Output::MemoArrived { id: memo.id.clone(), text: memo.text.clone() });
        self.out.extend(arrived);
        self.memos_changed(now);
    }

    fn remember_peer(&mut self, name: String, character: Character, ip: IpAddr) {
        let Some(peer) = &mut self.config.peer else {
            return;
        };
        let visible = peer.name != name || peer.character != character;
        if visible || peer.ip != Some(ip) {
            peer.name = name;
            peer.character = character;
            peer.ip = Some(ip);
            self.out.push(Output::Save);
        }
        if visible {
            self.out.push(Output::Changed);
        }
    }

    fn on_act(&mut self, from: SocketAddr, boot: String, seq: u64, action: Action) {
        let earlier = self.seen.iter().find(|(seen_boot, seen, _)| *seen_boot == boot && *seen == seq);
        let outcome = if let Some((_, _, outcome)) = earlier {
            // 回执丢了对方才会重发，再回一次就好，别演第二遍。
            *outcome
        } else {
            // 比记得住的都旧，只可能是重放。
            let newest = self.seen.iter().filter(|(seen, ..)| *seen == boot).map(|(_, seq, _)| *seq).max();
            if newest.is_some_and(|newest| seq + (SEEN_MAX as u64) / 2 < newest) {
                return;
            }
            let outcome = if self.config.quiet || self.hidden { Outcome::Quiet } else { Outcome::Shown };
            if self.seen.len() >= SEEN_MAX {
                self.seen.pop_front();
            }
            self.seen.push_back((boot.clone(), seq, outcome));
            if outcome == Outcome::Shown {
                if let Some(mut action) = tidy(action.clone()) {
                    let character = self.config.peer.as_ref().map_or_else(Character::default, |peer| peer.character);
                    if let (Action::Note { id, text }, Some(peer)) = (&mut action, &self.config.peer) {
                        *id = Some(self.book.keep(text, character, peer.id.clone(), unix_ms()));
                        self.out.push(Output::Memos);
                    }
                    self.out.push(Output::Incoming { action, from: character });
                }
            }
            outcome
        };
        if action != Action::Rub {
            if let Some(data) = self.seal(Some(boot), Body::Ack { seq, outcome }) {
                self.out.push(Output::Send { to: from, data });
            }
        }
    }
}

/// 对方发来的文字也按本机的规矩再清理一遍。
fn tidy(action: Action) -> Option<Action> {
    match action {
        Action::Note { text, .. } => {
            let text = clean(&text, NOTE_MAX_CHARS);
            (!text.is_empty()).then_some(Action::Note { id: None, text })
        }
        other => Some(other),
    }
}

/// 换行和控制字符换成空格，去掉首尾空白，截到指定字数。
pub fn clean(text: &str, max_chars: usize) -> String {
    let text: String = text.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
    text.trim().chars().take(max_chars).collect::<String>().trim_end().to_owned()
}

struct Secrets {
    hkdf: Hkdf<Sha256>,
    transcript: Vec<u8>,
}

impl Secrets {
    fn new(key: &[u8], transcript: &[&str]) -> Self {
        let mut bytes = Vec::new();
        for part in transcript {
            bytes.extend_from_slice(&(part.len() as u32).to_be_bytes());
            bytes.extend_from_slice(part.as_bytes());
        }
        Self {
            hkdf: Hkdf::new(Some(b"yierbubu-lan-v1"), key),
            transcript: bytes,
        }
    }

    fn derive(&self, label: &str) -> String {
        let mut bytes = [0u8; 32];
        self.hkdf
            .expand_multi_info(&[label.as_bytes(), b"|", &self.transcript], &mut bytes)
            .expect("32 字节在 HKDF 的长度限制内");
        to_hex(&bytes)
    }

    fn key(&self) -> String {
        self.derive("key")
    }

    fn tag(&self, label: &str) -> String {
        self.derive(label)
    }

    fn check(&self, label: &str, tag: &str) -> bool {
        crate::claude_bridge::constant_time_eq(self.derive(label).as_bytes(), tag.as_bytes())
    }
}

fn joiner() -> Identity {
    Identity::new(b"yierbubu-join")
}

fn hoster() -> Identity {
    Identity::new(b"yierbubu-host")
}

pub fn random_id() -> String {
    let mut bytes = [0u8; 16];
    OsRng.fill_bytes(&mut bytes);
    to_hex(&bytes)
}

pub fn unix_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |time| time.as_millis() as u64)
}

fn encode(packet: &Packet) -> Vec<u8> {
    serde_json::to_vec(packet).expect("数据包只含字符串和数字")
}

fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn from_hex(text: &str) -> Option<Vec<u8>> {
    if text.len() % 2 != 0 || !text.is_ascii() {
        return None;
    }
    (0..text.len()).step_by(2).map(|i| u8::from_str_radix(&text[i..i + 2], 16).ok()).collect()
}

#[cfg(test)]
mod tests;
