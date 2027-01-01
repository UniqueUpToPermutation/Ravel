//! What fake.swift and testboard.swift are on macOS: a stand-in Instrument X that
//! runs fake.js and joins it to the clipboard. Windows has no private clipboards,
//! so this uses the real one; run.sh only does that on a CI machine.
//! `fake board [text]` reads or sets the clipboard.
#[cfg(windows)]
#[allow(dead_code)]
#[path = "../src/clipboard_windows.rs"]
mod clipboard;

#[cfg(not(windows))]
fn main() {}

#[cfg(windows)]
fn main() {
    use std::{fs, process::Command, ptr::{null, null_mut}, time::{Duration, Instant}};
    use windows_sys::Win32::UI::WindowsAndMessaging::*;

    let args: Vec<String> = std::env::args().collect();
    if args.get(1).is_some_and(|a| a == "board") {
        match args.get(2) {
            Some(text) => assert!(clipboard::write(text), "the clipboard is busy"),
            None => print!("{}", clipboard::read().expect("the clipboard is busy").1),
        }
        return;
    }
    let exe = std::env::current_exe().unwrap();
    let dir = exe.ancestors().nth(4).unwrap(); // NAME/Fake.app/Contents/MacOS/Fake.exe
    fs::write(dir.join("pid.txt"), std::process::id().to_string()).unwrap();
    let settings = fs::read_to_string(dir.join("settings.txt")).unwrap(); // node, fake.js, lifetime
    let settings: Vec<&str> = settings.lines().collect();
    let mut node = Command::new(settings[0])
        .arg(settings[1])
        .env("T", dir).env("S", dir.join("scripts")).env("LV", "1")
        .spawn()
        .unwrap();
    let end = Instant::now() + Duration::from_secs(settings[2].parse().unwrap());
    let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
    // A window to close, because that is how Instrument X is asked to quit.
    let window = unsafe {
        CreateWindowExW(WS_EX_NOACTIVATE, wide("STATIC").as_ptr(), wide("Fake Instrument X").as_ptr(), WS_OVERLAPPEDWINDOW | WS_VISIBLE, 0, 0, 200, 80, null_mut(), null_mut(), null_mut(), null())
    };
    let (clip, draft, out) = (dir.join("clip.txt"), dir.join("clip.tmp"), dir.join("out.txt"));
    let mut seen = None;
    while Instant::now() < end && unsafe { IsWindow(window) } != 0 {
        unsafe {
            let mut message = std::mem::zeroed();
            while PeekMessageW(&mut message, null_mut(), 0, 0, PM_REMOVE) != 0 {
                DispatchMessageW(&message);
            }
        }
        if let Some((count, text)) = clipboard::read().filter(|(count, _)| seen != Some(*count)) {
            // Fails while fake.js is reading the file, so try again next time.
            if fs::write(&draft, text).and_then(|_| fs::rename(&draft, &clip)).is_ok() {
                seen = Some(count);
            }
        }
        if let Ok(text) = fs::read_to_string(&out) {
            if clipboard::write(&text) {
                let _ = fs::remove_file(&out);
            }
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    let _ = node.kill();
}
