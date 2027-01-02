// Recording: sing to a click, and the notes appear in the score as a draft to check.
// The sound stays in this page's memory until the take is added or discarded. It never leaves the
// computer, and is only saved with a take that the user keeps as an idea.
//
//   microphone -> capture.js -> pitch.js (notes in seconds) -> rhythm.js (notes in ticks) -> Editor.layDraft
//
// Another way in, such as MIDI, only has to hand over notes as { start, end, pitch, sure }.
const Listen = (() => {
  const el = id => document.getElementById(id);
  const windows = /^Win/.test(navigator.platform), NAMES = ["C", "D", "E", "F", "G", "A", "B"];
  const LONGEST = 180, LEAD = 0.5; // seconds: the longest take, and how much before the first beat is heard
  let mode = "", context = null, stream = null, node = null, ear = null, clock = null, timer = null, playing = null;
  let now = null;   // the recording: { spot, first, beat, clicks, ... }
  let take = null;  // the take being checked: { spot, notes, sound, rate, offset, options, doubts }

  const mark = { "-1": "♭", 0: "", 1: "♯", 2: "𝄪", "-2": "𝄫" };
  const nameOf = pitch => { const s = Score.spell(pitch, view.key, null); return s.letter + mark[s.alter]; };
  const many = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const measures = end => Score.buildMeasures(meta.meters, end);
  const barAt = t => measures(t + 1).length;
  const speed = () => +el("clickspeed").value;

  // ---- The microphone ----

  const TROUBLE = {
    NotAllowedError: windows ? "Ravel isn't allowed to use the microphone. Allow it in Windows Settings > Privacy & security > Microphone, then try again."
      : "Ravel isn't allowed to use the microphone. Allow it in System Settings > Privacy & Security > Microphone, then open Ravel again.",
    NotFoundError: "Ravel can't find a microphone. Connect one, or choose one in the computer's sound settings, then try again.",
    missing: "This copy of Ravel can't use the microphone. Open the Ravel app itself, rather than running it from its source code.",
    NotReadableError: "The microphone is in use by another program. Close that program, then try again."
  };
  async function open() {
    context = context || new AudioContext();
    await Promise.race([context.resume(), new Promise((_, no) => setTimeout(no, 3000, { name: "silent" }))]);
    if (Listen.source) return Listen.source(context); // tests sing through this
    if (!navigator.mediaDevices) throw { name: "missing" };
    // What makes speech clearer on a call spoils singing.
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    return context.createMediaStreamSource(stream);
  }
  async function capture(source, heard) {
    try {
      await context.audioWorklet.addModule("capture.js");
      node = new AudioWorkletNode(context, "capture", { numberOfOutputs: 1 });
      node.port.onmessage = e => heard(e.data.sound, e.data.at);
    } catch (e) { // an older web view
      node = context.createScriptProcessor(2048, 1, 1);
      node.onaudioprocess = e => heard(e.inputBuffer.getChannelData(0).slice(), e.playbackTime - 2 * 2048 / context.sampleRate);
    }
    source.connect(node); node.connect(context.destination); // silent, but keeps it running
    node.source = source;
  }
  function close() {
    if (node) { node.source.disconnect(); node.disconnect(); node = null; }
    if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; } // the sign that the microphone is on goes out
    cancelAnimationFrame(clock); clearInterval(timer);
  }

  // Listening runs beside the page where that is possible, so that the score stays quick.
  function listener(answer) {
    try {
      const w = new Worker("pitch.js");
      w.onmessage = e => answer(e.data);
      w.onerror = () => { if (mode) fail("Ravel couldn't start listening. Close Ravel, open it again, then try once more."); };
      return { post: (m, t) => w.postMessage(m, t), end: () => w.terminate() };
    } catch (e) { return null; }
  }

  // ---- The click ----

  function click(at, strong) {
    const tone = context.createOscillator(), gain = context.createGain();
    tone.frequency.value = strong ? 2600 : 2000;
    gain.gain.setValueAtTime(0.0001, at); gain.gain.exponentialRampToValueAtTime(strong ? 0.5 : 0.28, at + 0.002); gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.035);
    tone.connect(gain).connect(context.destination);
    tone.start(at); tone.stop(at + 0.04);
    now.sounding.push(tone);
  }
  // The beats from one bar before the take on, as { t, strong }. The count-in has the length
  // of the bar where the take begins, and ends on its first note also within a bar.
  function beatsFrom(from) {
    const ms = measures(from + 1), m = ms[ms.length - 1], out = [];
    for (let t = m.start; t < m.end; t += m.beat) { const at = t < from ? t : t - (m.end - m.start); if (at >= from - (m.end - m.start)) out.push({ t: at, strong: t === m.start }); }
    return out.sort((a, b) => a.t - b.t);
  }
  // Runs by a timer, as a page that is out of sight draws nothing.
  function schedule() {
    if (mode !== "recording") return;
    if (context.currentTime - now.zero > LONGEST) { stop(); return Editor.message("A take can be up to three minutes long, so Ravel stopped here."); }
    const r = now, until = context.currentTime + 0.4;
    while (r.next < r.beats.length || r.grown < 400) {
      if (r.next >= r.beats.length) {
        const ms = measures(r.reach + 1), m = ms[ms.length - 1];
        for (let t = m.start; t < m.end; t += m.beat) if (t >= r.reach) r.beats.push({ t, strong: t === m.start });
        r.reach = m.end; r.grown++;
      }
      const b = r.beats[r.next], at = r.zero + (b.t - r.spot.t) / r.perSecond;
      if (at > until) break;
      if (at > context.currentTime - 0.01 && (el("click").checked || b.t < r.spot.t)) click(at, b.strong);
      r.next++;
    }
  }

  // ---- Recording ----

  async function start() {
    if (mode) return;
    mode = "opening"; Editor.message("");
    try {
      if (Editor.drafting) { dropTake(); Editor.endDraft(false); }
      const problem = meta ? await Editor.rest() : "Open a project in Instrument X first. Then you can record into it.";
      if (problem) { mode = ""; return Editor.message(problem); }
      const spot = Editor.spotForTake();
      if (!spot) { mode = ""; return; }
      const source = await open();
      const perSecond = (meta.bpm || 120) * speed() / 60 * 960;
      now = { spot, perSecond, beats: beatsFrom(spot.t), next: 0, grown: 0, reach: spot.t, sounding: [], frames: [], notes: [], octaves: 0, loud: 0, peak: 0, first: null };
      ear = listener(heard);
      if (!ear) throw { name: "deaf" };
      ear.post({ rate: context.sampleRate });
      await capture(source, sound);
      now.zero = context.currentTime + 0.25 + (spot.t - now.beats[0].t) / perSecond;
      if (source.begin) source.begin(now.zero);
      mode = "recording";
      makeRoom(); show(); schedule(); timer = setInterval(schedule, 100); tick();
    } catch (e) {
      close(); if (ear) ear.end(); ear = now = null; mode = ""; show();
      Editor.message(TROUBLE[e.name] || "Ravel couldn't start the microphone. Check that one is connected, then try again.");
    }
  }

  // Sound from just before the first beat on goes to the listener.
  function sound(piece, at) {
    if (mode !== "recording") return;
    let peak = 0;
    for (const x of piece) peak = Math.max(peak, Math.abs(x));
    now.loud = Math.max(peak, now.loud * 0.85); now.peak = Math.max(now.peak, peak);
    if (at + piece.length / context.sampleRate < now.zero - LEAD) return;
    if (now.first === null) now.first = at;
    ear.post({ sound: piece }, [piece.buffer]);
  }

  // How much later than the click a voice arrives: the way to the headphones and back.
  const delay = () => Math.min(0.4, (context.outputLatency || context.baseLatency || 0) + 0.02) + (+localStorage.late || 0);
  const options = r => ({ bpm: r.perSecond / 16, from: r.spot.t, shortest: Math.max(120, Math.min(480, +el("grid").value)), triplets: el("triplets").checked, key: view ? view.key : null, middle: r.spot.middle, late: r.late });
  const inTake = (list, r) => list.map(n => ({ ...n, start: n.start + r.offset, end: n.end + r.offset }));

  function heard(msg) {
    if (!now) return;
    if (msg.done) return finished(msg);
    now.offset = now.first - now.zero; now.late = delay();
    for (const f of msg.frames) { now.frames.push(f.sure > 0.5 ? f.pitch : null); }
    if (!msg.notes) return;
    const found = Rhythm.write(inTake(msg.notes, now), options(now));
    now.notes = found.notes; now.octaves = found.octaves;
  }

  function stop() {
    if (mode !== "recording") return;
    mode = "finishing";
    now.sounding.forEach(t => { try { t.stop(); } catch (e) {} });
    close();
    if (now.first === null) return fail("The recording was stopped before the first beat. Start again, and sing after the count.");
    ear.post({ end: true });
    show();
  }
  function fail(why) {
    if (now) now.sounding.forEach(t => { try { t.stop(); } catch (e) {} });
    close(); if (ear) ear.end(); ear = now = null; mode = "";
    Editor.room = 0; trace(); show(); render();
    Editor.message(why);
  }

  function finished(msg) {
    const r = now;
    ear.end(); ear = null;
    if (!check(r, inTake(msg.notes, r), msg)) return fail(r.peak < 0.01 ? "Ravel heard almost nothing. Check which microphone is chosen in the computer's sound settings, then try again."
      : "Ravel didn't hear any notes. Sing a little louder or closer to the microphone, on a syllable such as “la”.");
  }

  // Shows notes that were heard as a draft. "r" says where they go and how fast: { spot, perSecond, offset, late }.
  // False if nothing is left of them on the beat.
  function check(r, list, { sound = null, rate = 0 } = {}) {
    const written = Rhythm.write(list, options(r));
    if (!written.notes.length) return false;
    now = null; mode = "checking"; Editor.room = 0; trace();
    // The notes keep their seconds, and the sound its rate, for as long as the take is there.
    take = { spot: r.spot, notes: list, sound, rate, offset: r.offset, perSecond: r.perSecond, late: written.late, octaves: written.octaves,
      doubts: new Map(written.notes.filter(n => n.other !== null).map(n => [n.on + "|" + n.pitch, n])) };
    Editor.layDraft(take.spot, written.notes);
    // A steady difference from what was expected belongs to this computer, so the next take starts from it.
    if (sound && written.notes.length >= 6) localStorage.late = Math.max(-0.15, Math.min(0.3, (+localStorage.late || 0) + (written.late - r.late) / 2)).toFixed(3);
    show();
    Editor.reveal(el("overlay").querySelector(".draft") || el("take"));
    return true;
  }

  // ---- What is shown ----

  const button = (text, run, cls = "outlined", title = "") => { const b = document.createElement("button"); b.type = "button"; b.className = cls; b.textContent = text; b.title = title; b.onclick = () => { b.blur(); Editor.message(""); run(); }; return b; };
  const words = (cls, text) => { const s = document.createElement("span"); s.className = cls; s.textContent = text; return s; };

  function show() {
    const box = el("take");
    el("b-listen").setAttribute("aria-pressed", String(mode === "recording"));
    box.hidden = !mode || mode === "opening"; box.dataset.mode = mode;
    box.replaceChildren();
    if (mode === "recording") {
      const dots = words("beats", ""), level = words("level", "");
      dots.setAttribute("aria-hidden", "true"); level.setAttribute("aria-hidden", "true"); level.append(document.createElement("i"));
      box.append(words("sign", ""), words("what", ""), dots, level, button("Cancel", cancel, "outlined", "Esc"), button("Stop", stop, "main", "Space"));
    } else if (mode === "finishing") box.append(words("what", "Writing down what you sang…"));
    else if (mode === "checking") {
      const list = Editor.drafted(), check = doubtful().length, a = Math.min(...list.map(n => n[0])), b = Math.max(...list.map(n => n[1])), from = barAt(a), to = barAt(b - 1);
      const what = words("what", ""), strong = document.createElement("b");
      strong.textContent = "Your take";
      what.append(strong, list.length ? ` in ${take.spot.name}, ${from === to ? "bar " + from : `bars ${from} to ${to}`}` : " has no notes left",
        words("soft", list.length ? ` · ${check ? many(check, "note") + " to check" : many(list.length, "note")}` : ""), words("soft", list.length && take.octaves ? ` · ${Math.abs(take.octaves) === 1 ? "an octave" : Math.abs(take.octaves) + " octaves"} ${take.octaves > 0 ? "above" : "below"} your voice` : ""));
      const shift = words("pair", "");
      shift.append(button("←", () => nudge(-1), "outlined", "Move all notes an 8th earlier"), button("→", () => nudge(1), "outlined", "Move all notes an 8th later"));
      shift.firstChild.setAttribute("aria-label", "Earlier"); shift.lastChild.setAttribute("aria-label", "Later");
      const add = button("Add to score", keep, "main");
      const idea = button("Keep as idea", keepAsIdea, "outlined", "Put it on the board of ideas with its recording, and leave the score as it was");
      add.disabled = idea.disabled = !list.length;
      box.append(words("sign", ""), what, ...(take.sound ? [button(playing === "voice" ? "Stop" : "Hear me", () => hear("voice"))] : []), button(playing === "notes" ? "Stop" : "Hear the notes", () => hear("notes")), shift,
        button("Again", again), button("Discard", discard), idea, add);
    }
  }

  // Follows the click: the count, the bar, the level and the line of the voice.
  function tick() {
    if (mode !== "recording") return;
    clock = requestAnimationFrame(tick);
    const r = now, t = r.spot.t + (context.currentTime - (context.outputLatency || 0) - r.zero) * r.perSecond, box = el("take");
    const k = r.beats.findLastIndex(b => b.t <= t), b = r.beats[Math.max(0, k)], counting = t < r.spot.t, first = r.beats.slice(0, k + 1).findLastIndex(b => b.strong);
    const ms = measures(Math.max(r.spot.t, t) + 1), m = ms[ms.length - 1], size = Math.round((m.end - m.start) / m.beat);
    const text = counting ? "Get ready" : `Listening · bar ${ms.length}`, on = counting ? Math.max(0, k) : Math.max(0, k - Math.max(0, first));
    const key = [text, on, size].join();
    if (key !== r.shown) {
      r.shown = key;
      box.querySelector(".what").textContent = text; box.classList.toggle("counting", counting);
      box.querySelector(".beats").replaceChildren(...Array.from({ length: size }, (_, i) => { const d = document.createElement("i"); d.textContent = counting ? i + 1 : ""; d.className = i === on && k >= 0 ? "on" : ""; return d; }));
    }
    box.querySelector(".level i").style.width = Math.max(0, Math.min(100, 100 + 20 * Math.log10(r.loud + 1e-6) * 2)) + "%";
    trace(t); makeRoom(t);
  }

  // Keeps empty bars ahead of the take, as a long score takes a moment to draw.
  function makeRoom(t = now.spot.t) {
    const last = view.measures[view.measures.length - 1].end, bar = 3840;
    if (last - t > 4 * bar) return;
    Editor.room = t + 20 * bar; render();
  }

  const SVG = "http://www.w3.org/2000/svg";
  const draw = (parent, tag, attributes) => { const e = document.createElementNS(SVG, tag); for (const k in attributes) e.setAttribute(k, attributes[k]); parent.append(e); return e; };
  function trace(t) {
    let svg = el("trace");
    if (!now || t === undefined) return svg && svg.remove();
    if (!svg) { svg = document.createElementNS(SVG, "svg"); svg.id = "trace"; el("stage").append(svg); }
    svg.replaceChildren();
    const r = now, k = r.spot.voice, here = Editor.pointAt(k, Math.max(r.spot.t, t), 60);
    if (!here) return;
    const { top, bottom } = here.staff, gap = (bottom - top) / 4, line = draw(svg, "line", { class: "now", x1: here.x, x2: here.x, y1: top - gap * 1.5, y2: bottom + gap * 1.5 });
    const at = s => r.spot.t + (s + r.offset - r.late) * r.perSecond, up = 12 * r.octaves;
    for (const n of r.notes) {
      const a = Editor.pointAt(k, n.on, n.pitch), b = Editor.pointAt(k, n.off - 1, n.pitch);
      if (a && b && a.row === b.row) draw(svg, "rect", { class: "found", x: a.x - gap * 0.6, y: a.y - gap * 0.42, width: Math.max(gap * 1.2, b.x - a.x), height: gap * 0.84, rx: gap * 0.4 });
    }
    let d = "", pen = false, row = -1;
    const from = Math.max(0, r.frames.length - 400);
    for (let i = from; i < r.frames.length; i += 2) {
      const pitch = r.frames[i], p = pitch === null ? null : Editor.pointAt(k, Math.max(r.spot.t, at(i * Pitch_FRAME)), pitch + up);
      if (!p) { pen = false; continue; }
      if (p.row !== row) pen = false;
      d += (pen ? "L" : "M") + p.x.toFixed(1) + " " + p.y.toFixed(1); pen = true; row = p.row;
    }
    if (d) draw(svg, "path", { class: "voice", d });
    if (here.x !== r.seen && !document.body.matches(".zooming")) { r.seen = here.x; Editor.reveal(line); }
  }
  const Pitch_FRAME = 256 / 16000; // as in pitch.js, which runs elsewhere

  // ---- Checking ----

  const doubtful = () => !take ? [] : Editor.drafted().filter(n => take.doubts.has(n[0] + "|" + n[2]));

  function marks() {
    if (mode !== "checking") return;
    if (!Editor.drafting) { dropTake(); mode = ""; return show(); } // another project was opened
    const over = el("overlay");
    for (const { raw, x, top, bottom } of Editor.draftSpots()) {
      const doubt = take.doubts.get(raw[0] + "|" + raw[2]);
      if (!doubt) continue;
      const b = button("?", () => ask(b, raw, doubt, bottom - top + 24), "ask", "Check this note");
      b.setAttribute("aria-label", `Check ${nameOf(raw[2])}`);
      for (const type of ["mousedown", "mouseup", "click"]) b.addEventListener(type, e => e.stopPropagation());
      Object.assign(b.style, { left: x - 9 + "px", top: top - 24 + "px" });
      over.append(b);
    }
    show();
  }

  function ask(by, raw, doubt, below) {
    const box = el("doubt"), title = document.createElement("h3"), row = document.createElement("div"), p = document.createElement("p"), key = raw[0] + "|" + raw[2];
    const settle = pitch => { box.hidePopover(); take.doubts.delete(key); Editor.redraft(raw, pitch); marks(); };
    title.textContent = `${nameOf(raw[2])} or ${nameOf(doubt.other)}?`;
    p.textContent = "You sang it between the two.";
    row.append(button(nameOf(raw[2]), () => settle(raw[2]), "main"), button(nameOf(doubt.other), () => settle(doubt.other)), button("No note", () => settle(null)));
    box.replaceChildren(title, p, row);
    box.showPopover();
    const r = by.getBoundingClientRect(), b = box.getBoundingClientRect();
    Object.assign(box.style, { left: Math.max(8, Math.min(innerWidth - b.width - 8, r.left + r.width / 2 - b.width / 2)) + "px", top: Math.min(innerHeight - b.height - 8, r.top + below + 14) + "px" });
  }

  function nudge(dir) {
    const by = dir * 480, moved = [...take.doubts.values()].map(n => [n.on + by + "|" + n.pitch, { ...n, on: n.on + by }]), old = take.doubts;
    take.doubts = new Map(moved);
    if (Editor.shiftDraft(by)) take.offset += by / take.perSecond;
    else { take.doubts = old; Editor.message("The take already starts at the beginning of the score."); }
    marks();
  }

  let quiet = null;
  function hush() { if (quiet) quiet(); quiet = null; playing = null; }
  function hear(what) {
    const was = playing;
    hush();
    if (was === what) return show();
    context = context || new AudioContext();
    const at = context.currentTime + 0.05, list = [];
    let end = 0;
    if (what === "voice") {
      const sound = context.createBuffer(1, take.sound.length, take.rate), source = context.createBufferSource();
      sound.copyToChannel(take.sound, 0); source.buffer = sound; source.connect(context.destination);
      const from = Math.max(0, Math.min(...take.notes.map(n => n.start)) - take.offset - 0.2);
      source.start(at, Math.min(from, sound.duration - 0.05)); list.push(source); end = sound.duration - from;
    } else {
      const notes = Editor.drafted();
      if (!notes.length) return;
      const from = Math.min(...notes.map(n => n[0]));
      for (const [on, off, pitch] of notes) {
        const a = at + (on - from) / take.perSecond, b = at + (off - from) / take.perSecond, tone = context.createOscillator(), gain = context.createGain();
        tone.type = "triangle"; tone.frequency.value = 440 * 2 ** ((pitch - 69) / 12);
        gain.gain.setValueAtTime(0, a); gain.gain.linearRampToValueAtTime(0.3, a + 0.015); gain.gain.setTargetAtTime(0.16, a + 0.03, 0.25);
        gain.gain.setTargetAtTime(0, Math.max(a + 0.05, b - 0.05), 0.02);
        tone.connect(gain).connect(context.destination); tone.start(a); tone.stop(b + 0.1); list.push(tone);
        end = Math.max(end, b - at);
      }
    }
    playing = what;
    const over = setTimeout(() => { hush(); show(); }, end * 1000 + 150);
    quiet = () => { clearTimeout(over); list.forEach(s => { try { s.stop(); } catch (e) {} }); };
    show();
  }

  function dropTake() { hush(); take = null; if (el("doubt").matches(":popover-open")) el("doubt").hidePopover(); }
  function leave(add) { dropTake(); mode = ""; Editor.endDraft(add); show(); }
  const keep = () => leave(true);
  // To the board of ideas instead of the score, with its sound. It only leaves the score once it is safe there.
  async function keepAsIdea() { const kept = take, idea = await Ideas.keepTake(Editor.drafted(), kept); if (idea && take === kept) discard(); }
  const discard = () => leave(false);
  function again() {
    const { spot } = take;
    discard();
    Editor._state.caret = { voice: spot.voice, t: spot.t }; Editor._state.layer = spot.layer;
    start();
  }
  const cancel = () => fail("");

  function toggle() {
    if (mode === "recording") return stop();
    if (mode === "checking") return Editor.message("Add or discard your take first, or choose Again.");
    start();
  }

  // While recording, the keyboard only stops it: a hand may rest there.
  addEventListener("keydown", e => {
    if (mode !== "recording" || e.metaKey || e.ctrlKey) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.key === "Escape") cancel(); else if (/^[ mM]$|^Enter$/.test(e.key)) stop();
  }, true);
  document.addEventListener("drawn", marks);

  // The choices beside the Record button.
  const group = document.createElement("div");
  group.className = "group"; group.setAttribute("role", "group"); group.setAttribute("aria-label", "Microphone");
  group.innerHTML = `<div class="items"><div class="choices"><label title="Click while you record. One bar is always counted in."><input type="checkbox" id="click" checked> Click</label>
    <label title="How fast the click is, compared with the score">Speed <select id="clickspeed"><option value="1">As written</option><option value="0.75">Three quarters</option><option value="0.5">Half</option></select></label></div></div><div class="title">Microphone</div>`;
  const input = el("b-listen").closest(".group");
  input.after(group); group.querySelector(".items").prepend(el("b-listen"));

  return { toggle, start, stop, check, source: null, get mode() { return mode; }, get take() { return take; } };
})();
