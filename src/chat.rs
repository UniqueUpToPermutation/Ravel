//! The conversation with Claude inside the window. Ravel starts the Claude Code that
//! the user installed and signed in to, unchanged, and talks to it over its input and
//! output. Ravel never handles the sign-in: Anthropic doesn't allow other apps to.
//! Claude Code gets Ravel's own tools (src/claude.rs) and no others, and saves nothing.
use crate::config;
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex};

const HELP: &str = "https://code.claude.com/docs/en/setup";
const PROMPT: &str = "You are Claude, talking with a composer in a panel beside the score in Ravel, an app that shows a music project as \
sheet music. Look at the music with your tools before you say anything about it, but only at the bars and instruments the question needs, as the composer waits while you read. A question may start with a line that says what it is about. \
Answer like a thoughtful colleague: the point first, in a few short sentences of plain words, as the panel is narrow. Use bold, italics \
and short lists at most, no headings or tables. Write bars as \"bar 7\" or \"bars 5 to 8\", which become links, and notes as C♯ or B♭, with an \
octave only where it matters. If the project is still empty, talk about ideas and ways to begin. An idea that the composer laid over the score, and their directions for it, are read with read_idea. You can't hear the music, so leave judgments of sound to the composer. Change the score only when asked to, and otherwise suggest in words. \
Your tools do what the composer can do in Ravel, such as adding instruments and playing the piece, so do what is asked instead of explaining how. \
Choosing the sound of a track, and changing the tempo, the meter or lyrics, is only possible in Instrument X; say that plainly. \
After a change, say in a sentence what you wrote; the composer sees it marked in the score and can play, keep or undo it.";

type Tell = Arc<dyn Fn(Value) + Send + Sync>;

/// One conversation. `run` is the page's number for it, so that late words from an
/// earlier one can be told apart.
struct Live {
    run: u64,
    child: Child,
    input: ChildStdin,
}

pub struct Chat {
    tell: Tell,
    live: Mutex<Option<Live>>,
}

impl Chat {
    pub fn new(tell: impl Fn(Value) + Send + Sync + 'static) -> Arc<Chat> {
        Arc::new(Chat { tell: Arc::new(tell), live: Mutex::new(None) })
    }

    /// Passes on a question, starting Claude Code for the first one. May take a few
    /// seconds, so not for the window's thread.
    pub fn say(&self, run: u64, text: &str) {
        let gone = |why: &str, text: String| (self.tell)(json!({ "t": "chat", "run": run, "is": "gone", "why": why, "text": text }));
        let started = self.live.lock().unwrap().as_ref().is_some_and(|l| l.run == run);
        let program = if started { None } else { find() };
        if !started && program.is_none() {
            return gone("missing", String::new());
        }
        let mut live = self.live.lock().unwrap();
        if let Some(program) = program {
            finish(live.take());
            match start(program, run, self.tell.clone()) {
                Ok(new) => *live = Some(new),
                Err(e) => return gone("other", e.to_string()),
            }
        }
        // If it has left, its reader says so.
        if let Some(live) = live.as_mut() {
            let _ = send(&mut live.input, json!({ "type": "user", "message": { "role": "user", "content": text } }));
        }
    }

    /// Ends the answer that is being written, not the conversation.
    pub fn stop(&self) {
        if let Some(live) = self.live.lock().unwrap().as_mut() {
            let _ = send(&mut live.input, json!({ "type": "control_request", "request_id": "stop", "request": { "subtype": "interrupt" } }));
        }
    }

    pub fn end(&self) {
        finish(self.live.lock().unwrap().take());
    }
}

fn send(input: &mut ChildStdin, message: Value) -> std::io::Result<()> {
    input.write_all(format!("{message}\n").as_bytes())?;
    input.flush()
}

fn finish(live: Option<Live>) {
    if let Some(mut live) = live {
        let _ = live.child.kill();
        let _ = live.child.wait();
    }
}

