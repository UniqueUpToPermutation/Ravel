//! Saves the score as a file for other notation programs. The user starts this and chooses the
//! place each time. Nothing else may write a score to disk.
use crate::config;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use tao::window::Window;

/// Asks where to save, without holding up the page, and then tells it what happened.
/// Must run on the main thread, which macOS wants for its windows.
pub fn save(window: &Window, message: &Value, done: impl FnOnce(Value) + Send + 'static) {
    let name = message["name"].as_str().unwrap_or("Untitled.musicxml");
    let text = message["text"].as_str().unwrap_or("").to_string();
    if config::hidden() || config::export_file().is_some() {
        return done(write(config::export_file(), &text)); // a check must not open windows
    }
    let choice = rfd::AsyncFileDialog::new().set_parent(window).set_file_name(name).add_filter("MusicXML", &["musicxml"]).save_file();
    std::thread::spawn(move || {
        let file = tokio::runtime::Builder::new_current_thread().build().ok().and_then(|wait| wait.block_on(choice));
        done(write(file.map(|f| f.path().to_path_buf()), &text))
    });
}

fn write(file: Option<PathBuf>, text: &str) -> Value {
    let Some(file) = file else { return json!({ "ok": false, "canceled": true }) };
    let name = Path::file_name(&file).unwrap_or_default().to_string_lossy();
    match std::fs::write(&file, text) {
        Ok(()) => json!({ "ok": true, "name": name }),
        Err(e) => json!({ "ok": false, "reason": format!("{name} couldn't be saved: {e}. Choose another place.") }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_only_where_the_user_chose() {
        assert_eq!(write(None, "music"), json!({ "ok": false, "canceled": true }));
        let folder = std::env::temp_dir().join(format!("ravel-export-{}", std::process::id()));
        let file = folder.join("Étude.musicxml");
        let missing = write(Some(file.clone()), "music");
        assert!(missing["reason"].as_str().unwrap().starts_with("Étude.musicxml couldn't be saved"));
        std::fs::create_dir_all(&folder).unwrap();
        assert_eq!(write(Some(file.clone()), "music"), json!({ "ok": true, "name": "Étude.musicxml" }));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "music");
        std::fs::remove_dir_all(folder).unwrap();
    }
}
