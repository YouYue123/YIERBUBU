//! 存成一个 JSON 文件的列表：小本本、倒计时。

use std::{fs, io, path::Path};

use serde::{de::DeserializeOwned, Serialize};

use crate::claude_bridge::write_atomically;

/// 文件坏了时先另存一份，别让新的一写就把旧的盖掉。
pub fn load_list<T: DeserializeOwned>(path: &Path, now: u64) -> Vec<T> {
    let bytes = match fs::read(path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Vec::new(),
        Err(error) => {
            eprintln!("读不了 {}: {error}", path.display());
            Vec::new()
        }
    };
    serde_json::from_slice(&bytes).unwrap_or_else(|error| {
        eprintln!("{} 坏了，已另存一份: {error}", path.display());
        if let Err(error) = fs::rename(path, path.with_extension(format!("broken-{now}.json"))) {
            eprintln!("另存失败: {error}");
        }
        Vec::new()
    })
}

pub fn save_list<T: Serialize>(path: &Path, list: &[T]) -> io::Result<()> {
    write_atomically(path, &serde_json::to_vec_pretty(list)?)
}
