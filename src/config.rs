//! Names and places. Debug builds can override them, so tests never touch the
//! real Instrument X, its scripts folder, or the real clipboard.
use std::path::{Path, PathBuf};

fn setting(name: &str, default: &str) -> String {
    if cfg!(debug_assertions) {
        if let Ok(value) = std::env::var(name) {
            return value;
        }
    }
    default.to_string()
}

#[cfg(target_os = "macos")]
pub fn app_path() -> String {
    setting("RAVEL_APP", "/Applications/Instrument X.app")
}

#[cfg(target_os = "macos")]
pub fn app_binary() -> String {
    setting(
        "RAVEL_BINARY",
        "/Applications/Instrument X.app/Contents/MacOS/Instrument X",
    )
}

/// On Windows people choose where to install it: empty means go by its name.
#[cfg(windows)]
pub fn app_binary() -> String {
    setting("RAVEL_BINARY", "")
}

/// The exact file name isn't confirmed, so this allows for spaces and dashes.
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
pub fn is_instrument_x(path: &Path) -> bool {
    let name: String = path.file_stem().unwrap_or_default().to_string_lossy().to_lowercase().chars().filter(char::is_ascii_alphanumeric).collect();
    path.extension().is_some_and(|e| e.eq_ignore_ascii_case("exe"))
        && (name.starts_with("instrumentx") || name.starts_with("instx"))
        && !["setup", "install", "crash", "update"].iter().any(|other| name.contains(other))
}

/// The program to open, looked for where Windows programs are usually installed.
#[cfg(windows)]
pub fn app_file() -> Option<PathBuf> {
    let known = app_binary();
    if !known.is_empty() {
        return Some(PathBuf::from(known));
    }
    let list = |folder: PathBuf| std::fs::read_dir(folder).into_iter().flatten().flatten().map(|f| f.path());
    let programs = PathBuf::from(std::env::var_os("ProgramFiles")?);
    [programs.clone(), programs.join("Dreamtonics")]
        .into_iter()
        .flat_map(list)
        .filter(|f| f.file_name().is_some_and(|n| n.to_string_lossy().to_lowercase().starts_with("instrument")))
        .flat_map(list)
        .find(|f| is_instrument_x(f))
}

#[cfg(target_os = "macos")]
pub fn scripts_folder() -> PathBuf {
    let home = std::env::var("HOME").unwrap_or_default();
    PathBuf::from(setting(
        "RAVEL_SCRIPTS",
        &format!("{home}/Library/Application Support/Dreamtonics/Instrument X/scripts"),
    ))
}

/// Instrument X keeps its data in the first place; its sister app Synthesizer V
/// keeps scripts in the second.
#[cfg(windows)]
pub fn scripts_folder() -> PathBuf {
    let known = setting("RAVEL_SCRIPTS", "");
    if !known.is_empty() {
        return PathBuf::from(known);
    }
    let place = |base: &str, rest: &str| PathBuf::from(std::env::var_os(base).unwrap_or_default()).join(rest);
    let usual = place("APPDATA", "Dreamtonics\\Instrument X\\scripts");
    let other = place("USERPROFILE", "Documents\\Dreamtonics\\Instrument X\\scripts");
    if !usual.is_dir() && other.is_dir() { other } else { usual }
}

/// The user's musical ideas, the only music that Ravel saves.
pub fn ideas_folder() -> PathBuf {
    let base = if cfg!(windows) {
        PathBuf::from(std::env::var_os("APPDATA").unwrap_or_default())
    } else {
        PathBuf::from(std::env::var_os("HOME").unwrap_or_default()).join("Library/Application Support")
    };
    PathBuf::from(setting("RAVEL_IDEAS", &base.join("Ravel").join("Ideas").to_string_lossy()))
}

/// Where an exported score goes without asking, for tests (debug builds only).
pub fn export_file() -> Option<PathBuf> {
    Some(setting("RAVEL_EXPORT", "")).filter(|f| !f.is_empty()).map(PathBuf::from)
}

/// Run without showing a window or taking focus (debug builds only).
pub fn hidden() -> bool {
    !setting("RAVEL_HIDDEN", "").is_empty()
}

/// Empty means the normal clipboard.
#[cfg(target_os = "macos")]
pub fn clipboard_name() -> String {
    setting("RAVEL_CLIPBOARD", "")
}

/// Meeting point of the app and its background process. A socket carries data
/// through memory; the system keeps this folder private to the user.
pub fn socket_path() -> PathBuf {
    let default = std::env::temp_dir().join("ravel.sock");
    PathBuf::from(setting("RAVEL_SOCKET", &default.to_string_lossy()))
}

/// Where Claude's helper meets the open window. The helper is started by another app,
/// perhaps without TMPDIR, so this asks the system for the same private folder.
pub fn claude_socket_path() -> PathBuf {
    PathBuf::from(setting("RAVEL_CLAUDE_SOCKET", &private_folder().join("ravel-claude.sock").to_string_lossy()))
}

/// The user's Claude Code. Empty means look for it.
pub fn claude_code() -> String {
    setting("RAVEL_CLAUDE_CODE", "")
}

/// A folder only this user can open.
#[cfg(target_os = "macos")]
pub fn private_folder() -> PathBuf {
    let mut text = [0u8; 1024];
    let n = unsafe { libc::confstr(libc::_CS_DARWIN_USER_TEMP_DIR, text.as_mut_ptr().cast(), text.len()) };
    if n > 1 && n <= text.len() { PathBuf::from(String::from_utf8_lossy(&text[..n - 1]).as_ref()) } else { std::env::temp_dir() }
}

#[cfg(not(target_os = "macos"))]
pub fn private_folder() -> PathBuf {
    std::env::temp_dir()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_instrument_x_by_name() {
        for name in ["Instrument X.exe", "instrument-x.exe", "InstrumentX Pro.EXE", "instx.exe"] {
            assert!(is_instrument_x(Path::new(name)), "{name}");
        }
        for name in ["Instrument X Setup.exe", "instrument-x-installer.exe", "Instrument X.dll", "ravel.exe", "Instruments.exe"] {
            assert!(!is_instrument_x(Path::new(name)), "{name}");
        }
    }
}
