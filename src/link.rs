//! Keeps the page connected to Instrument X, whichever way is available.
use crate::{clipboard::Loan, config, frames, holder, process};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::io::{BufRead, BufReader};
#[cfg(unix)]
use std::os::unix::net::UnixStream;
#[cfg(windows)]
use uds_windows::UnixStream;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::SeqCst};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Mode {
    /// Waiting for Instrument X to open.
    Opening,
    /// We opened Instrument X, so updates stream in.
    Live,
    /// It was opened some other way: the score is read through the clipboard.
    Clipboard,
    Closed,
}

pub struct Link {
    latest: Mutex<BTreeMap<String, Value>>,
    mode: Mutex<Mode>,
    emit: Box<dyn Fn(Value) + Send + Sync>,
    ack_in: Sender<Value>,
    acks: Mutex<Receiver<Value>>, // also makes edits take turns
    want_open: AtomicBool,
    want_relaunch: AtomicBool,
    batches: AtomicU64,
}

impl Link {
    pub fn start(emit: impl Fn(Value) + Send + Sync + 'static) -> Arc<Link> {
        let (ack_in, acks) = channel();
        let link = Arc::new(Link {
            latest: Mutex::default(),
            mode: Mutex::new(Mode::Opening),
            emit: Box::new(emit),
            ack_in,
            acks: Mutex::new(acks),
            want_open: AtomicBool::new(true),
            want_relaunch: AtomicBool::new(false),
            batches: AtomicU64::new(0),
        });
        let worker = link.clone();
        std::thread::spawn(move || worker.supervise());
        link
    }

    /// Everything a freshly loaded page needs.
    pub fn replay(&self) {
        (self.emit)(self.status());
        for message in self.latest.lock().unwrap().values() {
            (self.emit)(message.clone());
        }
    }

    pub fn open(&self) {
        self.want_open.store(true, SeqCst);
    }

    pub fn relaunch(&self) {
        self.want_relaunch.store(true, SeqCst);
    }

    fn mode(&self) -> Mode {
        *self.mode.lock().unwrap()
    }

    fn status(&self) -> Value {
        json!({ "t": "status", "mode": format!("{:?}", self.mode()).to_lowercase() })
    }

    fn set_mode(&self, mode: Mode) -> bool {
        let changed = std::mem::replace(&mut *self.mode.lock().unwrap(), mode) != mode;
        if changed {
            (self.emit)(self.status());
        }
        changed
    }

    fn receive(&self, text: &str) {
        let Ok(message) = serde_json::from_str::<Value>(text) else { return };
        match frames::key(&message) {
            Some(key) if key == "ack" => drop(self.ack_in.send(message)),
            Some(key) => {
                self.latest.lock().unwrap().insert(key, message.clone());
                (self.emit)(message);
            }
            None => {}
        }
    }

    fn supervise(self: Arc<Self>) {
        let pause = || std::thread::sleep(Duration::from_millis(400));
        loop {
            if let Ok(stream) = UnixStream::connect(config::socket_path()) {
                self.latest.lock().unwrap().clear();
                self.set_mode(Mode::Live);
                for line in BufReader::new(stream).lines().map_while(Result::ok) {
                    self.receive(&line);
                }
                // Either Instrument X quit or the background process was lost.
                self.set_mode(Mode::Closed);
            } else if process::instrument_x().is_some() {
                self.want_open.store(false, SeqCst);
                if self.set_mode(Mode::Clipboard) {
                    let link = self.clone();
                    std::thread::spawn(move || link.refresh());
                }
                if self.want_relaunch.swap(false, SeqCst) {
                    process::ask_to_quit();
                    self.want_open.store(true, SeqCst);
                    self.wait_for_quit();
                }
            } else if self.want_open.swap(false, SeqCst) {
                self.set_mode(Mode::Opening);
                if holder::spawn().is_ok() {
                    for _ in 0..25 {
                        pause();
                        if config::socket_path().symlink_metadata().is_ok() {
                            break;
                        }
                    }
                }
                continue;
            } else {
                self.set_mode(Mode::Closed);
            }
            pause();
        }
    }

    /// The user may be answering a "Save changes?" question, or may cancel it.
    fn wait_for_quit(&self) {
        let start = Instant::now();
        while process::instrument_x().is_some() {
            if start.elapsed() > Duration::from_secs(120) {
                self.want_open.store(false, SeqCst);
                return;
            }
            std::thread::sleep(Duration::from_millis(300));
        }
        std::thread::sleep(Duration::from_secs(1));
    }

    /// Re-reads the whole score through the clipboard.
    pub fn refresh(&self) {
        let result = self.edit(json!([{ "k": "read" }]));
        if result["ok"] != json!(true) {
            (self.emit)(json!({ "t": "notice", "text": result["reason"] }));
        }
    }

    /// Hands edits to the panel and waits until it confirms them.
    pub fn edit(&self, ops: Value) -> Value {
        let acks = self.acks.lock().unwrap();
        while acks.try_recv().is_ok() {}
        let by_clipboard = match self.mode() {
            Mode::Live => false,
            Mode::Clipboard => true,
            _ => return failed("Instrument X isn't open."),
        };
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
        let id = format!("{now:x}-{}", self.batches.fetch_add(1, SeqCst));
        let batch = json!({ "id": id, "ops": ops, "reply": if by_clipboard { "clipboard" } else { "print" } });
        let mut loan = match Loan::take(&format!("@@IXE{batch}IXE@@")) {
            Ok(loan) => loan,
            Err(reason) => return failed(reason),
        };
        let deadline = Instant::now() + Duration::from_secs(if by_clipboard { 8 } else { 4 });
        let mut reply = None;
        while reply.is_none() && Instant::now() < deadline {
            if by_clipboard {
                if let Some(text) = loan.answer() {
                    frames::drain(&mut text.into_bytes()).iter().for_each(|m| self.receive(m));
                }
            }
            reply = acks.recv_timeout(Duration::from_millis(20)).ok().filter(|m| m["id"] == json!(id));
        }
        drop(loan);
        let Some(reply) = reply else {
            return if by_clipboard {
                failed("Instrument X didn't answer. In its script menu choose Rescan, make sure the Ravel panel is showing with “Allow editing from page” ticked, then try again.")
            } else {
                json!({ "ok": false, "errors": [], "tracks": [] })
            };
        };
        let latest = self.latest.lock().unwrap();
        let mut touched: Vec<i64> = ops.as_array().into_iter().flatten().filter_map(|op| op["i"].as_i64()).collect();
        touched.sort();
        touched.dedup();
        let tracks: Vec<_> = touched.iter().filter_map(|i| latest.get(&format!("track{i}"))).collect();
        json!({ "ok": true, "errors": reply["errors"], "at": reply["at"], "tracks": tracks })
    }
}

fn failed(reason: &str) -> Value {
    json!({ "ok": false, "errors": [], "tracks": [], "reason": reason })
}
