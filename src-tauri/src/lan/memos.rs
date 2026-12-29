//! 小本本：两个人共用的便利贴，一直留着，直到有人删掉。
//!
//! 两台电脑各存一份，内容写好就不再改，只会被删掉或撤销删除。每次变化 `rev` 加一，
//! 两边不一样时 `rev` 大的算数；一样大时删掉的算数。删掉的只留个空壳，
//! 免得离线的那台上线后又把它传回来。

use std::{fs, io, path::Path};

use serde::{Deserialize, Serialize};

use super::engine::random_id;
use crate::{claude_bridge::write_atomically, desktop::Character};

/// 中文写满时加密后仍装得进一个以太网包。
pub const MEMO_MAX_CHARS: usize = 120;
/// 对方已经知道删掉了的空壳，再留这么久。
const KEEP_DELETED_MS: u64 = 30 * 24 * 60 * 60 * 1000;

#[derive(Clone, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Memo {
    pub id: String,
    /// 是这台电脑的主人写的。
    pub mine: bool,
    /// 写给写的人自己。
    pub for_self: bool,
    /// 写的时候当班的桌宠。
    pub character: Character,
    pub text: String,
    /// 写下的时刻，Unix 毫秒。
    pub at: u64,
    /// 最近一次变化的时刻，只用来清理空壳。
    changed: u64,
    rev: u32,
    pub deleted: bool,
    read: bool,
    /// 对方已经有了现在这个样子。
    synced: bool,
    /// 和谁共用；没配对时写的只留在自己这里，以后配对了也不会发出去。
    peer: Option<String>,
}

impl Memo {
    pub fn unread(&self) -> bool {
        !self.mine && !self.for_self && !self.deleted && !self.read
    }

    pub fn shared_with(&self, peer: &str) -> bool {
        self.peer.as_deref() == Some(peer)
    }

    pub fn synced(&self) -> bool {
        self.synced
    }

    fn page(&self) -> Page {
        Page {
            id: self.id.clone(),
            mine: self.mine,
            own: self.for_self,
            who: self.character,
            text: self.text.clone(),
            at: self.at,
            rev: self.rev,
            gone: self.deleted,
        }
    }
}

