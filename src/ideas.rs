//! Keeps the user's musical ideas: one file for each, one for how they lie on the board,
//! and recordings beside them. The user chose this for ideas only. Scores are never saved.
//!
//!   <id>.json   the idea, in the format at the top of web/ideas.js
//!   <id>.m4a    its recording, if there is one (or .webm, .wav)
//!   <id>.part   a recording that is still arriving
//!   board.json  where the cards lie, with the headings and notes between them
//!   Deleted/    what was deleted since Ravel was opened, so that it can come back
use serde_json::{Value, json};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

const KINDS: [(&str, &str); 3] = [("m4a", "audio/mp4"), ("webm", "audio/webm"), ("wav", "audio/wav")];

pub struct Ideas {
    folder: PathBuf,
}

/// Ids come from the page and become file names, so nothing else may get through.
fn safe(id: &Value) -> io::Result<&str> {
    id.as_str()
        .filter(|id| (8..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric()))
        .ok_or_else(|| io::Error::other("that idea has no proper id"))
}

/// Writes beside the old file first, so that a crash never leaves half of one.
fn replace(file: &Path, data: &[u8]) -> io::Result<()> {
    let fresh = file.with_extension("new");
    let mut out = fs::File::create(&fresh)?;
    io::Write::write_all(&mut out, data)?;
    out.sync_all()?;
    fs::rename(fresh, file)
}

pub fn decode(text: &str) -> Option<Vec<u8>> {
    let (mut out, mut bits, mut count) = (Vec::with_capacity(text.len() / 4 * 3), 0u32, 0);
    for b in text.trim_end_matches('=').bytes() {
        let v = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return None,
        };
        bits = bits << 6 | u32::from(v);
        count += 6;
        if count >= 8 {
            count -= 8;
            out.push((bits >> count) as u8);
        }
    }
    Some(out)
}

impl Ideas {
    pub fn new(folder: PathBuf) -> Ideas {
        Ideas { folder }
    }

    /// Carries out what the page asks for. Always answers, in words the user can read if it failed.
    pub fn answer(&self, message: &Value) -> Value {
        let done = match message["what"].as_str() {
            Some("load") => self.load(),
            Some("save") => self.save(&message["idea"]),
            Some("board") => self.ready().and_then(|()| replace(&self.folder.join("board.json"), message["board"].to_string().as_bytes())).map(|()| json!({})),
            Some("delete") => self.shift(&message["idea"], true),
            Some("restore") => self.shift(&message["idea"], false),
            Some("record") => self.record(message),
            Some("silence") => self.silence(&message["idea"]),
            _ => Err(io::Error::other("Ravel doesn't know how to do that")),
        };
        match done {
            Ok(mut result) => {
                result["ok"] = json!(true);
                result
            }
            Err(e) => json!({ "ok": false, "reason": format!("Ravel couldn't reach its folder of ideas: {e}") }),
        }
    }

