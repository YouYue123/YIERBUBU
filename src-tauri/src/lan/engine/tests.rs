use super::*;

/// 两台电脑加一段可以丢包的网络。
struct World {
    now: Instant,
    pets: [Engine; 2],
    log: [Vec<Output>; 2],
    /// 第 n 个包要不要丢。
    drop: Box<dyn Fn(usize) -> bool>,
    count: usize,
    wire: Vec<(usize, Vec<u8>)>,
}

fn addr(index: usize) -> SocketAddr {
    SocketAddr::from(([192, 168, 1, 10 + index as u8], 50000))
}

impl World {
    fn new() -> Self {
        let now = Instant::now();
        let pet = |name: &str| Engine::new(Config::default(), name.into(), now);
        Self {
            now,
            pets: [pet("A"), pet("B")],
            log: [Vec::new(), Vec::new()],
            drop: Box::new(|_| false),
            count: 0,
            wire: Vec::new(),
        }
    }

    fn settle(&mut self) {
        loop {
            let mut packets = Vec::new();
            for index in 0..2 {
                for output in self.pets[index].drain() {
                    match output {
                        Output::Send { data, .. } | Output::Broadcast { data } => packets.push((index, data)),
                        other => self.log[index].push(other),
                    }
                }
            }
            if packets.is_empty() {
                return;
            }
            for (sender, data) in packets {
                self.count += 1;
                self.wire.push((sender, data.clone()));
                assert!(self.count < 5_000, "两边在来回刷屏");
                if !(self.drop)(self.count) {
                    self.pets[1 - sender].receive(self.now, addr(sender), &data);
                }
            }
        }
    }

    fn run(&mut self, duration: Duration) {
        let end = self.now + duration;
        self.settle();
        while let Some(wake) = self.pets.iter().filter_map(Engine::next_wake).min().filter(|wake| *wake <= end) {
            self.now = self.now.max(wake);
            for pet in &mut self.pets {
                pet.tick(self.now);
            }
            self.settle();
        }
        self.now = end;
    }

    fn pair(&mut self) {
        self.pets[0].host(self.now);
        let code = self.pets[0].hosting_code().unwrap().to_owned();
        self.pets[1].join(self.now, &code, None);
        self.run(Duration::from_secs(15));
        self.log = [Vec::new(), Vec::new()];
    }

    fn incoming(&self, index: usize) -> Vec<Action> {
        self.log[index]
            .iter()
            .filter_map(|output| match output {
                // 本子里的 id 是随机的，比较时不看它。
                Output::Incoming { action: Action::Note { text, .. }, .. } => Some(note(text)),
                Output::Incoming { action, .. } => Some(action.clone()),
                _ => None,
            })
            .collect()
    }

    fn outcomes(&self, index: usize) -> Vec<Outcome> {
        self.log[index]
            .iter()
            .filter_map(|output| match output {
                Output::Delivered { outcome, .. } => Some(*outcome),
                _ => None,
            })
            .collect()
    }
}

fn note(text: &str) -> Action {
    Action::Note { id: None, text: text.into() }
}

#[test]
fn pairs_and_comes_online() {
    let mut world = World::new();
    world.pets[1].set_local(Character::布布, false);
    world.pair();
    for pet in &world.pets {
        assert!(pet.online());
        assert!(pet.hosting_code().is_none() && !pet.joining());
    }
    let (a, b) = (&world.pets[0].config, &world.pets[1].config);
    let (seen_b, seen_a) = (a.peer.as_ref().unwrap(), b.peer.as_ref().unwrap());
    assert_eq!((&seen_b.id, &seen_a.id), (&b.id, &a.id));
    assert_eq!(seen_a.key, seen_b.key);
    assert_eq!(seen_b.name, "B");
    assert_eq!(seen_b.character, Character::布布);
}

