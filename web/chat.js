// The conversation with Claude beside the score. The app around this page runs the user's
// Claude Code (src/chat.rs), which reads the score through claude.js like any other Claude.
// The conversation lives only here and there, in memory, and ends with the window.
const Chat = (() => {
  const panel = document.getElementById("ask"), toggle = document.getElementById("b-ask");
  const make = (tag, cls, ...inside) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...inside); if (tag === "button") e.type = "button"; return e; };
  const icon = path => `<svg class="i" viewBox="0 0 20 20" aria-hidden="true">${path}</svg>`;
  const SEND = icon('<path d="M10 16V4M5 9l5-5 5 5"/>'), STOP = icon('<path class="f" d="M5.500 5.500h9v9h-9z"/>');

  let run = 1, started = false;   // the conversation, by number, and whether Claude knows of it
  let waiting = false, skip = 0;  // for an answer; how many stopped answers are still to end
  let topic = null, moved = false, asked = null; // what the next question is about; another piece was opened; the last question
  let answer = null, text = "", busy = null, job = 0;

  const log = make("div", "log"), hint = make("p", "hint", "Ask about the music, or for ideas to start with. Right-click a bar or a chord to ask about it.");
  log.setAttribute("role", "log");
  const box = make("textarea"), tag = make("span"), chip = make("button", "tag", tag, " ✕"), send = make("button", "send"), form = make("form", "", box, make("div", "", chip, send));
  const fresh = make("button", "", "New conversation"), shut = make("button", "", "✕"), on = make("button", "", "Turn on");
  const off = make("div", "off", make("span", "", "Claude can’t read or change the score until you turn it on. What it reads goes to Anthropic."), on);
  const title = make("span", "", "Claude");
  title.style.marginRight = "auto"; shut.setAttribute("aria-label", "Close"); chip.title = "Ask about the whole piece instead";
  box.placeholder = "Ask about the music"; box.setAttribute("aria-label", "Your question"); log.append(hint);
  panel.append(make("header", "", title, fresh, shut), log, off, form);

  // ---- Where to talk: in the Claude app, unless the user chose this panel. ----

  let here = localStorage.talk === "here";
  const button = (text, cls, run) => { const b = make("button", cls, text); b.onclick = () => { b.blur(); run(); }; return b; };
  const what = make("p"), go = button("", "main", () => { if (!Claude.on) document.getElementById("claude").click(); toApp(); }), wrong = make("p", "wrong");
  const app = make("div", "app", what, go, wrong,
    make("h3", "", "The first time"), make("p", "", "Add Ravel to the Claude app, so that Claude can read and change your score. Choose Install there. Do it again after updating Ravel."),
    button("Add Ravel to the Claude app", "outlined", () => { wrong.textContent = ""; Transport.chat("add"); }),
    make("h3", "", "Or talk here"), make("p", "", "The conversation can also be in this panel. That needs Claude Code on this computer."),
    button("Talk in this panel", "outlined", () => choose(true)));
  const leave = button("Use the Claude app instead", "leave", () => choose(false));
  panel.append(leave, app);

  function choose(panelToo) { if (waiting) stop(); here = panelToo; localStorage.talk = here ? "here" : "app"; wrong.textContent = ""; open(true); }

  // Opens a new chat there that starts with what it is about, and a question already typed here. The user completes and sends it.
  function toApp() {
    const open = () => Sketch.on ? `idea “${Sketch.name}”` : "score";
    wrong.textContent = "";
    Transport.chat("app", { text: (topic ? `About ${topic.detail}, in the ${open()} open in Ravel: ` : `About the ${open()} open in Ravel: `) + box.value.trim() });
    topic = null; box.value = ""; show();
  }

  function opened({ what, ok, found }) {
    if (ok) return;
    wrong.textContent = what === "extension" && !found ? "Ravel can’t find its file for the Claude app. Open Ravel.mcpb, which came with Ravel."
      : "The Claude app didn’t open. Install it from claude.com/download, then try again.";
    open(true);
  }

  function show() {
    app.hidden = here; log.hidden = fresh.hidden = leave.hidden = !here;
    what.replaceChildren(...(topic ? ["Ask about ", make("span", "tag", topic.label), " in a new chat in the Claude app."] : ["Ask about the music in a new chat in the Claude app."]),
      " Add your question there and send it." + (Claude.on ? "" : " Claude can read and change the score once you turn it on. What it reads goes to Anthropic."));
    go.textContent = Claude.on ? "Open the Claude app" : "Turn on and open the Claude app";
    off.hidden = !here || Claude.on; form.hidden = !here || !Claude.on;
    chip.hidden = !topic; tag.textContent = topic ? topic.label : "";
    send.innerHTML = waiting ? STOP : SEND;
    send.setAttribute("aria-label", waiting ? "Stop" : "Send"); send.title = waiting ? "Stop" : "Send (Return)";
    send.disabled = !waiting && !box.value.trim();
    fresh.disabled = !log.querySelector(".me, .note");
    box.style.height = "42px"; box.style.height = Math.max(42, box.scrollHeight) + "px";
  }

  function open(yes) {
    if (panel.hidden === yes) {
      panel.hidden = !yes; toggle.setAttribute("aria-pressed", yes);
      dispatchEvent(new Event("resize")); // the score has more or less room now
    }
    show();
    if (yes) (!here ? go : Claude.on ? box : on).focus({ preventScroll: true });
  }

  // ---- What a question is about ----

  const names = list => list.length === meta.tracks.length ? "all tracks" : list.map(Claude.nameOf).join(", ");
  const bars = (a, b) => a === b ? `bar ${a + 1}` : `bars ${a + 1} to ${b + 1}`;
  const capital = s => s[0].toUpperCase() + s.slice(1);

  // For a click on a bar: the selection if it is there, else that bar. Gives a label and what to tell Claude.
  function pointed(measure) {
    const k = view.measures.indexOf(measure), { bars: whole, notes } = Editor.selection();
    if (whole && k >= whole.from && k <= whole.to) return [capital(bars(whole.from, whole.to)), `${bars(whole.from, whole.to)}, ${names(whole.tracks)}, which the user selected`];
    const count = notes.reduce((n, p) => n + p.notes.length, 0);
    if (count && notes.some(p => p.notes.some(n => n[0] < measure.end && n[1] > measure.start))) {
      const say = n => { const m = view.measures.findIndex(x => n[0] < x.end); return `${Claude.pitch(n, view.key)} in bar ${m + 1} at ${Math.round(((n[0] - view.measures[m].start) / 960 + 1) * 100) / 100}`; };
      const list = notes.map(p => `${Claude.nameOf(p.track)}: ` + p.notes.slice(0, 16).map(say).join(", ") + (p.notes.length > 16 ? ` and ${p.notes.length - 16} more` : ""));
      return [count === 1 ? "This note" : `These ${count} notes`, `the selected ${count === 1 ? "note" : "notes"} (bar, and quarter note in it) of ${list.join("; ")}`];
    }
    return [capital(bars(k, k)), `${bars(k, k)}, all tracks`];
  }

  // In the Claude app this goes straight there, unless Claude is still off.
  // "request" is a question to start with, which the user can change.
  function about(label, detail, request = "") {
    topic = { label, detail };
    if (request) box.value = request;
    if (here || !Claude.on) open(true); else toApp();
  }

  // ---- Asking ----

  function ask() {
    const words = box.value.trim();
    if (!words || waiting || !Claude.on) return;
    hint.remove();
    const mine = make("div", "me", words);
    if (topic) mine.prepend(make("span", "tag", topic.label));
    log.append(mine);
    asked = { words, topic, mine };
    const note = moved && started ? "The user has opened another piece since the last question.\n" : "";
    Transport.chat("say", { run, text: note + (topic ? `About: ${topic.detail}\n\n` : "") + words });
    started = true; moved = false; waiting = true; topic = null; box.value = "";
    say("Thinking…"); show(); down(true);
  }

  function stop() {
    if (!waiting) return;
    Transport.chat("stop"); skip++; finish();
  }

  function finish() {
    clearTimeout(job); job = 0; draw();
    if (busy) busy.remove();
    busy = answer = null; text = ""; waiting = false; show();
  }

  function renew() {
    Transport.chat("end");
    run++; started = false; skip = 0; finish(); moved = false;
    log.replaceChildren(hint); show(); box.focus();
  }

  const say = what => { if (!busy) busy = make("p", "busy"); busy.textContent = what; log.append(busy); };
  const down = (always = false) => { if (always || log.scrollHeight - log.scrollTop - log.clientHeight < 90) log.scrollTop = log.scrollHeight; };

  // ---- Hearing back ----

  function receive(msg) {
    if (msg.is === "opened") return opened(msg);
    if (msg.run !== run) return; // from a conversation that has ended
    if (msg.is === "gone") { skip = 0; return gone(msg); }
    if (skip) { if (msg.is === "done") skip--; return; }
    if (!waiting) return;
    if (msg.is === "text") { if (busy) { busy.remove(); busy = null; } text += msg.text; job = job || setTimeout(() => { job = 0; draw(); down(); }, 40); }
    else if (msg.is === "part") { clearTimeout(job); job = 0; draw(); answer = null; text = ""; }
    else if (msg.is === "reading") { say("Reading the score…"); down(); }
    else if (msg.is === "signin") { back(); problem("Claude Code isn’t signed in yet. Open Terminal, type ", make("code", "", "claude"), " and press Return, and follow its steps. Then ask again here."); again(); }
    else if (msg.is === "done") { const failed = msg.failed; finish(); if (failed) problem(msg.text || "Claude couldn’t answer. Try again in a moment."); }
    down();
  }

  // Claude Code isn't there, or has left.
  function gone({ why, text: reason }) {
    const during = waiting;
    if (during) back();
    again();
    if (why === "missing") {
      problem("Talking here needs Claude Code on this computer. You can use the normal Claude app instead, or install Claude Code, sign in there once and ask again here.", document.createElement("br"),
        button("Use the Claude app", "main", () => choose(false)), " ", button("Show me how to install", "outlined", () => Transport.chat("help")));
    } else if (why === "old") problem("Your Claude Code is too old for this. Open Terminal, run ", make("code", "", "claude update"), ", then ask again here.");
    else if (during) problem("Claude Code stopped. Ask again to start over." + (reason ? " It said: " + reason.slice(-300) : ""));
    else if (log.querySelector(".me")) problem("Claude Code stopped. Your next question starts a new conversation, so Claude won’t remember this one.");
  }

  // The next question starts Claude Code afresh.
  const again = () => { Transport.chat("end"); run++; started = false; skip = 0; finish(); };
  // Puts an unanswered question back, to send it again.
  function back() {
    if (!asked) return;
    if (!box.value) { box.value = asked.words; topic = asked.topic; }
    asked.mine.remove(); asked = null;
  }
  function problem(...inside) { log.append(make("div", "note", ...inside)); show(); down(true); }

  // ---- Writing an answer ----

  function draw() {
    if (!text.trim()) return;
    if (!answer) { answer = make("div", "it"); log.append(answer); }
    answer.replaceChildren(...blocks(text));
  }

  // Claude may use paragraphs, lists, bold, italics and code. Everything else stays as text.
  function blocks(source) {
    const out = [];
    let last = null;
    for (const line of source.split("\n")) {
      const item = /^\s*(?:[-*•]|(\d+)[.)])\s+(.*)/.exec(line), kind = item ? item[1] ? "ol" : "ul" : "p";
      if (!line.trim()) { if (last && last.tagName === "P") last = null; continue; }
      if (!last || last.tagName.toLowerCase() !== kind) { last = make(kind); if (kind === "ol") last.start = +item[1]; out.push(last); }
      else if (kind === "p") last.append(make("br"));
      (item ? last.appendChild(make("li")) : last).append(...inline(item ? item[2] : line.replace(/^#+\s+/, "")));
    }
    return out;
  }

  function inline(source) {
    const out = [], parts = /\*\*(.+?)\*\*|\*([^\s*](?:[^*]*[^\s*])?)\*|`([^`]+)`|\b[Bb]ars? (\d+)(?:(?:\s?[-–]\s?| to | and )(\d+))?(?!\d)/g;
    let at = 0;
    for (const m of source.matchAll(parts)) {
      out.push(source.slice(at, m.index)); at = m.index + m[0].length;
      if (m[1]) out.push(make("b", "", ...inline(m[1]))); else if (m[2]) out.push(make("i", "", ...inline(m[2])));
      else if (m[3]) out.push(make("code", "", m[3]));
      else {
        const a = +m[4], b = +(m[5] || a);
        if (!view || a < 1 || b < a || b > view.measures.length) { out.push(m[0]); continue; }
        const link = make("button", "bars", m[0]);
        link.title = "Show in the score"; link.onclick = () => { link.blur(); Editor.selectBars(a - 1, b - 1); };
        out.push(link);
      }
    }
    return out.concat(source.slice(at)).filter(x => x !== "");
  }

  // ---- Controls ----

  toggle.onclick = () => { toggle.blur(); open(panel.hidden); };
  shut.onclick = () => open(false);
  fresh.onclick = renew;
  chip.onclick = () => { topic = null; show(); box.focus(); };
  on.onclick = () => { document.getElementById("claude").click(); box.focus(); };
  send.onclick = () => waiting ? stop() : ask();
  form.onsubmit = e => e.preventDefault();
  box.oninput = show;
  panel.addEventListener("keydown", e => {
    e.stopPropagation(); // not an editing shortcut
    const command = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (e.key === "Escape") { e.preventDefault(); if (waiting) stop(); else document.activeElement.blur(); }
    else if (e.target !== box) return;
    else if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(); }
    // The app's menu leaves these to the page, as they mean something else in the score.
    else if (command && k === "a") { e.preventDefault(); box.select(); }
    else if (command && k === "x") { e.preventDefault(); document.execCommand("cut"); }
    else if (command && k === "z") { e.preventDefault(); document.execCommand(e.shiftKey ? "redo" : "undo"); }
  });
  // Turning the switch off also ends an answer that is being written.
  document.addEventListener("claude", () => { if (!Claude.on) stop(); show(); });
  show();

  return { about, pointed, receive, open, opened() { topic = null; moved = true; show(); } };
})();
