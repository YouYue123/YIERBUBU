//! 倒计时：到某个时刻，为了什么事。可以同时有好几个，到点后留着，直到有人点掉。
//!
//! 按墙上的钟算，电脑睡一觉也不会走慢；桌宠藏着时到点会自己出来。

use std::{path::PathBuf, sync::Mutex, time::Duration};

use serde::{Deserialize, Serialize};
use tauri::{async_runtime, AppHandle, Emitter, Manager, State, WebviewWindow};
use tokio::sync::Notify;

use crate::{
    lan::{clean, random_id, unix_ms},
    store::{load_list, save_list},
};

const LABEL_MAX_CHARS: usize = 30;
const MAX_COUNTDOWNS: usize = 50;
const FARTHEST_MS: u64 = 100 * 366 * 24 * 60 * 60 * 1000;
/// 睡眠时计时器会停，所以隔一会儿就看一眼钟。
const CHECK_EVERY: Duration = Duration::from_secs(20);

#[derive(Clone, Debug, Deserialize, PartialEq, Eq, Serialize)]
pub struct Countdown {
    id: String,
    label: String,
    /// 到点的时刻，Unix 毫秒。
    at: u64,
    /// 到点响一声。
    chime: bool,
}

pub struct Countdowns {
    list: Mutex<Vec<Countdown>>,
    path: PathBuf,
    changed: Notify,
}

fn new_countdown(label: &str, at: u64, chime: bool, now: u64) -> Result<Countdown, String> {
    if at <= now {
        return Err("这个时间已经过了。".into());
    }
    if at - now > FARTHEST_MS {
        return Err("太久啦，选近一点的日子吧。".into());
    }
    let label = clean(label, LABEL_MAX_CHARS);
    let label = if label.is_empty() { "倒计时".into() } else { label };
    Ok(Countdown { id: random_id(), label, at, chime })
}

/// 上次看钟之后到点的。
fn due(list: &[Countdown], last: u64, now: u64) -> Vec<Countdown> {
    list.iter().filter(|item| last < item.at && item.at <= now).cloned().collect()
}

/// 下次什么时候看钟；没有要等的就不用看。
fn next_check(list: &[Countdown], now: u64) -> Option<Duration> {
    let next = list.iter().map(|item| item.at).filter(|at| *at > now).min()?;
    Some(Duration::from_millis(next - now).min(CHECK_EVERY))
}

pub fn start(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let path = app.path().app_config_dir()?.join("countdowns.json");
    let mut list: Vec<Countdown> = load_list(&path, unix_ms());
    list.sort_by_key(|item| item.at);
    app.manage(Countdowns { list: Mutex::new(list), path, changed: Notify::new() });
    async_runtime::spawn(watch(app.clone()));
    Ok(())
}

async fn watch(app: AppHandle) {
    let countdowns = app.state::<Countdowns>();
    // 没开着的时候到点的，打开后挂牌上看得到，就不再响了。
    let mut last = unix_ms();
    loop {
        let now = unix_ms();
        let (ringing, wait) = {
            let list = countdowns.list.lock().unwrap();
            (due(&list, last, now), next_check(&list, now))
        };
        last = now;
        if !ringing.is_empty() {
            #[cfg(any(windows, target_os = "macos"))]
            crate::desktop::show_hidden_pet(&app);
            for item in ringing {
                let _ = app.emit_to("main", "countdown-due", item);
            }
        }
        tokio::select! {
            () = async {
                match wait {
                    Some(wait) => tokio::time::sleep(wait).await,
                    None => std::future::pending().await,
                }
            } => {}
            () = countdowns.changed.notified() => {}
        }
    }
}

/// 先存好再生效，存不上就当没改过。
fn change(app: &AppHandle, edit: impl FnOnce(&mut Vec<Countdown>) -> Result<(), String>) -> Result<(), String> {
    let countdowns = app.state::<Countdowns>();
    let list = {
        let mut current = countdowns.list.lock().unwrap();
        let mut list = current.clone();
        edit(&mut list)?;
        if list == *current {
            return Ok(());
        }
        list.sort_by_key(|item| item.at);
        save_list(&countdowns.path, &list).map_err(|error| {
            eprintln!("保存倒计时失败: {error}");
            "没存上，请看看磁盘是不是满了。"
        })?;
        *current = list.clone();
        list
    };
    countdowns.changed.notify_one();
    for window in ["main", "countdown"] {
        let _ = app.emit_to(window, "countdowns-changed", &list);
    }
    Ok(())
}

fn allowed(window: &WebviewWindow, labels: &[&str]) -> Result<(), String> {
    if labels.contains(&window.label()) {
        Ok(())
    } else {
        Err("请从桌宠菜单打开倒计时".into())
    }
}

#[tauri::command]
pub fn get_countdowns(window: WebviewWindow, countdowns: State<'_, Countdowns>) -> Result<Vec<Countdown>, String> {
    allowed(&window, &["main", "countdown"])?;
    Ok(countdowns.list.lock().unwrap().clone())
}

#[tauri::command]
pub fn add_countdown(window: WebviewWindow, label: String, at: u64, chime: bool) -> Result<(), String> {
    allowed(&window, &["countdown"])?;
    change(window.app_handle(), |list| {
        if list.len() >= MAX_COUNTDOWNS {
            return Err("倒计时太多啦，先删掉几个吧。".into());
        }
        list.push(new_countdown(&label, at, chime, unix_ms())?);
        Ok(())
    })
}

#[tauri::command]
pub fn remove_countdown(window: WebviewWindow, id: String) -> Result<(), String> {
    allowed(&window, &["main", "countdown"])?;
    change(window.app_handle(), |list| {
        list.retain(|item| item.id != id);
        Ok(())
    })
}

/// 点桌宠旁边的挂牌打开。
#[tauri::command]
pub async fn open_countdowns(window: WebviewWindow) -> Result<(), String> {
    allowed(&window, &["main"])?;
    crate::desktop::open_panel(window.app_handle().clone(), "countdown").await
}

#[tauri::command]
pub fn close_countdowns(window: WebviewWindow) -> Result<(), String> {
    allowed(&window, &["countdown"])?;
    window.close().map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(times: &[u64]) -> Vec<Countdown> {
        times.iter().map(|at| new_countdown("煮面", *at, true, 0).unwrap()).collect()
    }

    #[test]
    fn checks_time_and_label() {
        assert!(new_countdown("煮面", 1_000, true, 1_000).is_err());
        assert!(new_countdown("煮面", FARTHEST_MS + 2, true, 1).is_err());
        assert_eq!(new_countdown(" \n ", 2, true, 1).unwrap().label, "倒计时");
        assert_eq!(new_countdown(&"长".repeat(99), 2, true, 1).unwrap().label.chars().count(), LABEL_MAX_CHARS);
    }

    #[test]
    fn rings_each_once() {
        let list = at(&[100, 200, 300]);
        assert!(due(&list, 0, 99).is_empty());
        assert_eq!(due(&list, 99, 100), list[..1]);
        assert!(due(&list, 100, 150).is_empty());
        // 电脑睡过头，醒来时一起响。
        assert_eq!(due(&list, 150, 5_000), list[1..]);
    }

    #[test]
    fn looks_at_the_clock_only_when_needed() {
        assert_eq!(next_check(&[], 0), None);
        assert_eq!(next_check(&at(&[100]), 100), None);
        assert_eq!(next_check(&at(&[100, 5_000]), 100), Some(Duration::from_millis(4_900)));
        assert_eq!(next_check(&at(&[10_000_000]), 0), Some(CHECK_EVERY));
    }
}