#[test]
fn pairs_and_delivers_once_on_a_lossy_network() {
    for seed in 0..40usize {
        let mut world = World::new();
        // 大约丢三成，每个种子丢法不同，但结果可重现。
        world.drop = Box::new(move |n| {
            let mixed = (n + seed * 7919).wrapping_mul(0x9E37_79B9_7F4A_7C15);
            (mixed ^ (mixed >> 29)).wrapping_mul(0xBF58_476D_1CE4_E5B9) >> 32 & 0xff < 77
        });
        world.pair();
        world.run(Duration::from_secs(30));
        assert!(world.pets.iter().all(Engine::online), "seed {seed}");
        for text in ["喝水", "吃饭"] {
            world.pets[0].act(world.now, note(text));
            world.run(Duration::from_secs(4));
        }
        assert_eq!(world.incoming(1), [note("喝水"), note("吃饭")], "seed {seed}");
        assert_eq!(world.outcomes(0), [Outcome::Shown; 2], "seed {seed}");
    }
}

#[test]
fn wrong_code_is_rejected_and_guesses_run_out() {
    let mut world = World::new();
    world.pets[0].host(world.now);
    let code = world.pets[0].hosting_code().unwrap().to_owned();
    let wrong = if code == "000000" { "000001" } else { "000000" };
    for _ in 0..MAX_GUESSES {
        assert!(world.pets[0].hosting_code().is_some());
        world.pets[1].join(world.now, wrong, None);
        world.settle();
        assert!(!world.pets[1].joining());
        assert!(world.pets[1].notice.unwrap().contains("配对码不对"));
    }
    // 次数用完后，正确的配对码也不行了。
    world.pets[1].join(world.now, &code, None);
    world.settle();
    assert!(world.pets[0].hosting_code().is_none());
    assert!(world.pets[0].config.peer.is_none());
}

#[test]
fn silent_until_pairing() {
    let mut world = World::new();
    world.run(Duration::from_secs(600));
    assert_eq!(world.count, 0);
    assert!(!world.pets[0].active());
}

#[test]
fn join_gives_up_when_nobody_answers() {
    let mut world = World::new();
    world.pets[1].join(world.now, "123456", None);
    world.run(Duration::from_secs(25));
    assert!(!world.pets[1].joining());
    assert!(world.pets[1].notice.unwrap().contains("没找到对方"));
}

#[test]
fn quiet_or_hidden_pets_are_left_alone() {
    let mut world = World::new();
    world.pair();
    world.pets[1].set_quiet(true);
    world.pets[0].act(world.now, Action::Prank { prank: Prank::Bonk });
    world.pets[0].act(world.now, Action::Rub);
    world.settle();
    world.pets[1].set_quiet(false);
    world.pets[1].set_local(Character::一二, true);
    world.pets[0].act(world.now, note("在吗"));
    world.settle();
    assert_eq!(world.incoming(1), []);
    assert_eq!(world.outcomes(0), [Outcome::Quiet, Outcome::Quiet]);
}

#[test]
fn goes_offline_then_recovers_after_restart() {
    let mut world = World::new();
    world.pair();
    world.drop = Box::new(|_| true);
    world.pets[0].act(world.now, note("喂"));
    world.run(Duration::from_secs(5));
    assert_eq!(world.outcomes(0), [Outcome::Lost]);
    world.run(Duration::from_secs(40));
    assert!(!world.pets[0].online());
    world.pets[0].act(world.now, note("喂"));
    world.settle();
    assert_eq!(world.outcomes(0), [Outcome::Lost, Outcome::Offline]);

    world.drop = Box::new(|_| false);
    world.pets[1] = Engine::new(world.pets[1].config.clone(), "B".into(), world.now);
    world.run(Duration::from_secs(5));
    assert!(world.pets[0].online() && world.pets[1].online());
    world.pets[0].act(world.now, note("回来啦"));
    world.settle();
    assert_eq!(world.incoming(1), [note("回来啦")]);
}

#[test]
fn a_quick_restart_does_not_swallow_a_note() {
    let mut world = World::new();
    world.pair();
    // B 重启得很快，A 还以为它在线，记的是旧的 boot。
    world.pets[1] = Engine::new(world.pets[1].config.clone(), "B".into(), world.now);
    world.pets[0].act(world.now, note("吃饭"));
    world.run(Duration::from_secs(4));
    assert_eq!(world.incoming(1), [note("吃饭")]);
    assert_eq!(world.outcomes(0), [Outcome::Shown]);
}