/// 发给对方的一张；`mine` 是从发送方看的。
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Page {
    pub id: String,
    pub mine: bool,
    pub own: bool,
    pub who: Character,
    pub text: String,
    pub at: u64,
    pub rev: u32,
    pub gone: bool,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Applied {
    New,
    Updated,
    /// 本来就一样。
    Same,
    /// 自己这边更新，该把自己的发过去。
    Stale,
    /// 不是和这个人共用的，或者内容不对。
    Ignored,
}

#[derive(Default)]
pub struct Book {
    pub memos: Vec<Memo>,
    /// 刚删掉的那张，只在内存里留着给「撤销」用。
    undo: Option<Memo>,
}

impl Book {
    pub fn write(&mut self, text: &str, for_self: bool, character: Character, peer: Option<String>, at: u64) -> bool {
        let text = tidy(text);
        if text.is_empty() {
            return false;
        }
        self.memos.push(Memo {
            id: random_id(),
            mine: true,
            for_self,
            character,
            text,
            at,
            changed: at,
            rev: 0,
            deleted: false,
            read: true,
            synced: false,
            peer,
        });
        true
    }

    /// 旧版本直接发来的便利贴，也收进来。
    pub fn keep(&mut self, text: &str, character: Character, peer: String, at: u64) -> String {
        let id = random_id();
        self.memos.push(Memo {
            id: id.clone(),
            mine: false,
            for_self: false,
            character,
            text: text.to_owned(),
            at,
            changed: at,
            rev: 0,
            deleted: false,
            read: false,
            synced: true,
            peer: Some(peer),
        });
        id
    }

    pub fn delete(&mut self, id: &str, at: u64) -> bool {
        let Some(index) = self.memos.iter().position(|memo| memo.id == id && !memo.deleted) else {
            return false;
        };
        self.undo = Some(self.memos[index].clone());
        if self.memos[index].peer.is_none() {
            self.memos.remove(index);
            return true;
        }
        let memo = &mut self.memos[index];
        memo.text.clear();
        memo.deleted = true;
        memo.rev += 1;
        memo.changed = at;
        memo.synced = false;
        true
    }

    pub fn undo(&mut self, id: &str, at: u64) -> bool {
        let Some(mut memo) = self.undo.take_if(|memo| memo.id == id) else {
            return false;
        };
        memo.changed = at;
        match self.memos.iter_mut().find(|other| other.id == id) {
            Some(husk) if husk.deleted => {
                memo.rev = husk.rev + 1;
                memo.synced = false;
                *husk = memo;
            }
            Some(_) => return false,
            None => self.memos.push(memo),
        }
        true
    }

    pub fn read(&mut self, ids: &[String]) -> bool {
        let mut changed = false;
        for memo in self.memos.iter_mut().filter(|memo| memo.unread() && ids.contains(&memo.id)) {
            memo.read = true;
            changed = true;
        }
        changed
    }

    pub fn unread(&self) -> usize {
        self.memos.iter().filter(|memo| memo.unread()).count()
    }

    pub fn unsent(&self, peer: &str) -> Option<Page> {
        self.memos.iter().find(|memo| !memo.synced && memo.shared_with(peer)).map(Memo::page)
    }

    /// 对方收好了某一版。已经不是这一版时不算数，返回 `None`。
    pub fn acknowledged(&mut self, id: &str, rev: u32, gone: bool, peer: &str) -> Option<&Memo> {
        let memo = self.memos.iter_mut().find(|memo| {
            memo.id == id && memo.rev == rev && memo.deleted == gone && !memo.synced && memo.shared_with(peer)
        })?;
        memo.synced = true;
        Some(memo)
    }

    pub fn apply(&mut self, page: &Page, peer: &str, now: u64) -> Applied {
        let text = if page.gone { String::new() } else { tidy(&page.text) };
        if page.id.is_empty() || page.id.len() > 64 || (text.is_empty() && !page.gone) {
            return Applied::Ignored;
        }
        let Some(memo) = self.memos.iter_mut().find(|memo| memo.id == page.id) else {
            self.memos.push(Memo {
                id: page.id.clone(),
                mine: !page.mine,
                for_self: page.own,
                character: page.who,
                text,
                at: page.at,
                changed: now,
                rev: page.rev,
                deleted: page.gone,
                read: false,
                synced: true,
                peer: Some(peer.to_owned()),
            });
            return Applied::New;
        };
        if !memo.shared_with(peer) {
            return Applied::Ignored;
        }
        match (page.rev, page.gone).cmp(&(memo.rev, memo.deleted)) {
            std::cmp::Ordering::Less => {
                memo.synced = false;
                Applied::Stale
            }
            std::cmp::Ordering::Equal if memo.synced => Applied::Same,
            order => {
                memo.synced = true;
                memo.rev = page.rev;
                memo.deleted = page.gone;
                memo.text = text;
                if order.is_gt() {
                    memo.changed = now;
                }
                Applied::Updated
            }
        }
    }

    pub fn load(path: &Path, now: u64) -> Self {
        let bytes = match fs::read(path) {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Self::default(),
            Err(error) => {
                eprintln!("读不了小本本: {error}");
                Vec::new()
            }
        };
        let mut memos: Vec<Memo> = serde_json::from_slice(&bytes).unwrap_or_else(|error| {
            // 先挪到一边，别让新的一写就把旧的盖掉。
            eprintln!("小本本的文件坏了，已另存一份: {error}");
            if let Err(error) = fs::rename(path, path.with_extension(format!("broken-{now}.json"))) {
                eprintln!("另存坏掉的小本本失败: {error}");
            }
            Vec::new()
        });
        memos.retain(|memo| !(memo.deleted && memo.synced && memo.changed.saturating_add(KEEP_DELETED_MS) < now));
        Self { memos, undo: None }
    }

    pub fn save(&self, path: &Path) -> io::Result<()> {
        write_atomically(path, &serde_json::to_vec_pretty(&self.memos)?)
    }
}

/// 留着换行，去掉别的控制字符、首尾空白和连着的空行。
pub fn tidy(text: &str) -> String {
    let text: String = text
        .replace("\r\n", "\n")
        .chars()
        .map(|c| if c.is_control() && c != '\n' { ' ' } else { c })
        .collect();
    let mut lines: Vec<&str> = text.trim().lines().map(str::trim_end).collect();
    lines.dedup_by(|next, previous| next.is_empty() && previous.is_empty());
    lines.join("\n").chars().take(MEMO_MAX_CHARS).collect::<String>().trim_end().to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn book(texts: &[&str], peer: Option<&str>) -> Book {
        let mut book = Book::default();
        for text in texts {
            assert!(book.write(text, false, Character::一二, peer.map(str::to_owned), 1_000));
        }
        book
    }

    #[test]
    fn text_keeps_lines_but_not_clutter() {
        assert_eq!(tidy("  牛奶 \r\n\n\n\n鸡蛋\u{7} \n"), "牛奶\n\n鸡蛋");
        assert_eq!(tidy(&"想".repeat(999)).chars().count(), MEMO_MAX_CHARS);
        assert!(!Book::default().write(" \n ", true, Character::一二, None, 0));
    }

    #[test]
    fn deleting_forgets_the_text_and_can_be_undone_once() {
        for peer in [Some("p"), None] {
            let mut book = book(&["买菜"], peer);
            let id = book.memos[0].id.clone();
            assert!(book.delete(&id, 2_000));
            assert!(book.memos.iter().all(|memo| memo.deleted && memo.text.is_empty()));
            assert!(!book.undo("别的", 2_500));
            assert!(book.undo(&id, 3_000));
            assert!(!book.undo(&id, 3_000));
            assert_eq!((book.memos.len(), &*book.memos[0].text, book.memos[0].deleted), (1, "买菜", false));
        }
    }

    #[test]
    fn a_previous_partner_cannot_touch_or_receive() {
        let mut book = book(&["只给 p"], Some("p"));
        assert!(book.unsent("q").is_none());
        let mut page = book.unsent("p").unwrap();
        page.rev = 9;
        page.gone = true;
        assert_eq!(book.apply(&page, "q", 0), Applied::Ignored);
        assert!(!book.memos[0].deleted);
    }

    #[test]
    fn saving_and_loading() {
        let directory = std::env::temp_dir().join(format!("yierbubu-memos-{}", random_id()));
        let path = directory.join("memos.json");
        assert!(Book::load(&path, 0).memos.is_empty());

        let mut saved = book(&["留着", "删掉"], Some("p"));
        let id = saved.memos[1].id.clone();
        saved.delete(&id, 5_000);
        saved.acknowledged(&id, 1, true, "p").unwrap();
        saved.save(&path).unwrap();
        assert_eq!(Book::load(&path, 6_000).memos, saved.memos);
        // 空壳过期后清掉，没删的一直留着。
        assert_eq!(Book::load(&path, 6_000 + KEEP_DELETED_MS).memos, saved.memos[..1]);

        fs::write(&path, b"{oops").unwrap();
        assert!(Book::load(&path, 7).memos.is_empty());
        assert_eq!(fs::read(directory.join("memos.broken-7.json")).unwrap(), b"{oops");
        fs::remove_dir_all(directory).unwrap();
    }
}
