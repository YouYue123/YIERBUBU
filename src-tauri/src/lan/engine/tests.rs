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
    Action::Note { text: text.into() }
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
    stranger.live = Some(Live { boot: world.pets[1].boot.clone(), addr: addr(1), seen: world.now });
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