#[test]
fn replayed_and_reflected_packets_do_nothing() {
    let mut world = World::new();
    world.pair();
    world.wire.clear();
    world.pets[0].act(world.now, note("想你"));
    world.settle();
    assert_eq!(world.incoming(1).len(), 1);
    let recorded = world.wire.clone();
    let evil = SocketAddr::from(([192, 168, 1, 99], 6666));

    let replay = |world: &mut World| {
        for (_, data) in &recorded {
            for pet in &mut world.pets {
                pet.receive(world.now, evil, data);
            }
        }
        world.settle();
    };
    replay(&mut world);
    // 重启后再放一遍旧录音也不行。
    world.pets[1] = Engine::new(world.pets[1].config.clone(), "B".into(), world.now);
    replay(&mut world);
    world.run(Duration::from_secs(12));
    replay(&mut world);
    assert_eq!(world.incoming(1).len(), 1);
    assert_eq!(world.incoming(0).len(), 0);
}

#[test]
fn a_stranger_cannot_read_or_send() {
    let mut world = World::new();
    world.pair();
    let mut stranger = Engine::new(Config::default(), "C".into(), world.now);
    let mut peer = world.pets[1].config.peer.clone().unwrap();
    peer.key = to_hex(&[7u8; 32]);
    stranger.config.id = world.pets[0].config.id.clone();
    stranger.config.peer = Some(Peer { id: world.pets[1].config.id.clone(), ..peer });
    stranger.live = Some(Live { boot: world.pets[1].boot.clone(), addr: addr(1), seen: world.now, memos: true });
    stranger.act(world.now, note("冒充"));
    for output in stranger.drain() {
        if let Output::Send { data, .. } = output {
            assert!(!String::from_utf8_lossy(&data).contains("冒充"));
            world.pets[1].receive(world.now, addr(0), &data);
        }
    }
    world.settle();
    assert_eq!(world.incoming(1), []);
}

#[test]
fn garbage_is_ignored() {
    let mut world = World::new();
    world.pair();
    for data in [&b""[..], b"{}", b"\xff\xfe", br#"{"t":"sealed","id":"x","n":"zz","c":"1"}"#, "{\"t\":\"hello\",\"v\":1,\"id\":\"é\",\"msg\":\"éé\"}".as_bytes()] {
        world.pets[0].receive(world.now, addr(1), data);
    }
    assert!(world.pets[0].online());
}

#[test]
fn notes_are_trimmed_and_capped() {
    assert_eq!(clean("  下楼\n吃饭\u{7}  ", 40), "下楼 吃饭");
    assert_eq!(clean(&"想".repeat(99), NOTE_MAX_CHARS).chars().count(), NOTE_MAX_CHARS);
    assert_eq!(tidy(note(" \n ")), None);
}

#[test]
fn config_survives_saving() {
    let mut world = World::new();
    world.pair();
    let json = serde_json::to_string(&world.pets[0].config).unwrap();
    let config: Config = serde_json::from_str(&json).unwrap();
    assert_eq!(config.id, world.pets[0].config.id);
    assert_eq!(config.peer.unwrap().key, world.pets[0].config.peer.as_ref().unwrap().key);
}

impl World {
    fn write(&mut self, index: usize, text: &str, for_self: bool) {
        self.pets[index].write_memo(self.now, 1_000 + self.count as u64, text, for_self);
    }

    fn delete(&mut self, index: usize, text: &str) -> String {
        let id = self.pets[index].book.memos.iter().find(|memo| memo.text == text).unwrap().id.clone();
        self.pets[index].delete_memo(self.now, 2_000, &id);
        id
    }

    /// 还在本子里的：（内容，是不是自己写的，是不是写给写的人自己）。
    fn pages(&self, index: usize) -> Vec<(&str, bool, bool)> {
        let memos = self.pets[index].book.memos.iter().filter(|memo| !memo.deleted);
        memos.map(|memo| (&*memo.text, memo.mine, memo.for_self)).collect()
    }