    fn ready(&self) -> io::Result<()> {
        fs::create_dir_all(&self.folder)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&self.folder, fs::Permissions::from_mode(0o700))?;
        }
        Ok(())
    }

    fn load(&self) -> io::Result<Value> {
        if !self.folder.exists() {
            return Ok(json!({ "ideas": [], "board": null, "damaged": 0 })); // made once there is something to keep
        }
        let bin = self.folder.join("Deleted");
        if bin.exists() {
            fs::remove_dir_all(bin)?;
        }
        let (mut ideas, mut damaged) = (Vec::new(), 0);
        for entry in fs::read_dir(&self.folder)? {
            let file = entry?.path();
            let name = file.file_stem().unwrap_or_default().to_string_lossy().into_owned();
            if file.extension().is_some_and(|e| e == "part") {
                let _ = fs::remove_file(&file); // a recording that was never finished
                continue;
            }
            if file.extension().is_none_or(|e| e != "json") || name == "board" {
                continue;
            }
            match fs::read(&file).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()) {
                Some(idea) if idea["id"] == json!(name) && idea["notes"].is_array() => ideas.push(idea),
                _ => damaged += 1, // left where it is, for the user to look at
            }
        }
        let board = match fs::read(self.folder.join("board.json")) {
            Ok(bytes) => serde_json::from_slice(&bytes).unwrap_or(Value::Null),
            Err(_) => Value::Null,
        };
        Ok(json!({ "ideas": ideas, "board": board, "damaged": damaged }))
    }

    fn save(&self, idea: &Value) -> io::Result<Value> {
        let file = self.folder.join(safe(&idea["id"])?).with_extension("json");
        self.ready()?;
        replace(&file, idea.to_string().as_bytes())?;
        Ok(json!({}))
    }

    /// Moves an idea and its recording to the deleted ones, or back.
    fn shift(&self, id: &Value, away: bool) -> io::Result<Value> {
        let (id, bin) = (safe(id)?, self.folder.join("Deleted"));
        fs::create_dir_all(&bin)?;
        let (from, to) = if away { (&self.folder, &bin) } else { (&bin, &self.folder) };
        for end in KINDS.iter().map(|k| k.0).chain(["json"]) {
            let name = format!("{id}.{end}");
            if from.join(&name).exists() {
                fs::rename(from.join(&name), to.join(&name))?;
            }
        }
        Ok(json!({}))
    }

    /// A long recording comes in pieces: "at" is the byte where this one begins, and "more" says that another follows.
    /// It gets its name with the last one, so that half a recording is never taken for a whole.
    fn record(&self, message: &Value) -> io::Result<Value> {
        let id = safe(&message["idea"])?;
        let kind = message["type"].as_str().unwrap_or("").split(';').next().unwrap_or("");
        let end = KINDS.iter().find(|k| k.1 == kind).ok_or_else(|| io::Error::other("it can't keep this kind of recording"))?.0;
        let data = decode(message["data"].as_str().unwrap_or("")).ok_or_else(|| io::Error::other("the recording arrived damaged"))?;
        self.ready()?;
        let (part, at) = (self.folder.join(format!("{id}.part")), message["at"].as_u64().unwrap_or(0));
        let mut out = fs::OpenOptions::new().create(at == 0).write(true).append(at > 0).truncate(at == 0).open(&part)?;
        if out.metadata()?.len() != at {
            return Err(io::Error::other("a piece of the recording is missing"));
        }
        io::Write::write_all(&mut out, &data)?;
        if message["more"] == true {
            return Ok(json!({}));
        }
        out.sync_all()?;
        drop(out);
        self.silence(&message["idea"])?;
        fs::rename(part, self.folder.join(format!("{id}.{end}")))?;
        Ok(json!({}))
    }

    /// Deletes a recording for good and keeps the notes.
    fn silence(&self, id: &Value) -> io::Result<Value> {
        let id = safe(id)?;
        for (end, _) in KINDS {
            let file = self.folder.join(format!("{id}.{end}"));
            if file.exists() {
                fs::remove_file(file)?;
            }
        }
        Ok(json!({}))
    }

    /// For the page to play: the kind of sound and its bytes.
    pub fn recording(&self, id: &str) -> Option<(&'static str, Vec<u8>)> {
        let id = json!(id);
        let id = safe(&id).ok()?;
        KINDS.iter().find_map(|(end, kind)| Some((*kind, fs::read(self.folder.join(format!("{id}.{end}"))).ok()?)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fresh(name: &str) -> (Ideas, PathBuf) {
        let folder = std::env::temp_dir().join(format!("ravel-ideas-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&folder);
        (Ideas::new(folder.join("Ideas")), folder)
    }

    #[test]
    fn keeps_deletes_and_brings_back() {
        let (ideas, folder) = fresh("keeps");
        let ask = |v: Value| ideas.answer(&v);
        let list = || ask(json!({ "what": "load" }))["ideas"].as_array().unwrap().len();
        assert_eq!(list(), 0);
        let idea = json!({ "id": "abcd1234", "name": "Tune", "notes": [[0, 960, 60]] });
        assert_eq!(ask(json!({ "what": "save", "idea": idea }))["ok"], true);
        assert_eq!(ask(json!({ "what": "record", "idea": "abcd1234", "type": "audio/mp4;codecs=x", "data": "SGVsbG8=" }))["ok"], true);
        assert_eq!(ideas.recording("abcd1234"), Some(("audio/mp4", b"Hello".to_vec())));
        ask(json!({ "what": "board", "board": { "places": { "abcd1234": [1, 2] } } }));
        assert_eq!(ask(json!({ "what": "load" })), json!({ "ok": true, "ideas": [idea], "damaged": 0, "board": { "places": { "abcd1234": [1, 2] } } }));
        ask(json!({ "what": "delete", "idea": "abcd1234" }));
        assert!(ideas.recording("abcd1234").is_none());
        ask(json!({ "what": "restore", "idea": "abcd1234" }));
        assert!(ideas.recording("abcd1234").is_some());
        ask(json!({ "what": "silence", "idea": "abcd1234" }));
        assert!(ideas.recording("abcd1234").is_none());
        assert_eq!(list(), 1);
        ask(json!({ "what": "delete", "idea": "abcd1234" }));
        assert_eq!(list(), 0); // and loading empties the deleted ones
        ask(json!({ "what": "restore", "idea": "abcd1234" }));
        assert_eq!(list(), 0);
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn takes_a_recording_in_pieces() {
        let (ideas, folder) = fresh("pieces");
        let piece = |at: usize, data: &str, more: bool| ideas.answer(&json!({ "what": "record", "idea": "abcd1234", "type": "audio/wav", "data": data, "at": at, "more": more }))["ok"] == true;
        assert!(piece(0, "SGVsbG8=", true));
        assert!(ideas.recording("abcd1234").is_none());
        assert!(!piece(9, "SGVsbG8=", true)); // one went missing
        assert!(piece(5, "SGVsbG8=", false));
        assert_eq!(ideas.recording("abcd1234"), Some(("audio/wav", b"HelloHello".to_vec())));
        assert!(piece(0, "SGVsbG8=", true)); // a new one that is never finished
        ideas.answer(&json!({ "what": "load" }));
        assert!(!folder.join("Ideas/abcd1234.part").exists());
        assert_eq!(ideas.recording("abcd1234"), Some(("audio/wav", b"HelloHello".to_vec())));
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn refuses_odd_ids_and_counts_damaged_files() {
        let (ideas, folder) = fresh("odd");
        for id in ["../../etc", "a", "abcd/1234", "board.json"] {
            assert_eq!(ideas.answer(&json!({ "what": "save", "idea": { "id": id, "notes": [] } }))["ok"], false, "{id}");
            assert!(ideas.recording(id).is_none());
        }
        ideas.answer(&json!({ "what": "load" }));
        fs::create_dir_all(folder.join("Ideas")).unwrap();
        fs::write(folder.join("Ideas/abcd1234.json"), "{ half").unwrap();
        assert_eq!(ideas.answer(&json!({ "what": "load" }))["damaged"], 1);
        assert!(folder.join("Ideas/abcd1234.json").exists());
        fs::remove_dir_all(folder).unwrap();
    }
}