/// How to start Claude Code: only Ravel's tools, none of the user's own settings,
/// and no record of the conversation on disk.
fn command(program: PathBuf) -> std::io::Result<Command> {
    let server = json!({ "mcpServers": { "ravel": { "type": "stdio", "command": std::env::current_exe()?, "args": ["--mcp"],
        "env": { "RAVEL_CLAUDE_SOCKET": config::claude_socket_path() } } } });
    // Tests have a script in its place.
    let mut command = if cfg!(debug_assertions) && program.extension().is_some_and(|e| e == "js") {
        let mut node = Command::new("node");
        node.arg(program);
        node
    } else {
        Command::new(program)
    };
    command
        .args(["--print", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages"])
        .args(["--no-session-persistence", "--setting-sources", "", "--disable-slash-commands", "--no-chrome"])
        .args(["--tools", "", "--allowedTools", "mcp__ravel", "--strict-mcp-config", "--mcp-config", &server.to_string()])
        .args(["--system-prompt", PROMPT])
        .env("CLAUDE_CODE_DISABLE_AUTO_MEMORY", "1")
        .env("ENABLE_TOOL_SEARCH", "false") // so few tools need no searching
        .env("MAX_MCP_OUTPUT_TOKENS", "100000") // it writes longer answers to a file
        .current_dir(config::private_folder())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    Ok(command)
}

fn start(program: PathBuf, run: u64, tell: Tell) -> std::io::Result<Live> {
    let mut child = command(program)?.spawn()?;
    let (input, output, mut errors) = (child.stdin.take().unwrap(), child.stdout.take().unwrap(), child.stderr.take().unwrap());
    let complaint = std::thread::spawn(move || {
        let mut text = Vec::new();
        let _ = errors.read_to_end(&mut text);
        String::from_utf8_lossy(&text).trim().to_string()
    });
    std::thread::spawn(move || {
        for line in BufReader::new(output).lines() {
            let Ok(line) = line else { break };
            if let Some(mut message) = serde_json::from_str(&line).ok().and_then(|m| understand(&m)) {
                message["t"] = "chat".into();
                message["run"] = run.into();
                tell(message);
            }
        }
        let text = complaint.join().unwrap_or_default();
        let why = if text.contains("unknown option") { "old" } else { "other" };
        tell(json!({ "t": "chat", "run": run, "is": "gone", "why": why, "text": text }));
    });
    Ok(Live { run, child, input })
}

/// What one line from Claude Code means for the page, if anything.
fn understand(line: &Value) -> Option<Value> {
    let event = &line["event"];
    match line["type"].as_str()? {
        "stream_event" if event["type"] == "content_block_delta" && event["delta"]["type"] == "text_delta" => {
            Some(json!({ "is": "text", "text": event["delta"]["text"] }))
        }
        "stream_event" if event["type"] == "content_block_start" => match event["content_block"]["type"].as_str()? {
            "text" => Some(json!({ "is": "part" })),
            "tool_use" => Some(json!({ "is": "reading" })),
            _ => None,
        },
        "assistant" if line["error"] == "authentication_failed" => Some(json!({ "is": "signin" })),
        "result" => Some(json!({ "is": "done", "failed": line["is_error"] == true, "text": line["result"] })),
        _ => None,
    }
}

/// Apps opened from the Dock don't get the user's PATH, so this looks in the usual
/// places first and then asks the user's shell.
fn find() -> Option<PathBuf> {
    let known = config::claude_code();
    if !known.is_empty() {
        return Some(PathBuf::from(known)).filter(|p| p.is_file());
    }
    let home = PathBuf::from(std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })?);
    let name = if cfg!(windows) { "claude.exe" } else { "claude" };
    let mut places = vec![home.join(".local/bin"), home.join(".claude/local")];
    if cfg!(windows) {
        places.extend(std::env::var_os("LOCALAPPDATA").map(|f| PathBuf::from(f).join("Microsoft/WinGet/Links")));
    } else {
        places.extend(["/opt/homebrew/bin".into(), "/usr/local/bin".into()]);
    }
    places.extend(std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default()));
    places.into_iter().map(|p| p.join(name)).find(|p| p.is_file()).or_else(ask_shell)
}

#[cfg(unix)]
fn ask_shell() -> Option<PathBuf> {
    let shell = std::env::var("SHELL").unwrap_or("/bin/zsh".into());
    let said = Command::new(shell).args(["-lc", "command -v claude"]).stdin(Stdio::null()).stderr(Stdio::null()).output().ok()?;
    let path = PathBuf::from(String::from_utf8_lossy(&said.stdout).lines().last()?.trim());
    (path.is_absolute() && path.is_file()).then_some(path)
}

#[cfg(windows)]
fn ask_shell() -> Option<PathBuf> {
    None
}

/// Shows how to install Claude Code, in the browser.
pub fn help() {
    open(HELP);
}

/// Opens a new chat in the Claude app with this text filled in. The user sends it.
/// https://claude.com/docs/desktop/deep-links
pub fn new_chat(text: &str) -> Value {
    let link = new_chat_link(text);
    json!({ "t": "chat", "is": "opened", "what": "chat", "ok": open(&link), "link": link })
}

fn new_chat_link(text: &str) -> String {
    let safe = |b: u8| b.is_ascii_alphanumeric() || b"-_.~".contains(&b);
    let encoded: String = text.bytes().map(|b| if safe(b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
    format!("claude://claude.ai/new?q={encoded}")
}

/// Opens the file that adds Ravel to the Claude app, which then asks the user.
pub fn add_to_app() -> Value {
    let file = std::env::current_exe().ok().and_then(|exe| {
        let folder = exe.parent()?;
        [folder.join("../Resources/Ravel.mcpb"), folder.join("Ravel.mcpb")].into_iter().find(|p| p.is_file())
    });
    let ok = file.as_ref().is_some_and(|f| open(f));
    json!({ "t": "chat", "is": "opened", "what": "extension", "ok": ok, "found": file.is_some() })
}

/// Opens a link or file as a double-click would. False if no app takes it. Windows doesn't tell.
pub fn open(what: impl AsRef<std::ffi::OsStr>) -> bool {
    if cfg!(debug_assertions) && std::env::var_os("RAVEL_TEST").is_some() {
        return true; // a check must not open apps
    }
    let result = Command::new(if cfg!(windows) { "explorer" } else { "/usr/bin/open" }).arg(what).status();
    result.is_ok_and(|status| cfg!(windows) || status.success())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_to_the_claude_app() {
        assert_eq!(new_chat_link("Bar 7 & C♯?"), "claude://claude.ai/new?q=Bar%207%20%26%20C%E2%99%AF%3F");
    }

    #[test]
    fn understands_claude_code() {
        let delta = json!({ "type": "stream_event", "event": { "type": "content_block_delta", "delta": { "type": "text_delta", "text": "Bar 7" } } });
        assert_eq!(understand(&delta).unwrap()["text"], "Bar 7");
        let thinking = json!({ "type": "stream_event", "event": { "type": "content_block_delta", "delta": { "type": "thinking_delta", "thinking": "x" } } });
        assert!(understand(&thinking).is_none());
        let out = json!({ "type": "assistant", "error": "authentication_failed", "message": {} });
        assert_eq!(understand(&out).unwrap()["is"], "signin");
        assert!(understand(&json!({ "type": "system", "subtype": "init" })).is_none());
    }
}