    fn offline(&mut self) {
        self.drop = Box::new(|_| true);
        self.run(Duration::from_secs(60));
        assert!(!self.pets[0].online() && !self.pets[1].online());
    }

    fn reconnect(&mut self) {
        self.drop = Box::new(|_| false);
        self.run(Duration::from_secs(15));
    }

    fn all_synced(&self) -> bool {
        self.pets.iter().all(|pet| pet.book.memos.iter().all(|memo| memo.synced()))
    }
}

#[test]
fn both_books_show_all_four_directions() {
    let mut world = World::new();
    world.pair();
    world.write(0, "早点睡", false);
    world.write(0, "买牛奶\n买鸡蛋", true);
    world.settle();
    world.write(1, "知道啦", false);
    world.write(1, "交水费", true);
    world.settle();
    let a = [("早点睡", true, false), ("买牛奶\n买鸡蛋", true, true), ("知道啦", false, false), ("交水费", false, true)];
    assert_eq!(world.pages(0), a);
    assert_eq!(world.pages(1), a.map(|(text, mine, own)| (text, !mine, own)));
    // 写给自己的不会贴到对方脸上，也不算没看。
    assert_eq!(world.incoming(1), [note("早点睡")]);
    assert_eq!(world.incoming(0), [note("知道啦")]);
    assert_eq!((world.pets[0].book.unread(), world.pets[1].book.unread()), (1, 1));
    let arrived = world.log[0].iter().filter(|output| matches!(output, Output::MemoArrived { .. })).count();
    assert_eq!(arrived, 1);
    assert!(world.all_synced());
}

#[test]
fn memos_written_and_deleted_offline_catch_up() {
    let mut world = World::new();
    world.pair();
    for text in ["一", "二", "三"] {
        world.write(0, text, false);
    }
    world.settle();
    world.offline();
    world.delete(0, "一");
    world.delete(1, "二");
    world.write(0, "离线写的", false);
    world.write(1, "我也是", false);
    let deleted_before_sending = "写了又删";
    world.write(0, deleted_before_sending, false);
    world.delete(0, deleted_before_sending);
    world.log = [Vec::new(), Vec::new()];
    world.reconnect();
    let texts = |index: usize| {
        let mut texts: Vec<_> = world.pages(index).into_iter().map(|(text, ..)| text).collect();
        texts.sort_unstable();
        texts
    };
    let mut expected = ["三", "离线写的", "我也是"];
    expected.sort_unstable();
    assert_eq!(texts(0), expected);
    assert_eq!(texts(1), expected);
    assert!(world.all_synced());
    assert_eq!(world.incoming(1), [note("离线写的")]);
    // 都送到以后不再为小本本发包。
    assert!(world.pets.iter().all(|pet| pet.next_page().is_none()));
}

#[test]
fn undoing_a_delete_brings_it_back_on_both_sides() {
    let mut world = World::new();
    world.pair();
    world.write(0, "别删", false);
    world.settle();
    let id = world.delete(1, "别删");
    world.settle();
    assert!(world.pages(0).is_empty() && world.pages(1).is_empty());
    assert!(world.log[0].iter().any(|output| matches!(output, Output::MemoGone { id: gone } if *gone == id)));
    world.pets[1].undo_delete_memo(world.now, 3_000, &id);
    world.settle();
    assert_eq!(world.pages(0), [("别删", true, false)]);
    assert_eq!(world.pages(1), [("别删", false, false)]);
    // 撤销不会再贴一次脸。
    assert_eq!(world.incoming(1).len(), 1);
}

