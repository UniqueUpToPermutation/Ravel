//! Names and places. Debug builds can override them, so tests never touch the
//! real Instrument X, its scripts folder, or the real clipboard.
use std::path::PathBuf;

fn setting(name: &str, default: &str) -> String {
    if cfg!(debug_assertions) {
        if let Ok(value) = std::env::var(name) {
            return value;
        }
    }
    default.to_string()
}

pub fn app_path() -> String {
    setting("SHEET_MUSIC_APP", "/Applications/Instrument X.app")
}

pub fn app_binary() -> String {
    setting(
        "SHEET_MUSIC_BINARY",
        "/Applications/Instrument X.app/Contents/MacOS/Instrument X",
    )
}

pub fn scripts_folder() -> PathBuf {
    let home = std::env::var("HOME").unwrap_or_default();
    PathBuf::from(setting(
        "SHEET_MUSIC_SCRIPTS",
        &format!("{home}/Library/Application Support/Dreamtonics/Instrument X/scripts"),
    ))
}

/// Run without showing a window or taking focus (debug builds only).
pub fn hidden() -> bool {
    !setting("SHEET_MUSIC_HIDDEN", "").is_empty()
}

/// Empty means the normal clipboard.
pub fn clipboard_name() -> String {
    setting("SHEET_MUSIC_CLIPBOARD", "")
}

/// Meeting point of the app and its background process. A socket carries data
/// through memory; macOS keeps this folder private to the user.
pub fn socket_path() -> PathBuf {
    let default = std::env::temp_dir().join("sheet-music.sock");
    PathBuf::from(setting("SHEET_MUSIC_SOCKET", &default.to_string_lossy()))
}
