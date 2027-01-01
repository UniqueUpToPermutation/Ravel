//! The background process. It opens Instrument X with its output connected to
//! us and keeps the latest score in memory, so the app can close, crash or
//! update and then pick up where it left off. It ends when Instrument X does.
use crate::{config, frames, process};
use std::collections::BTreeMap;
use std::io::{Read, Write};
#[cfg(unix)]
use std::os::unix::{fs::PermissionsExt, net::{UnixListener, UnixStream}, process::CommandExt};
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::Duration;
#[cfg(windows)]
use uds_windows::{UnixListener, UnixStream};

#[derive(Default)]
struct Shared {
    latest: BTreeMap<String, String>,
    clients: Vec<UnixStream>,
}

impl Shared {
    fn publish(&mut self, text: String) {
        let Ok(message) = serde_json::from_str::<serde_json::Value>(&text) else { return };
        let Some(key) = frames::key(&message) else { return };
        let line = format!("{message}\n");
        self.clients.retain_mut(|c| c.write_all(line.as_bytes()).is_ok());
        if key != "ack" {
            self.latest.insert(key, line);
        }
    }
}

/// Starts the background process, detached from the app.
pub fn spawn() -> std::io::Result<()> {
    let mut command = Command::new(std::env::current_exe()?);
    command.arg("--holder").stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    command.creation_flags(0x0000_0208); // DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
    #[cfg(unix)]
    unsafe {
        command.pre_exec(|| {
            libc::setsid();
            Ok(())
        });
    }
    let mut child = command.spawn()?;
    std::thread::spawn(move || child.wait());
    Ok(())
}

pub fn run() -> std::io::Result<()> {
    let path = config::socket_path();
    if UnixStream::connect(&path).is_ok() {
        return Ok(()); // one is already running
    }
    let _ = std::fs::remove_file(&path);
    let listener = UnixListener::bind(&path)?;
    #[cfg(unix)]
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600))?;

    let shared = Arc::new(Mutex::new(Shared::default()));
    let door = shared.clone();
    std::thread::spawn(move || {
        for mut client in listener.incoming().flatten() {
            let _ = client.set_write_timeout(Some(Duration::from_secs(2)));
            let mut shared = door.lock().unwrap();
            if shared.latest.values().all(|line| client.write_all(line.as_bytes()).is_ok()) {
                shared.clients.push(client);
            }
        }
    });

    let result = open(shared);
    if result.is_err() {
        let _ = std::fs::remove_file(&path);
        return result;
    }
    for _ in 0..120 {
        if process::instrument_x().is_some() {
            break;
        }
        std::thread::sleep(Duration::from_millis(500));
    }
    while process::instrument_x().is_some() {
        std::thread::sleep(Duration::from_secs(1));
    }
    std::fs::remove_file(path)
}

/// Passes on everything Instrument X prints.
fn listen(mut output: impl Read + Send + 'static, shared: Arc<Mutex<Shared>>) {
    std::thread::spawn(move || {
        let (mut buffer, mut chunk) = (Vec::new(), vec![0u8; 65536]);
        loop {
            let n = output.read(&mut chunk).unwrap_or(0);
            if n == 0 {
                std::thread::sleep(Duration::from_millis(50));
                continue;
            }
            buffer.extend_from_slice(&chunk[..n]);
            for text in frames::drain(&mut buffer) {
                shared.lock().unwrap().publish(text);
            }
        }
    });
}

/// Opens Instrument X with its output connected to us.
#[cfg(target_os = "macos")]
fn open(shared: Arc<Mutex<Shared>>) -> std::io::Result<()> {
    use std::{ffi::CStr, os::fd::FromRawFd};
    let (mut ours, mut theirs) = (0, 0);
    let null = std::ptr::null_mut();
    // A terminal rather than a pipe, so output arrives line by line.
    if unsafe { libc::openpty(&mut ours, &mut theirs, null, null as _, null as _) } != 0 {
        return Err(std::io::Error::last_os_error());
    }
    let name = unsafe {
        let mut mode = std::mem::zeroed();
        libc::tcgetattr(theirs, &mut mode);
        libc::cfmakeraw(&mut mode);
        libc::tcsetattr(theirs, libc::TCSANOW, &mode);
        CStr::from_ptr(libc::ttyname(theirs)).to_string_lossy().into_owned()
    };
    listen(unsafe { std::fs::File::from_raw_fd(ours) }, shared);
    let mut open = Command::new("open");
    if config::hidden() {
        open.arg("-g"); // stay in the background
    }
    open.args(["-a", &config::app_path(), "--stdout", &name, "--stderr", &name]).status()?;
    Ok(())
}

/// Opens Instrument X with its output connected to us.
#[cfg(windows)]
fn open(shared: Arc<Mutex<Shared>>) -> std::io::Result<()> {
    let file = config::app_file().ok_or(std::io::ErrorKind::NotFound)?;
    let mut app = Command::new(file).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn()?;
    listen(app.stdout.take().unwrap(), shared);
    Ok(())
}
