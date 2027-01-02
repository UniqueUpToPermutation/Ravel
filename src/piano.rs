//! Listens to a piano while it is being recorded. The page sends the sound in pieces, and a
//! thread of its own tells the page which notes it hears. The sound is never written anywhere.
use serde_json::{Value, json};
use std::sync::Mutex;
use std::sync::mpsc::{Receiver, Sender, channel};

/// How far back notes may still change while more sound comes in, in seconds.
const OPEN: f32 = 60.0;

enum Work {
    Sound(Vec<f32>),
    End,
}

pub struct Piano {
    tell: Box<dyn Fn(Value) + Send + Sync>,
    /// The take that is being recorded. Dropping the sender ends its thread.
    now: Mutex<Option<(u64, Sender<Work>)>>,
}

impl Piano {
    pub fn new(tell: impl Fn(Value) + Send + Sync + 'static) -> std::sync::Arc<Piano> {
        std::sync::Arc::new(Piano { tell: Box::new(tell), now: Mutex::new(None) })
    }

    /// `run` numbers the takes, so that words about an old one are never mistaken for news.
    pub fn answer(self: &std::sync::Arc<Piano>, message: &Value) {
        let run = message["run"].as_u64().unwrap_or(0);
        let mut now = self.now.lock().unwrap();
        match message["what"].as_str() {
            Some("start") => {
                let (send, receive) = channel();
                *now = Some((run, send));
                let piano = self.clone();
                std::thread::spawn(move || piano.listen(run, receive));
            }
            Some(what @ ("sound" | "end")) => {
                let Some((_, send)) = now.as_ref().filter(|(r, _)| *r == run) else { return };
                let sound = message["sound"].as_str().and_then(crate::ideas::decode).unwrap_or_default();
                let sound = sound.chunks_exact(2).map(|b| f32::from(i16::from_le_bytes([b[0], b[1]])) / 32767.0).collect();
                let _ = send.send(Work::Sound(sound));
                if what == "end" {
                    let _ = send.send(Work::End);
                    *now = None;
                }
            }
            _ => *now = None, // the take was canceled
        }
    }

    fn listen(&self, run: u64, work: Receiver<Work>) {
        let notes = |list: Vec<ravel_piano::Note>, from: f32| -> Value {
            let round = |x: f32| (f64::from(x) * 1000.0).round() / 1000.0;
            list.iter()
                .filter(|n| n.start >= from)
                .map(|n| json!([round(n.start), round(n.end), n.pitch, n.velocity, round(n.sure)]))
                .collect()
        };
        let (mut listener, mut heard) = (ravel_piano::Listener::default(), 0);
        for work in work {
            let Work::Sound(sound) = work else {
                (self.tell)(json!({ "t": "piano", "run": run, "done": true, "from": 0, "notes": notes(listener.finish(), 0.0) }));
                return;
            };
            heard += sound.len();
            if listener.push(&sound) {
                let from = (heard as f32 / ravel_piano::RATE as f32 - OPEN).max(0.0);
                (self.tell)(json!({ "t": "piano", "run": run, "from": from, "notes": notes(listener.notes(), from) }));
            }
        }
    }
}
