//! Finding, opening and closing Instrument X.
use crate::config;
use objc2_app_kit::NSRunningApplication;
use std::ffi::c_void;

pub fn instrument_x() -> Option<i32> {
    let wanted = config::app_binary();
    let mut pids = vec![0i32; 8192];
    let bytes = (pids.len() * size_of::<i32>()) as i32;
    let count = unsafe { libc::proc_listallpids(pids.as_mut_ptr() as *mut c_void, bytes) };
    pids.truncate(count.max(0) as usize);
    let mut path = vec![0u8; 4096];
    pids.into_iter().filter(|p| *p > 0).find(|pid| {
        let n = unsafe { libc::proc_pidpath(*pid, path.as_mut_ptr() as *mut c_void, path.len() as u32) };
        n > 0 && path[..n as usize] == *wanted.as_bytes()
    })
}

/// Brings it to the front, as clicking it in the Dock does.
pub fn show() {
    if !config::hidden() && instrument_x().is_some() {
        let _ = std::process::Command::new("/usr/bin/open").arg("-a").arg(config::app_path()).spawn();
    }
}

/// Asks it to quit as if the user had, so it can offer to save first.
pub fn ask_to_quit() {
    if let Some(app) = instrument_x().and_then(NSRunningApplication::runningApplicationWithProcessIdentifier) {
        app.terminate();
    }
}
