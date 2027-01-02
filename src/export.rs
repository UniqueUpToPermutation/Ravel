//! Saves the score as a file for other notation programs, and the audio of a recording. The user starts
//! this and chooses the place each time. Nothing else may write a score or a recording to disk, except ideas.
use crate::{config, ideas};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use tao::window::Window;

/// Asks where to save, without holding up the page, and then tells it what happened.
/// Must run on the main thread, which macOS wants for its windows.
pub fn save(window: &Window, name: &str, (kind, end): (&str, &str), data: Vec<u8>, done: impl FnOnce(Value) + Send + 'static) {
    if config::hidden() || config::export_file().is_some() {
        return done(write(config::export_file(), &data)); // a check must not open windows
    }
    let choice = rfd::AsyncFileDialog::new().set_parent(window).set_file_name(name).add_filter(kind, &[end]).save_file();
    std::thread::spawn(move || {
        let file = tokio::runtime::Builder::new_current_thread().build().ok().and_then(|wait| wait.block_on(choice));
        done(write(file.map(|f| f.path().to_path_buf()), &data))
    });
}

fn write(file: Option<PathBuf>, data: &[u8]) -> Value {
    let Some(file) = file else { return json!({ "ok": false, "canceled": true }) };
    let name = Path::file_name(&file).unwrap_or_default().to_string_lossy();
    match std::fs::write(&file, data) {
        Ok(()) => json!({ "ok": true, "name": name }),
        Err(e) => json!({ "ok": false, "reason": format!("{name} couldn't be saved: {e}. Choose another place.") }),
    }
}

/// Collects a recording that the page sends in pieces. "at" is the byte where one begins. Gives the whole with the last.
pub fn collect(held: &mut Vec<u8>, message: &Value) -> Result<Option<Vec<u8>>, Value> {
    let at = message["at"].as_u64().unwrap_or(0) as usize;
    if at == 0 {
        held.clear();
    }
    let data = ideas::decode(message["data"].as_str().unwrap_or("")).filter(|_| held.len() == at);
    let Some(data) = data else {
        *held = Vec::new();
        return Err(json!({ "ok": false, "reason": "The audio couldn't be saved, as a part of it went missing. Try again." }));
    };
    held.extend(data);
    Ok(if message["more"] == true { None } else { Some(std::mem::take(held)) })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn collects_a_recording() {
        let mut held = Vec::new();
        let mut piece = |at: usize, more: bool| collect(&mut held, &json!({ "at": at, "more": more, "data": "SGVsbG8=" }));
        assert_eq!(piece(0, true), Ok(None));
        assert_eq!(piece(5, false), Ok(Some(b"HelloHello".to_vec())));
        assert!(piece(5, false).is_err()); // the first one went missing
        assert_eq!(piece(0, false), Ok(Some(b"Hello".to_vec())));
    }

    #[test]
    fn writes_only_where_the_user_chose() {
        assert_eq!(write(None, b"music"), json!({ "ok": false, "canceled": true }));
        let folder = std::env::temp_dir().join(format!("ravel-export-{}", std::process::id()));
        let file = folder.join("Étude.musicxml");
        let missing = write(Some(file.clone()), b"music");
        assert!(missing["reason"].as_str().unwrap().starts_with("Étude.musicxml couldn't be saved"));
        std::fs::create_dir_all(&folder).unwrap();
        assert_eq!(write(Some(file.clone()), b"music"), json!({ "ok": true, "name": "Étude.musicxml" }));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "music");
        std::fs::remove_dir_all(folder).unwrap();
    }
}