#[test]
fn books_agree_on_a_lossy_network() {
    for seed in 0..40usize {
        let mut world = World::new();
        world.drop = Box::new(move |n| {
            let mixed = (n + seed * 7919).wrapping_mul(0x9E37_79B9_7F4A_7C15);
            (mixed ^ (mixed >> 29)).wrapping_mul(0xBF58_476D_1CE4_E5B9) >> 32 & 0xff < 77
        });
        world.pair();
        for step in 0..12 {
            let (side, text) = (step % 2, format!("第 {step} 张"));
            world.write(side, &text, step % 3 == 0);
            world.run(Duration::from_millis(step as u64 * 90));
            if step % 4 == 1 {
                let id = world.delete(side, &text);
                world.run(Duration::from_millis(200));
                if step == 5 {
                    world.pets[side].undo_delete_memo(world.now, 3_000, &id);
                }
            }
        }
        world.run(Duration::from_secs(120));
        assert!(world.all_synced(), "seed {seed}");
        let sorted = |index: usize| {
            let mut pages: Vec<_> = world.pages(index).into_iter().map(|(text, ..)| text.to_owned()).collect();
            pages.sort_unstable();
            pages
        };
        assert_eq!(sorted(0), sorted(1), "seed {seed}");
        assert_eq!(sorted(0).len(), 10, "seed {seed}");
        // 写给对方的有 8 张，其中 2 张很快就删了，可能没送到就不用贴了；其余每张只贴一次。
        let shown = world.incoming(0).len() + world.incoming(1).len();
        assert!((6..=8).contains(&shown), "seed {seed}: {shown}");
    }
}

#[test]
fn quiet_pets_still_get_the_memo() {
    let mut world = World::new();
    world.pair();
    world.pets[1].set_quiet(true);
    world.write(0, "晚上吃啥", false);
    world.settle();
    assert_eq!(world.incoming(1), []);
    assert_eq!(world.pets[1].book.unread(), 1);
    let id = world.pets[1].book.memos[0].id.clone();
    world.pets[1].read_memos(&[id]);
    assert_eq!(world.pets[1].book.unread(), 0);
}

#[test]
fn memos_stay_home_without_or_after_a_partner() {
    let mut world = World::new();
    world.write(0, "配对前写的", true);
    world.pair();
    world.write(0, "给 B 的", false);
    world.settle();
    assert_eq!(world.pages(1), [("给 B 的", false, false)]);

    // 换一个人配对，以前的都不会发过去；自己这边还留着。
    world.offline();
    world.write(0, "没送出去", false);
    world.pets[0].unpair();
    world.pets[1] = Engine::new(Config::default(), "C".into(), world.now);
    world.drop = Box::new(|_| false);
    world.pair();
    assert!(world.pets[1].online());
    assert_eq!(world.pages(1), []);
    assert_eq!(world.pages(0).len(), 3);
}

#[test]
fn old_versions_are_noticed_and_their_notes_are_kept() {
    let old = r#"{"b":"here","known":true,"name":"B","character":"布布"}"#;
    let Body::Here { memos, .. } = serde_json::from_str(old).unwrap() else { panic!() };
    assert!(!memos);

    let mut world = World::new();
    world.pair();
    world.pets[0].live.as_mut().unwrap().memos = false;
    assert!(world.pets[0].outdated());
    world.write(0, "你收不到", false);
    world.settle();
    assert_eq!(world.pages(1), []);

    world.pets[1].act(world.now, note("旧版发的"));
    world.settle();
    assert_eq!(world.incoming(0), [note("旧版发的")]);
    assert_eq!(world.pages(0)[1], ("旧版发的", false, false));
}

#[test]
fn replayed_memos_do_not_come_back() {
    let mut world = World::new();
    world.pair();
    world.wire.clear();
    world.write(0, "想你", false);
    world.settle();
    let recorded = world.wire.clone();
    world.delete(1, "想你");
    world.settle();
    for (sender, data) in recorded {
        world.pets[1 - sender].receive(world.now, addr(sender), &data);
        world.settle();
    }
    assert!(world.pages(0).is_empty() && world.pages(1).is_empty());
    assert!(world.all_synced());
    assert_eq!(world.incoming(1).len(), 1);
}

#[test]
fn a_full_chinese_memo_fits_one_packet() {
    let mut world = World::new();
    world.pair();
    world.wire.clear();
    world.write(0, &"想".repeat(999), false);
    world.settle();
    let longest = world.wire.iter().map(|(_, data)| data.len()).max().unwrap();
    assert!(longest <= 1472, "{longest}");
    assert_eq!(world.pages(1)[0].0.chars().count(), crate::lan::memos::MEMO_MAX_CHARS);
}
