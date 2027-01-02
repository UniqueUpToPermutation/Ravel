// The user's musical ideas and the board they lie on. They belong to no piece, and are kept in
// Ravel's own folder (src/ideas.rs), so the board also works while the host is closed.
//
//   idea   { v: 1, id, name, made: ISO date, source: score | voice | piano, from: the piece it came from or "",
//            notes: as in editor.js, from tick 0, meters: as in "meta", length: ticks, in whole bars, bpm, key: sharps or -flats,
//            directions: [{ from, to, text }] for Claude, in ticks of the idea, used: [{ piece, bar }] where it lies over a score, recording: { type, seconds } if there is one,
//            heard: what was recognized, as [start, end, pitch, sure] in seconds of the recording, if it was recorded,
//            free: true if it was played without a beat and has no bars yet; then 960 ticks are a second, and bpm is 60,
//            beats: { ticks, seconds } where the user tapped them, along: the same for a take with a click, which has no beats of its own,
//            view: { piece, track } as in settings.js, how it looks when opened, edited: true once the user wrote in it }
//   board  { v: 1, places: { id: [x, y] } of ideas and folders, texts: [{ id, kind: heading | note, text, x, y, in }],
//            folders: [{ id, name, in }], homes: { idea's id: folder's id } }. "in" is the folder around it, or null.
//
// Fields this version doesn't know are kept. Claude can read and change the board while its switch is on, as the user asked, but not the recordings.
const Ideas = (() => {
  const VERSION = 1, el = id => document.getElementById(id), room = el("ideas"), desk = el("boarddesk"), board = el("board"), sheet = el("idea");
  const make = (tag, cls, ...inside) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...inside); if (tag === "button") e.type = "button"; return e; };
  const button = (text, cls, run) => { const b = make("button", cls, text); b.onclick = e => { e.stopPropagation(); b.blur(); run(b); }; return b; };
  const icon = path => { const s = document.createElement("span"); s.innerHTML = `<svg class="i" viewBox="0 0 20 20" aria-hidden="true">${path}</svg>`; return s.firstChild; };
  const ICONS = { voice: '<rect x="7.500" y="2.500" width="5" height="9" rx="2.500"/><path d="M4.500 9.500a5.500 5.500 0 0 0 11 0M10 15v2.500"/>',
    piano: '<rect x="3" y="4" width="14" height="12" rx="1.500"/><path d="M7.700 10v6M12.300 10v6"/><path class="f" d="M6.500 4h2.400v6.500H6.500zM11.100 4h2.400v6.500h-2.400z"/>',
    score: '<ellipse class="f" cx="6" cy="14.500" rx="2.300" ry="1.800"/><ellipse class="f" cx="14" cy="13" rx="2.300" ry="1.800"/><path d="M8.300 14.500V5.500l8-1.500v9"/>' };
  const makeId = () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, "0")).join("");

  let list = [], places = {}, texts = [], folders = [], homes = {}, inside = null, rest = {}, loaded = false, trouble = "", chosen = null, opened = null, drawn = "";
  const get = id => list.find(i => i.id === id);
  const title = () => Sketch.on ? (get(Sketch.id) || {}).from || "" : meta ? scoreTitle() : "";

  // ---- Keeping them ----

  const ask = (what, more) => Transport.request({ do: "ideas", what, ...more }).then(r => { trouble = r.ok ? "" : r.reason; if (!r.ok) { Editor.message(r.reason + "."); } return r; });
  const save = idea => ask("save", { idea });
  const saveBoard = () => ask("board", { board: { ...rest, v: VERSION, places, texts, folders, homes } });

  async function load() {
    const r = await ask("load");
    if (!r.ok) return;
    list = r.ideas.map(proper).filter(Boolean);
    rest = r.board && typeof r.board === "object" ? r.board : {};
    places = Object.fromEntries(Object.entries(rest.places || {}).filter(([, p]) => Array.isArray(p) && p.every(Number.isFinite)));
    texts = (Array.isArray(rest.texts) ? rest.texts : []).filter(t => t && typeof t.text === "string" && Number.isFinite(t.x) && Number.isFinite(t.y));
    folders = (Array.isArray(rest.folders) ? rest.folders : []).filter(f => f && typeof f.id === "string" && typeof f.name === "string").map(f => ({ ...f, in: f.in ?? null }));
    for (const f of folders) if (f.in !== null && (!folder(f.in) || pathOf(f.in).includes(f))) f.in = null;
    homes = Object.fromEntries(Object.entries(rest.homes || {}).filter(([id, f]) => get(id) && folder(f)));
    texts = texts.map(t => ({ ...t, in: folder(t.in) ? t.in : null }));
    if (!folder(inside)) inside = null;
    loaded = true;
    if (r.damaged) Editor.message(r.damaged === 1 ? "One idea couldn’t be read and isn’t shown. Its file is still in the folder of ideas." : r.damaged + " ideas couldn’t be read and aren’t shown. Their files are still in the folder of ideas.");
    changed();
  }

  // Files can be edited by hand, so nothing in them is taken for granted.
  function proper(i) {
    const notes = i.notes.filter(n => Array.isArray(n) && n.length >= 3 && n.slice(0, 3).every(Number.isFinite) && n[0] >= 0 && n[1] > n[0] && n[2] >= 0 && n[2] < 128)
      .map(n => [n[0], n[1], n[2], typeof n[3] === "string" ? n[3] : "", Array.isArray(n[4]) ? n[4].filter(a => typeof a === "string") : [], -1, typeof n[6] === "number" ? n[6] : null, Array.isArray(n[7]) ? n[7] : null, n[8] ?? null, [1, 2, 3, 4].includes(n[9]) ? n[9] : null]);
    if (!notes.length && i.edited !== true) return null; // the user may have deleted them all
    const meters = Array.isArray(i.meters) && i.meters.length && i.meters.every(m => Array.isArray(m) && m[1] > 0 && m[2] > 0) ? i.meters : [[0, 4, 4]], end = notes.reduce((m, n) => Math.max(m, n[1]), 1);
    const free = i.free === true;
    return { ...i, ...(free ? { free } : {}), name: typeof i.name === "string" && i.name || "Untitled", notes, meters, bpm: free ? 60 : i.bpm > 0 ? i.bpm : 90, key: Number.isInteger(i.key) && Math.abs(i.key) <= 7 ? i.key : Score.detectKey(notes),
      length: free ? end : Math.max(i.length || 0, Score.buildMeasures(meters, end - 1).pop().end), used: Array.isArray(i.used) ? i.used : [], directions: (Array.isArray(i.directions) ? i.directions : []).filter(d => d && typeof d.text === "string" && d.text && d.from >= 0 && d.to > d.from), made: typeof i.made === "string" ? i.made : "", source: ICONS[i.source] ? i.source : "score" };
  }

  // Something about the ideas is different, here and perhaps over the score.
  function changed() {
    drawn = "";
    if (!room.hidden) show();
    document.dispatchEvent(new Event("ideas"));
    if (Sketch.on) fillBar();
  }

  // Takes in a new idea: from the score, or from a take that was recorded, whose sound comes as
  // recording: { data: ArrayBuffer, type, seconds }. Resolves to it, or null if it couldn't be kept.
  async function keep({ recording, ...what }) {
    if (!loaded) await load();
    const idea = proper({ v: VERSION, id: makeId(), made: new Date().toISOString(), from: title(), used: [], ...what });
    if (!idea) return null;
    if (recording) {
      if (await record(idea.id, recording)) idea.recording = { type: recording.type, seconds: recording.seconds };
    }
    if (!(await save(idea)).ok) return null;
    list.push(idea); chosen = idea.id;
    if (!room.hidden && inside) { homes[idea.id] = inside; saveBoard(); } // made here, so it stays here
    changed();
    return idea;
  }

  // In pieces of 3 MB, as half an hour of sound is too much for one message.
  async function record(id, { data, type }) {
    const SIZE = 3 << 20, bytes = new Uint8Array(data);
    for (let at = 0; at === 0 || at < bytes.length; at += SIZE) {
      if (!(await ask("record", { idea: id, type, data: Transport.base64(bytes.subarray(at, at + SIZE)), at, more: at + SIZE < bytes.length })).ok) return false;
    }
    return true;
  }

  // What is selected in the score becomes an idea, from the start of its first bar.
  function keepSelection(bar = null) {
    const { bars, notes } = view ? Editor.selection() : { notes: [] };
    let parts = notes.filter(p => p.notes.length), from, to;
    if (bar && !(parts.length && bar.start < span(parts).to && bar.end > span(parts).from)) {
      parts = view.ids.map(i => ({ track: i, notes: tracks[i].filter(n => n[0] >= bar.start && n[0] < bar.end) })).filter(p => p.notes.length);
      from = bar.start; to = bar.end;
    } else if (parts.length) ({ from, to } = bars ? { from: view.measures[bars.from].start, to: view.measures[bars.to].end } : span(parts));
    if (!parts.length) return Editor.message(bar || bars ? "There are no notes in these bars to keep." : "Select some bars or notes first, then choose Keep as idea.");
    const known = new Map();
    for (const n of parts.flatMap(p => p.notes)) { const id = n[0] + "/" + n[2], o = known.get(id); if (!o || o[1] < n[1]) known.set(id, n); } // what instruments double is there once
    const who = parts.length === 1 ? (meta.tracks[parts[0].track].name || "Track " + (parts[0].track + 1)) + ", " : "";
    return keepBars([...known.values()], from, to, bars => ({ name: who ? who + bars : bars[0].toUpperCase() + bars.slice(1), source: "score", bpm: meta.bpm }));
  }

  // All notes of some tracks between two barlines, as an idea without a word about it. What instruments double is there once.
  function keepPart(list, from, to, name) {
    const known = new Map();
    for (const n of list.flatMap(i => tracks[i]).filter(n => n[0] >= from && n[0] < to)) { const id = n[0] + "/" + n[2], o = known.get(id); if (!o || o[1] < n[1]) known.set(id, n); }
    const who = list.length === 1 ? (meta.tracks[list[0]].name || "Track " + (list[0] + 1)) + ", " : "";
    return known.size ? keepBars([...known.values()], from, to, bars => ({ name: name || (who ? who + bars : bars[0].toUpperCase() + bars.slice(1)), source: "score", bpm: meta.bpm }), false) : null;
  }

  const metersHere = () => meta ? meta.meters : [[0, 4, 4]];
  // Keeps notes of this piece that lie in whole bars, counted from the first of them. "more" gets the bars in words.
  function keepBars(notes, from, to, more, aloud = true) {
    const ms = Score.buildMeasures(metersHere(), to - 1), first = ms.findIndex(m => m.start === from), last = ms.length - 1;
    const made = notes.sort((a, b) => a[0] - b[0] || a[2] - b[2]).map(n => [n[0] - from, Math.min(n[1], to) - from, n[2], "", n[4], -1, n[6], n[7], n[8], null]);
    const meters = [];
    for (let k = first; k <= last; k++) { const m = ms[k], was = meters[meters.length - 1]; if (!was || was[1] !== m.num || was[2] !== m.den) meters.push([k - first, m.num, m.den]); }
    return keep({ notes: made, meters, length: to - from, key: view ? view.key : undefined, ...more(first === last ? `bar ${first + 1}` : `bars ${first + 1}–${last + 1}`) })
      .then(idea => { if (idea && aloud) tell(idea); return idea; });
  }

  function tell(idea) {
    const text = `Kept “${idea.name}” on the board of ideas.` + (idea.free ? " Tap its beats there to get sheet music." : "");
    if (room.hidden || opened) return say(text, "Show it", () => { inside = homeOf(idea.id); el("findidea").value = ""; el("whichideas").value = "all"; open(true); choose(idea.id); });
    say(text, "Open", () => open(true, idea.id));
    board.querySelector(".chosen")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  // A take that was sung or played. "take" is as in listen.js, and "notes" are those of its draft. Its sound is kept with it, as the user chose.
  function keepTake(notes, take) {
    const source = take.source === "piano" ? "piano" : "voice", count = list.filter(i => i.source === source).length + 1, second = t => Math.round(t * 1000) / 1000;
    const about = { name: (source === "piano" ? "Piano idea " : "Sung idea ") + count, source,
      heard: take.notes.map(n => [second(n.start - take.offset), second(n.end - take.offset), second(n.pitch), n.sure]), // from the start of the recording
      ...(take.sound ? { recording: { data: wave(take.sound, take.rate), type: "audio/wav", seconds: take.sound.length / take.rate } } : {}) };
    if (take.free && !take.beats) return keep({ ...about, free: true, notes: loose(about.heard) }).then(idea => { if (idea) tell(idea); return idea; });
    const a = Math.min(...notes.map(n => n[0])), b = Math.max(...notes.map(n => n[0])), ms = Score.buildMeasures(metersHere(), b + 1), from = ms.find(m => a < m.end).start;
    return keepBars(notes, from, ms[ms.length - 1].end, () => ({ ...about, bpm: Math.round(take.perSecond / 16), ...(take.beats ? { beats: { ticks: take.beats.ticks.map(t => t - from), seconds: take.beats.seconds.map(s => second(s - take.offset)) } } : take.sound ? { along: { ticks: [0, 9600], seconds: [0, 9600].map(t => second((t + from - take.spot.t) / take.perSecond + take.late - take.offset)) } } : {}) }));
  }
  // What was heard, without a beat: 960 ticks for each second, from the first note on.
  function loose(heard) {
    const first = heard.reduce((a, n) => Math.min(a, n[0]), Infinity), at = s => Math.round((s - first) * 960);
    return heard.map(([start, end, pitch]) => [at(start), Math.max(at(start) + 1, at(end)), Math.round(pitch), "", [], -1, null, null, null, null]).sort((a, b) => a[0] - b[0] || a[2] - b[2]);
  }

  // ---- Beats for what was played freely ----

  // All that depends on where its beats are, as one value, so that it can go back.
  const TIMED = ["free", "notes", "meters", "length", "bpm", "key", "beats", "edited"];
  const timing = id => { const idea = get(id); return idea ? JSON.stringify(TIMED.map(k => idea[k] ?? null)) : null; };
  function setTiming(id, was) {
    const idea = get(id);
    JSON.parse(was).forEach((v, k) => { if (v === null) delete idea[TIMED[k]]; else idea[TIMED[k]] = v; });
    changed();
    return save(idea);
  }
  const canTime = idea => Array.isArray(idea.heard) && idea.heard.length > 0 && !!(idea.free || idea.beats);
  const heardIn = idea => idea.heard.map(([start, end, pitch, sure]) => ({ start, end, pitch, sure }));
  async function writeDown(idea, found, [num, den]) {
    const next = proper({ ...idea, free: false, length: 0, key: undefined, meters: [[0, num, den]], bpm: Math.max(1, Math.round(found.perSecond / 16)), beats: found.beats,
      notes: found.notes.map(n => [n.on, n.off, n.pitch, "", [], -1, null, null, null, null]) });
    if (!next) return false;
    for (const k of TIMED) idea[k] = next[k];
    delete idea.free; delete idea.edited;
    changed();
    return (await save(idea)).ok;
  }
  // The same from the seconds of the beats, counted from the first note, as Claude gives them.
  async function timeIt(idea, seconds, meter) {
    const notes = heardIn(idea), first = notes.reduce((a, n) => Math.min(a, n.start), Infinity), found = Listen.onBeats({ notes, offset: 0, source: idea.source }, seconds.map(s => s + first), { meters: [[0, ...meter]] });
    return !!found && writeDown(idea, found, meter);
  }
  // The same from the notes alone, or with half (0.5) or twice (2) as many beats as it has. Free playing may be heard at the
  // wrong speed, so the page offers both and tapping beside the result.
  async function findBeats(idea, meter, factor = null) {
    const what = { notes: heardIn(idea), offset: 0, source: idea.source }, where = { meters: [[0, ...meter]] };
    const found = factor ? Listen.otherSpeed(what, idea.beats, factor, where) : Listen.learnBeats(what, where);
    return !!found && writeDown(idea, found, meter);
  }
  // Puts one timing back and returns what does the same with the one it replaced, as a step in editor.js.
  const swap = (id, to) => () => { if (!get(id)) return null; const now = timing(id); setTiming(id, to); return swap(id, now); };
  // An idea has other beats than in "was". Says so, and lets the user go back.
  function retimed(idea, was, text) {
    if (Sketch.id === idea.id) Editor.did(swap(idea.id, was));
    const step = JSON.stringify(Editor.steps()), inThere = Sketch.id === idea.id;
    say(text + (JSON.parse(was)[TIMED.indexOf("edited")] ? " Your own changes to its notes are gone with the old beats." : ""), "Undo", () => {
      if (inThere && Sketch.id === idea.id && JSON.stringify(Editor.steps()) === step) Editor.undo(); else if (get(idea.id)) setTiming(idea.id, was);
    });
  }
  const unready = idea => { const why = Sketch.id === idea.id ? Sketch.busy() : ""; if (why) Editor.message(why); return !!why; };
  async function find(idea, meter, factor = null) {
    if (unready(idea)) return;
    const was = timing(idea.id);
    if (!await findBeats(idea, meter, factor)) return Editor.message(factor ? "The idea is too short to be written any slower." : "Ravel couldn’t find a beat in these notes. Choose Tap the beats, and tap along while you hear it.");
    retimed(idea, was, `“${idea.name}” is written at ${idea.bpm} quarters a minute.` + (factor ? "" : " If the beats are off, choose ½ or ×2, or tap them."));
  }
  async function tap(idea, meter) {
    if (unready(idea)) return;
    if (Listen.mode && !/^(checking|waiting|unheard)$/.test(Listen.mode)) return Editor.message("Stop what you are recording or tapping first.");
    Sound.stop();
    let sound;
    try { sound = idea.recording ? await fetch("/recording/" + idea.id).then(async r => r.ok ? { blob: await r.blob() } : Promise.reject()) : hum(idea); }
    catch (e) { return Editor.message("The recording couldn’t be played. Its file may have been moved or deleted."); }
    const found = await Listen.tapBeats({ notes: heardIn(idea), offset: 0, source: idea.source, ...sound }, { meters: [[0, ...meter]] });
    if (!found || get(idea.id) !== idea) return;
    const was = timing(idea.id);
    if (await writeDown(idea, found, meter)) retimed(idea, was, `“${idea.name}” is sheet music now.`);
  }
  // Something to tap along with when the recording was deleted: its notes, as plain short tones.
  function hum(idea) {
    const rate = 8000, sound = new Float32Array(Math.ceil((idea.heard.reduce((a, n) => Math.max(a, n[1]), 0) + 1) * rate));
    for (const [start, end, pitch] of idea.heard) {
      const a = Math.round(start * rate), w = 2 * Math.PI * 440 * 2 ** ((pitch - 69) / 12) / rate, size = Math.min(sound.length - a, Math.round(Math.min(0.7, end - start + 0.1) * rate));
      for (let k = Math.max(0, -a); k < size; k++) sound[a + k] += 0.15 * Math.sin(w * k) * Math.min(1, k / 40) * Math.exp(-k / rate * 5);
    }
    return { sound, rate };
  }

  function wave(sound, rate) {
    const v = new DataView(new ArrayBuffer(44 + sound.length * 2)), words = (at, s) => [...s].forEach((c, k) => v.setUint8(at + k, c.charCodeAt(0)));
    words(0, "RIFF"); v.setUint32(4, 36 + sound.length * 2, true); words(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); words(36, "data"); v.setUint32(40, sound.length * 2, true);
    sound.forEach((x, k) => v.setInt16(44 + k * 2, Math.max(-1, Math.min(1, x)) * 32767, true));
    return v.buffer;
  }
  function span(parts) {
    const all = parts.flatMap(p => p.notes), a = Math.min(...all.map(n => n[0])), b = Math.max(...all.map(n => n[0]));
    return { from: view.measures.find(m => a < m.end).start, to: view.measures.find(m => b < m.end).end };
  }

  // Deletes one, which can come back until Ravel is opened again. Resolves to whether it did.
  async function erase(idea) {
    const why = Sketch.id === idea.id ? Sketch.busy() : "";
    if (why) { Editor.message(why); return false; }
    if (!(await ask("delete", { idea: idea.id })).ok) return false;
    Sound.stop();
    list = list.filter(i => i !== idea);
    if (opened === idea.id) opened = null;
    changed();
    return true;
  }
  async function bring(idea) {
    if (!(await ask("restore", { idea: idea.id })).ok) return;
    list.push(idea); chosen = idea.id; changed();
    save(idea); // it may have changed since, as a step that is undone later
  }
  async function remove(idea) {
    if (await erase(idea)) say(`Deleted “${idea.name}”.`, "Undo", () => bring(idea));
  }
  function rename(id, name) { const idea = get(id); idea.name = name; changed(); return save(idea); }

  // Says what was done, with one thing to do about it.
  let saying = 0;
  function say(text, name, run) {
    const box = el("said");
    box.replaceChildren(make("span", "", text), button(name, "", () => { box.replaceChildren(); run(); }));
    clearTimeout(saying); saying = setTimeout(() => box.replaceChildren(), 9000);
  }

  // ---- Showing them ----

  // Draws the notes of an idea as wide as they come, or in lines of a width, from a bar on. Returns how many bars are left after them.
  function engrave(into, idea, { bars = Infinity, width = 0, first = 0 } = {}) {
    const ms = Score.buildMeasures(idea.meters, idea.length - 1), from = ms[first].start, last = Math.min(first + bars, ms.length), end = ms[last - 1].end - from, small = !width;
    const meters = idea.meters.filter((m, k, l) => !l[k + 1] || l[k + 1][0] > first).map(m => [Math.max(0, m[0] - first), m[1], m[2]]);
    const notes = idea.notes.filter(n => n[0] < end + from && n[1] > from).map(n => [Math.max(0, n[0] - from), Math.min(n[1] - from, end), n[2], "", small ? n[4].filter(a => a === "slur") : n[4], -1, n[6], n[7], n[8], null]);
    if (!notes.length) notes.push([0, 1, 60, "", [], -1, null, null, null, null]); // too short to be drawn
    const v = Score.toABC([{ name: "", notes, clef: "auto" }], { panorama: !width, meters, bpm: small || first ? 0 : idea.bpm, grid: finest(notes), triplets: true, key: idea.key, dynamics: !small, minEnd: end - 1, title: "" });
    let abc = last < ms.length ? v.abc.replace(/\|\]/g, "|") : v.abc; // it goes on
    if (!small) abc = abc.replace(/^K:/m, `%%barnumbers 0\n%%setbarnb ${first + 1}\nK:`);
    ABCJS.renderAbc(into, abc, { add_classes: true, afterParsing: tune => Score.setStems(tune, v), staffwidth: width || Math.round(Math.max(150, v.width * 0.82 - 110)), paddingtop: 2, paddingbottom: 2, paddingleft: 2, paddingright: 2,
      format: { stretchlast: !width || last < ms.length, measurenb: 0, tempofont: "Palatino 14", annotationfont: "Palatino 14 italic" } });
    spreadMarks(into);
    return ms.length - last;
  }
  // Without beats there are no bars to engrave, so the notes are drawn as they fell in time, some seconds in a line.
  function strip(into, idea, from, seconds, wide, high, marks = false) {
    const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), a = from * 960, b = (from + seconds) * 960;
    const low = idea.notes.reduce((m, n) => Math.min(m, n[2]), 127) - 1, top = Math.max(low + 14, idea.notes.reduce((m, n) => Math.max(m, n[2]), 0) + 1), foot = marks ? 16 : 0, step = high / (top - low);
    const put = (tag, more, text) => { const e = document.createElementNS(NS, tag); for (const k in more) e.setAttribute(k, more[k]); if (text) e.textContent = text; svg.append(e); };
    svg.setAttribute("width", wide); svg.setAttribute("height", high + foot); svg.setAttribute("class", "strip"); svg.setAttribute("viewBox", `0 0 ${wide} ${high + foot}`);
    for (let c = Math.ceil(low / 12) * 12; c < top; c += 12) put("line", { x1: 0, x2: wide, y1: (top - c) * step, y2: (top - c) * step });
    if (marks) for (let s = Math.ceil(from / 5) * 5; s < from + seconds; s += 5) put("text", { x: (s - from) / seconds * wide, y: high + 13 }, `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);
    for (const n of idea.notes) if (n[0] < b && n[1] > a) {
      const x = Math.max(0, (n[0] - a) / (b - a) * wide), end = Math.min(wide, (n[1] - a) / (b - a) * wide);
      put("rect", { x, y: (top - n[2]) * step - step * 0.45, width: Math.max(2.5, end - x - 1), height: Math.max(2, step * 0.9), rx: 1.5 });
    }
    into.append(svg);
  }

  // Cuts the paper to what is drawn on it, and makes that as large as it may be. Returns its width.
  function crop(into, size, widest) {
    const svg = into.querySelector("svg"), b = svg.getBBox(), k = Math.min(size, widest / b.width);
    svg.removeAttribute("style"); into.removeAttribute("style");
    svg.setAttribute("viewBox", [b.x - 1, b.y - 1, b.width + 2, b.height + 2].join(" ")); svg.setAttribute("width", b.width * k); svg.setAttribute("height", b.height * k);
    return b.width * k;
  }
  const finest = notes => notes.some(n => n[1] - n[0] < 200 || n[0] % 240 && n[0] % 320) ? 120 : 240;

  const day = made => {
    const d = new Date(made), ago = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
    return isNaN(d) ? "" : ago === 0 ? "today" : ago === 1 ? "yesterday" : d.toLocaleDateString("en", { month: "short", day: "numeric", ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
  };
  const barsOf = idea => { const n = Score.buildMeasures(idea.meters, idea.length - 1).length; return n === 1 ? "1 bar" : n + " bars"; };
  function lasts(idea) { const s = Math.round(idea.length / 16 / idea.bpm); return s < 90 ? s + " s" : Math.round(s / 60) + " min"; }
  function about(idea) {
    const e = make("div", "meta", icon(ICONS[idea.source]), [idea.free ? "no beats yet" : barsOf(idea), lasts(idea), idea.free ? "" : idea.meters[0].slice(1).join("/"), day(idea.made)].filter(Boolean).join(" · "));
    const used = idea.used[idea.used.length - 1];
    if (used) e.append(make("span", "where", `In ${used.piece}, bar ${used.bar}` + (idea.used.length > 1 ? ` and ${idea.used.length - 1} more` : "")));
    return e;
  }

  // Shows the board, an idea on it, or the score again. False if the page has to stay where it is.
  function open(yes, id = null) {
    const idea = yes && get(id), piece = !!idea && !idea.free;
    if (piece && Sketch.id === id) return true;
    const why = piece || Sketch.on ? Sketch.busy() : "";
    if (why) { Editor.message(why); return false; }
    Sound.stop();
    if (yes && !loaded && !trouble) load();
    if (yes) Laid.cancel();
    if (yes && Listen.mode === "recording") Listen.stop();
    const beside = yes && !piece;
    (beside ? room : el("strip").parentNode).insertBefore(el("take"), beside ? null : el("strip")); // a take can also begin here
    if (yes) el("boardear").value = el("ear").value;
    room.hidden = !beside; opened = piece ? null : id; drawn = "";
    if (id) { inside = homeOf(id); chosen = id; }
    document.body.classList.toggle("board", beside); document.body.classList.toggle("sketch", piece); bar.hidden = !piece;
    for (const [b, on] of [["b-score", !yes], ["b-ideas", yes]]) el(b).setAttribute("aria-pressed", on);
    if (yes && el("menu").matches(":popover-open")) el("menu").hidePopover();
    if (Sketch.on) { Sketch.leave(); document.dispatchEvent(new Event("ideas")); }
    if (piece) { Sketch.enter(idea); fillBar(); if (idea.recording) reel.opened(); }
    else if (yes) show();
    else { dispatchEvent(new Event("resize")); goBack(); } // the score was hidden and couldn't be measured
    return true;
  }

  const hearing = (b, run) => { if (b.dataset.on) return Sound.stop(); const was = b.textContent; run(() => { b.textContent = was; delete b.dataset.on; }); b.textContent = "Stop"; b.dataset.on = "1"; };
  const hear = idea => b => hearing(b, done => Sound.play(idea.notes, idea.bpm, done));

  function show() {
    sheet.hidden = !opened; desk.hidden = !!opened; el("boardtools").hidden = !!opened;
    if (opened) return showIdea(get(opened));
    const words = el("findidea").value.trim().toLowerCase(), here = el("whichideas").value === "here" && title();
    const all = !!(words || here); // whatever is looked for is found in any folder
    if (!folder(inside)) inside = null;
    const shown = list.filter(i => (all || homeOf(i.id) === inside) && (!words || i.name.toLowerCase().includes(words)) && (!here || i.from === here || i.used.some(u => u.piece === here)));
    const bins = folders.filter(f => all ? words && f.name.toLowerCase().includes(words) : f.in === inside);
    const key = JSON.stringify([shown.map(i => i.id), words, here, inside, folders, homes]);
    showPath(all);
    if (key !== drawn) {
      drawn = key;
      flow = all;
      board.replaceChildren(...(all ? [] : texts.filter(t => t.in === inside).map(textCard)), ...bins.map(bin), ...shown.map(card));
      settle();
    }
    el("noideas").hidden = !loaded || !!board.children.length;
    el("noideas").querySelector("h2").textContent = all ? "No idea matches" : inside ? "This folder is empty" : "No ideas yet";
    el("noideas").querySelector("p").textContent = all ? "Change the words you search for, or choose All ideas." : inside ? "Drag an idea onto a folder, or choose Move to on its card. What you record here stays here."
      : "Select some bars in your score and choose Keep as idea in the Home tab. It becomes a card here, to use in any piece. Right-click the board to add a heading, a note or a folder.";
    choose(chosen);
  }

  function card(idea) {
    const e = make("article", "card"), notes = make("div", "notes");
    e.dataset.id = idea.id; e.tabIndex = 0; e.setAttribute("aria-label", idea.name);
    e.append(make("h3", "", idea.name), notes, about(idea),
      make("div", "acts", button("Open", "main", () => open(true, idea.id)), button("Hear it", "outlined", hear(idea)), idea.free ? button("Find the beats", "outlined", () => open(true, idea.id)) : button("Lay over score", "outlined", () => { open(false); Laid.place(idea.id); }), button("Move to…", "outlined", b => moveMenu(b, idea.id))));
    if (flow && homeOf(idea.id)) e.querySelector(".meta").append(make("span", "", "· " + folder(homeOf(idea.id)).name));
    e.ondblclick = ev => { if (!ev.target.closest("button, .reel")) open(true, idea.id); };
    e.onfocus = () => choose(idea.id);
    return e;
  }

  // ---- Folders ----

  const folder = id => folders.find(f => f.id === id);
  const homeOf = id => { const f = folder(id); return f ? f.in : homes[id] ?? null; }; // the folder around an idea or a folder
  const pathOf = id => { const out = []; for (let f = folder(id); f && !out.includes(f); f = folder(f.in)) out.unshift(f); return out; };
  const redraw = () => { drawn = ""; if (!room.hidden) show(); saveBoard(); };
  const go = id => { inside = id; chosen = null; el("findidea").value = ""; el("whichideas").value = "all"; desk.scrollTo(0, 0); open(true); };

  function bin(f) {
    const e = make("article", "card folder"), within = list.filter(i => pathOf(homeOf(i.id)).includes(f)), names = within.slice(0, 3).map(i => i.name).join(", ");
    e.dataset.id = f.id; e.tabIndex = 0; e.setAttribute("aria-label", "Folder " + f.name);
    e.append(make("h3", "", icon('<path d="M2.500 5.500a1.500 1.500 0 0 1 1.500-1.500h3.500l2 2h6.500a1.500 1.500 0 0 1 1.500 1.500v7a1.500 1.500 0 0 1-1.500 1.500h-12a1.500 1.500 0 0 1-1.500-1.500z"/>'), make("span", "", f.name)),
      make("div", "meta", within.length ? `${within.length === 1 ? "1 idea" : within.length + " ideas"} · ` : "Empty", make("span", "names", names)),
      make("div", "acts", button("Open", "main", () => go(f.id)), button("Rename", "outlined", () => christen(f.id)), button("Move to…", "outlined", b => moveMenu(b, f.id)), button("Delete", "outlined", () => unmake(f))));
    e.ondblclick = ev => { if (!ev.target.closest("button, [contenteditable=plaintext-only]")) go(f.id); };
    e.onfocus = () => choose(f.id);
    return e;
  }
  function makeFolder(name, where = inside) { const f = { id: makeId(), name, in: where }; folders.push(f); places[f.id] = vacant(where, 260, 100); return f; }
  // Puts an idea, a folder or a text into a folder, or at the top with null. It gets a new place there.
  function moveTo(id, where) {
    const f = folder(id), t = texts.find(t => t.id === id);
    if ((t ? t.in : homeOf(id)) === where || where && pathOf(where).some(o => o.id === id)) return false;
    if (t) { const [x, y] = vacant(where, 200, 70); Object.assign(t, { in: where, x, y }); return true; }
    const spot = vacant(where, f ? 260 : 450, f ? 100 : 200);
    if (f) f.in = where; else if (where) homes[id] = where; else delete homes[id];
    places[id] = spot;
    return true;
  }
  const placed = where => Object.entries(places).filter(([id]) => (get(id) || folder(id)) && homeOf(id) === where).map(([id, [x, y]]) => folder(id) ? { x, y, w: 260, h: 100 } : { x, y, w: 450, h: 200 })
    .concat(texts.filter(t => t.in === where).map(t => ({ x: t.x, y: t.y, w: 200, h: 70 })));
  const vacant = (where, w, h) => free(placed(where), w, h, Math.max(1000, desk.clientWidth - 30)); // a free place, guessing sizes as it may not be drawn
  // Only the folder goes; what is in it moves to the one around it.
  function dropFolder(f) {
    for (const i of list) if (homeOf(i.id) === f.id) moveTo(i.id, f.in);
    for (const o of folders) if (o.in === f.id) moveTo(o.id, f.in);
    for (const t of texts) if (t.in === f.id) moveTo(t.id, f.in);
    if (inside === f.id) inside = f.in;
    folders = folders.filter(o => o !== f); delete places[f.id];
  }
  // Does something to the folders, with one click to take it back.
  function tidy(what, run) { const was = layout(); if (run() === false) return; redraw(); say(what, "Undo", () => setLayout(was)); }
  const unmake = f => tidy(`Deleted the folder “${f.name}”.` + (list.some(i => homeOf(i.id) === f.id) ? " Its ideas are still here." : ""), () => dropFolder(f));
  const nameOf = id => (folder(id) || get(id) || { name: "the " + (texts.find(t => t.id === id) || {}).kind }).name;
  const shift = (id, where) => tidy(`Moved ${get(id) || folder(id) ? `“${nameOf(id)}”` : nameOf(id)} to ${where ? `“${nameOf(where)}”` : "the top of the board"}.`, () => moveTo(id, where));

  // Writes a folder's name where it stands.
  function christen(id) {
    const e = board.querySelector(`.folder[data-id="${id}"] h3 span`), f = folder(id);
    if (!e || e.isContentEditable) return;
    e.contentEditable = "plaintext-only"; e.focus(); getSelection().selectAllChildren(e);
    e.closest(".card").scrollIntoView({ block: "nearest", inline: "nearest" });
    e.onkeydown = k => { k.stopPropagation(); if (k.key === "Escape") e.textContent = f.name; if (/^(Escape|Enter)$/.test(k.key)) { k.preventDefault(); e.blur(); } };
    e.onblur = () => { e.onblur = e.onkeydown = null; f.name = e.textContent.trim().slice(0, 80) || f.name; redraw(); };
  }
  function addFolder([x, y]) { if (flow) go(inside); const f = makeFolder("New folder"); places[f.id] = [x, y]; chosen = f.id; redraw(); christen(f.id); }

  function moveMenu(from, id) {
    const pop = el("foldermenu"), here = homeOf(id), rows = make("div", "rows"), to = (name, where, deep) => {
      const b = button(name, "option", () => { pop.hidePopover(); shift(id, where); });
      b.disabled = where === here; b.style.paddingLeft = 10 + deep * 16 + "px"; rows.append(b);
    };
    to("Top of the board", null, 0);
    const under = (where, deep) => { for (const f of folders.filter(f => f.in === where && f.id !== id).sort((a, b) => a.name.localeCompare(b.name))) { to(f.name, f.id, deep); under(f.id, deep + 1); } };
    under(null, 1);
    pop.replaceChildren(make("h3", "", "Move to"), rows, button("New folder…", "option", () => { pop.hidePopover(); if (flow) go(here); const f = makeFolder("New folder", here); moveTo(id, f.id); chosen = f.id; redraw(); christen(f.id); }));
    pop.showPopover();
    const r = from.getBoundingClientRect();
    Object.assign(pop.style, { left: Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, r.left)) + "px", top: (r.bottom + pop.offsetHeight + 12 > innerHeight ? Math.max(8, r.top - pop.offsetHeight - 6) : r.bottom + 6) + "px" });
  }

  // Where the user is, as a way back. What is dropped on a name goes there.
  function showPath(all) {
    const box = el("boardpath"), way = pathOf(inside);
    box.hidden = all || !inside;
    box.replaceChildren(...[null, ...way].flatMap((f, k) => {
      const here = f && f.id === inside, b = here ? make("b", "", f.name) : button(f ? f.name : "All ideas", "", () => go(f ? f.id : null));
      if (!here) b.dataset.into = f ? f.id : "";
      return k ? [make("span", "soft", "›"), b] : [b];
    }));
  }

  const meterOf = idea => idea.meters[0].slice(1);

  function textCard(t) {
    const e = make("div", "jotting " + (t.kind === "heading" ? "heading" : "note"), t.text);
    e.dataset.text = t.id; e.tabIndex = 0;
    e.ondblclick = () => write(e, t);
    return e;
  }

  // Cards are as wide as their notes. Those without a place yet get the first that is free.
  // What was looked for lies in rows, without changing where it belongs.
  let flow = false;
  function settle() {
    const taken = [], at = id => flow ? null : places[id];
    for (const e of board.querySelectorAll(".card:not(.folder)")) {
      const idea = get(e.dataset.id), notes = e.querySelector(".notes"), BEGIN = 12, more = idea.free ? idea.length > BEGIN * 960 : engrave(notes, idea, { bars: 4 });
      if (idea.free) strip(notes, idea, 0, BEGIN, 380, 74);
      const wide = idea.free ? 380 : crop(notes, 0.78, 420);
      if (more) e.querySelector(".notes").append(make("span", "more", "…"));
      e.style.width = Math.max(300, Math.ceil(wide) + (more ? 52 : 32)) + "px";
    }
    for (const e of board.querySelectorAll(".jotting")) { const t = texts.find(t => t.id === e.dataset.text); put(e, t.x, t.y); }
    const sizes = new Map([...board.children].map(e => [e, { w: e.offsetWidth, h: e.offsetHeight }]));
    for (const e of board.children) { const spot = e.dataset.id ? at(e.dataset.id) : [parseFloat(e.style.left), parseFloat(e.style.top)]; if (spot) { put(e, ...spot); taken.push({ x: spot[0], y: spot[1], ...sizes.get(e) }); } }
    let fresh = false;
    const wide = Math.max(700, desk.clientWidth - 30);
    for (const e of board.querySelectorAll(".card")) if (!at(e.dataset.id)) {
      const { w, h } = sizes.get(e), spot = free(taken, w, h + 44, wide); // its buttons show once it is chosen
      put(e, ...spot); taken.push({ x: spot[0], y: spot[1], w, h: h + 44 });
      if (!flow) { places[e.dataset.id] = spot; fresh = true; }
    }
    if (fresh) saveBoard();
    stretch();
  }
  function free(taken, w, h, wide) {
    for (let y = 28; ; y += 22) for (let x = 30; x === 30 || x + w < wide; x += 22)
      if (!taken.some(t => x < t.x + t.w + 20 && x + w + 20 > t.x && y < t.y + t.h + 20 && y + h + 20 > t.y)) return [x, y];
  }
  function put(e, x, y) { e.style.left = x + "px"; e.style.top = y + "px"; }
  function stretch() {
    let w = 0, h = 0;
    for (const e of board.children) { w = Math.max(w, e.offsetLeft + e.offsetWidth); h = Math.max(h, e.offsetTop + e.offsetHeight); }
    board.style.minWidth = `max(100%, ${w + 60}px)`; board.style.minHeight = `max(100%, ${h + 90}px)`;
  }

  function choose(id) {
    chosen = id;
    for (const e of board.children) e.classList.toggle("chosen", !!id && (e.dataset.id || e.dataset.text) === id);
    const idea = !opened && get(id), on = idea && idea.recording && board.querySelector(`.card[data-id="${id}"]`);
    if (on && !on.querySelector(".reel")) { on.insertBefore(reelOf(idea), on.querySelector(".acts")); reel.draw(); }
  }

  // Dragging moves a card; the empty board scrolls with the right button, like the score.
  let drag = null;
  desk.addEventListener("mousedown", e => {
    const on = e.target.closest(".card, .jotting");
    if (e.button === 2) { drag = { pan: true, x: e.clientX, y: e.clientY, empty: !on, moved: false }; return; }
    if (e.button || e.target.closest("button, .reel, [contenteditable=plaintext-only]")) return;
    if (!on) return choose(null);
    choose(on.dataset.id || on.dataset.text);
    if (flow) return;
    drag = { on, x: e.clientX, y: e.clientY, left: on.offsetLeft, top: on.offsetTop, moved: false };
  });
  addEventListener("mousemove", e => {
    if (!drag) return;
    if (!(e.buttons & (drag.pan ? 2 : 1))) return drop();
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (drag.pan) {
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      drag.moved = true; desk.scrollLeft -= dx; desk.scrollTop -= dy; drag.x = e.clientX; drag.y = e.clientY;
      return;
    }
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    if (!drag.moved) { drag.moved = true; drag.on.classList.add("held"); board.append(drag.on); }
    put(drag.on, Math.max(8, drag.left + dx), Math.max(8, drag.top + dy));
    aimAt(document.elementsFromPoint(e.clientX, e.clientY).map(o => !drag.on.contains(o) && o.closest(".folder, [data-into]")).find(Boolean) || null);
  });
  // The folder that what is dragged would fall into.
  let target = null;
  function aimAt(e) { if (e === target) return; target?.classList.remove("aimed"); target = e; target?.classList.add("aimed"); }
  const drop = e => {
    const was = drag, into = target; drag = null; aimAt(null);
    if (was && was.pan && was.empty && !was.moved && e && e.type === "mouseup") return boardMenu(e.clientX, e.clientY);
    if (!was || was.pan || !was.moved) return;
    was.on.classList.remove("held");
    if (into && e && e.type === "mouseup") { chosen = null; return shift(was.on.dataset.id || was.on.dataset.text, into.dataset.into || into.dataset.id || null); }
    const x = Math.round(parseFloat(was.on.style.left)), y = Math.round(parseFloat(was.on.style.top));
    if (was.on.dataset.id) places[was.on.dataset.id] = [x, y]; else Object.assign(texts.find(t => t.id === was.on.dataset.text), { x, y });
    stretch(); saveBoard();
  };
  addEventListener("mouseup", drop); addEventListener("blur", drop);

  // ---- Headings and notes ----

  // A right-click on the empty board adds something there.
  const adding = el("boardmenu");
  let spot = null;
  const closeBoardMenu = () => { if (adding.matches(":popover-open")) adding.hidePopover(); };
  function boardMenu(x, y) {
    const r = board.getBoundingClientRect();
    spot = [Math.max(8, Math.round(x - r.left)), Math.max(8, Math.round(y - r.top))];
    adding.showPopover();
    adding.style.left = Math.max(4, Math.min(x, innerWidth - adding.offsetWidth - 4)) + "px"; adding.style.top = Math.max(4, Math.min(y, innerHeight - adding.offsetHeight - 4)) + "px";
    adding.firstChild.focus({ preventScroll: true });
  }
  adding.addEventListener("keydown", e => {
    e.stopPropagation();
    if (/^Arrow(Up|Down)$/.test(e.key)) { e.preventDefault(); const all = [...adding.children]; all[(all.indexOf(document.activeElement) + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length].focus(); }
    if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); closeBoardMenu(); }
  });
  addEventListener("mousedown", e => { if (!adding.contains(e.target)) closeBoardMenu(); }, true);
  addEventListener("blur", closeBoardMenu);
  for (const [id, run] of [["addheading", at => add("heading", at)], ["addnote", at => add("note", at)], ["addfolder", addFolder]]) el(id).onclick = () => { closeBoardMenu(); run(spot); };

  function add(kind, [x, y]) {
    el("findidea").value = ""; el("whichideas").value = "all"; show();
    const t = { id: makeId(), kind, text: "", x, y, in: inside };
    texts.push(t); drawn = ""; show();
    write(board.querySelector(`[data-text="${t.id}"]`), t);
  }
  function write(e, t) {
    if (e.isContentEditable) return;
    e.contentEditable = "plaintext-only"; e.focus();
    getSelection().selectAllChildren(e);
    e.scrollIntoView({ block: "nearest", inline: "nearest" });
    e.onkeydown = k => { k.stopPropagation(); if (k.key === "Escape" || k.key === "Enter" && !k.shiftKey) { k.preventDefault(); e.blur(); } };
    e.onblur = () => {
      e.onblur = e.onkeydown = null; e.contentEditable = "false";
      t.text = e.textContent.trim();
      if (!t.text) { texts = texts.filter(x => x !== t); e.remove(); } else e.textContent = t.text;
      if (!board.children.length) show();
      stretch(); saveBoard();
    };
  }

  // The same without the pointer, for Claude: where everything lies and what the headings and notes say.
  const layout = () => JSON.stringify({ places: Object.fromEntries(Object.entries(places).filter(([id]) => get(id) || folder(id)).sort()), texts, folders, homes: Object.fromEntries(Object.entries(homes).filter(([id]) => get(id)).sort()) });
  function setLayout(to) { const was = JSON.parse(to); places = { ...places, ...was.places }; texts = was.texts; folders = was.folders; homes = { ...homes, ...was.homes }; for (const i of list) if (!was.homes[i.id]) delete homes[i.id]; redraw(); }
  // Changed texts come as [id, text], and moves as [{ idea } (also a folder) or { text }, [x, y]]. A text is added to the folder "in".
  function arrange({ add, change, remove, move }) {
    texts = texts.filter(t => !remove.includes(t.id)).map(t => { const c = change.find(c => c[0] === t.id); return c ? { ...t, text: c[1] } : t; });
    for (const [what, [x, y]] of move) if (what.idea) places[what.idea] = [x, y]; else texts = texts.map(t => t.id === what.text ? { ...t, x, y } : t);
    for (const { kind, text, at, in: where = null } of add) {
      const [x, y] = at || vacant(where, 200, kind === "heading" ? 30 : 70);
      texts.push({ id: makeId(), kind, text, x, y, in: where });
    }
    redraw();
  }

  // ---- The recording of an idea ----

  // Only one is in use at a time: on the card that is chosen, or over the idea that is open.
  let reel = null;
  function reelOf(idea) {
    if (reel && reel.idea === idea && reel.recording === idea.recording) return reel.element;
    if (reel) reel.stop();
    const total = idea.recording.seconds, go = button("", "go", () => toggle()), times = () => idea.beats || idea.along || null, onScore = () => Sketch.id === idea.id && times();
    let at = 0, file = null, loud = null, playing = false, resume = false, wanted = null;
    go.setAttribute("aria-label", "Hear the recording"); go.title = "Hear the recording";
    // It is fetched when it is needed or shown. Null if that isn't possible.
    const fetched = () => file = file || fetch("/recording/" + idea.id).then(r => r.ok ? r.blob() : Promise.reject()).then(Tape.read).then(x => { loud = Tape.peaks(x.sound, x.rate); wanted = x; mine.draw(); return x; })
      .catch(() => { file = null; return null; });
    const lost = () => Editor.message("The recording couldn’t be played. Its file may have been moved or deleted.");
    // An opened idea shows the same place in its notes.
    const place = s => { at = s; mine.point(); if (onScore()) Sketch.follow(Math.max(0, Tape.along(times().seconds, times().ticks, s)), playing); };
    function light() { go.setAttribute("aria-pressed", String(playing)); }
    async function play() {
      Sound.stop(); playing = true; light();
      const x = await fetched();
      if (!playing) return;
      if (!x) { playing = false; light(); return lost(); }
      if (at > total - 0.3) at = 0;
      const ended = () => { playing = false; light(); if (at > total - 0.3) at = 0; place(at); };
      Sound.playFile(x.blob, ended, at).catch(() => { playing = false; light(); lost(); });
      let told = 0;
      const follow = () => {
        if (!playing || reel !== mine) return;
        if (Sound.place !== null) at = Math.min(total, Math.max(at, Sound.place));
        if (performance.now() - told > 200) { told = performance.now(); place(at); } else mine.point();
        requestAnimationFrame(follow);
      };
      follow();
    }
    function stop() { if (!playing) return; if (Sound.place !== null) Sound.stop(); else { playing = false; light(); } }
    const toggle = () => playing ? stop() : play();
    const mine = { idea, recording: idea.recording, stop, ...Tape.strip({
      name: "Place in the recording", lead: go, range: () => ({ from: 0, to: total }), at: () => at, loud: () => loud, notes: () => idea.heard || [], say: Tape.clock, step: () => 0.5, toggle,
      grab() { resume = playing; stop(); fetched(); },
      move(s) { place(s); if (wanted) Tape.snippet(wanted, s); },
      drop(key) { if (resume && !key) play(); }
    }), opened() { if (at) place(at); }, moved(t) { if (!playing && onScore()) { at = Math.max(0, Math.min(total, Tape.along(times().ticks, times().seconds, t))); mine.point(); } } };
    reel = mine; light(); fetched();
    return mine.element;
  }

  // ---- One idea ----

  // What stands over an opened idea: its name, and what can be done with it.
  function header(idea) {
    const name = make("input");
    name.value = idea.name; name.setAttribute("aria-label", "Name of the idea"); name.maxLength = 80;
    name.onkeydown = e => { e.stopPropagation(); if (e.key === "Enter") name.blur(); if (e.key === "Escape") { name.value = idea.name; name.blur(); } };
    name.onblur = () => { const to = name.value.trim(); if (to && to !== idea.name) { idea.name = to; save(idea); drawn = ""; document.dispatchEvent(new Event("ideas")); } name.value = idea.name; };
    const acts = make("div", "acts", ...(idea.free ? [button("Hear it", "outlined", hear(idea))] : [])), again = () => idea.free ? show() : fillBar();
    if (idea.recording) acts.append(button("Delete the recording", "outlined", async () => {
        if (!(await ask("silence", { idea: idea.id })).ok) return;
        Sound.stop(); delete idea.recording; await save(idea); again();
      }));
    acts.append(button("Delete", "outlined", () => remove(idea)));
    if (canTime(idea)) {
      const meter = make("select");
      for (const m of [...new Set(["2/4", "3/4", "4/4", "5/4", "6/8", "9/8", "12/8", meterOf(idea).join("/")])]) meter.add(new Option(m, m));
      meter.value = meterOf(idea).join("/"); meter.title = "The meter to write it in"; meter.ariaLabel = "Meter";
      const chosen = () => meter.value.split("/").map(Number), titled = (b, title) => Object.assign(b, { title });
      acts.append(meter, titled(button(idea.free ? "Find the beats" : "Find again", idea.free ? "main" : "outlined", () => find(idea, chosen())), "Let Ravel find the tempo and the beats in your playing"));
      if (!idea.free) acts.append(titled(button("½", "outlined", () => find(idea, chosen(), 0.5)), "Write it with half as many beats"), titled(button("×2", "outlined", () => find(idea, chosen(), 2)), "Write it with twice as many beats"));
      acts.append(Object.assign(button(idea.free ? "Tap the beats" : "Tap again", "outlined", () => tap(idea, chosen())), { title: "Hear it and tap along, so that Ravel can write down the rhythm" }));
    }
    if (!idea.free) acts.append(button("Lay over score", "main", () => { open(false); Laid.place(idea.id); }));
    return [button("‹ " + (inside ? folder(inside).name : "All ideas"), "", () => open(true)), name, ...(idea.free ? [] : [about(idea)]), acts, ...(idea.recording ? [reelOf(idea)] : [])];
  }
  // One that has beats is shown and edited as a score; see sketch.js. Without them, its notes are drawn as they fell in time.
  const bar = el("ideabar");
  function fillBar() { const idea = get(Sketch.id); if (idea && !bar.contains(document.activeElement?.closest("input"))) bar.replaceChildren(...header(idea)); }
  function showIdea(idea) {
    if (!idea || !idea.free) return open(true, idea && idea.id);
    const pages = make("main", "", about(idea), make("p", "hint", "Ravel has the notes, but not yet the rhythm. Choose the meter, then Find the beats. If Ravel gets them wrong, choose Tap the beats and tap along while you hear it. Then you can edit it like a score."));
    sheet.replaceChildren(make("header", "", ...header(idea)), pages);
    // The beginning, and more on the way down, as an idea can last half an hour.
    const wide = Math.max(300, sheet.clientWidth - 130);
    let next = 0;
    pages.onscroll = () => {
      while (next * 960 < idea.length && pages.scrollHeight - pages.scrollTop - pages.clientHeight < 600) {
        const paper = make("div", "paper");
        pages.append(paper); strip(paper, idea, next, 20, wide, 130, true);
        next += 20;
      }
    };
    pages.onscroll();
  }

  // ---- Wiring ----

  el("b-score").onclick = () => open(false); el("b-ideas").onclick = () => open(true);
  el("findidea").oninput = () => show(); el("whichideas").onchange = () => show();
  const recordNew = () => { if (Listen.mode && Listen.mode !== "unheard") Listen.toggle(); else { Sound.stop(); Listen.start({ board: true }); } };
  el("recordidea").onclick = e => { e.currentTarget.blur(); recordNew(); };
  el("boardear").onchange = () => { el("ear").value = el("boardear").value; el("ear").dispatchEvent(new Event("change")); };
  el("ideasfolder").onclick = () => Transport.ask("ideas-folder");
  addEventListener("keydown", e => {
    if (room.hidden || e.target.matches("input, select, textarea") || e.target.isContentEditable || e.metaKey || e.ctrlKey || e.altKey) return;
    const idea = get(opened || chosen), bag = !opened && folder(chosen), text = !opened && texts.find(t => t.id === chosen);
    if (/^[mM]$/.test(e.key) && !opened) { e.preventDefault(); recordNew(); }
    else if (e.key === "Escape") { e.preventDefault(); if (opened) open(true); else if (chosen) choose(null); else if (inside && !flow) go(homeOf(inside)); else open(false); }
    else if (/^(Backspace|Delete)$/.test(e.key) && (idea || text || bag)) {
      e.preventDefault();
      if (bag) return unmake(bag);
      if (idea) return remove(idea);
      texts = texts.filter(t => t !== text); drawn = ""; show(); saveBoard();
      say("Deleted the " + text.kind + ".", "Undo", () => { texts.push(text); drawn = ""; show(); saveBoard(); });
    }
    else if (e.target.closest("button")) return;
    else if (e.key === "Enter" && idea && !opened) { e.preventDefault(); open(true, idea.id); }
    else if (e.key === "Enter" && bag) { e.preventDefault(); go(bag.id); }
    else if (e.key === "Enter" && text) { e.preventDefault(); write(board.querySelector(`[data-text="${text.id}"]`), text); }
    else if (e.key === " " && idea) { e.preventDefault(); if (Sound.on) Sound.stop(); else (opened ? sheet : board.querySelector(".chosen")).querySelectorAll("button").forEach(b => b.textContent === "Hear it" && b.click()); }
  });

  // What the user wants Claude to do with it. They stay with the idea, also in other pieces.
  function direct(id, directions) { const idea = get(id); idea.directions = directions; return save(idea); }

  // Notes on its card where an idea is in use; "bar" is null once it isn't there any more.
  function note(id, bar) {
    const idea = get(id), piece = title();
    if (!idea || !piece) return;
    idea.used = idea.used.filter(u => u.piece !== piece).concat(bar === null ? [] : [{ piece, bar }]);
    drawn = ""; save(idea);
  }

  // For Claude. "redraw" shows and saves what the others did.
  const shelves = { all: () => folders, at: folder, home: homeOf, path: pathOf, make: makeFolder, move: moveTo, drop: dropFolder, redraw, go };
  return { place: t => reel && reel.moved(t), shelves, save, timing, setTiming, timeIt, findBeats, canTime, erase, bring, rename, keepPart, layout, setLayout, arrange, places: () => places, texts: () => texts, load, keep, keepSelection, keepTake, open, get, note, direct, say, all: () => list, about, hearing, engrave, get shown() { return !room.hidden; }, get loaded() { return loaded; } };
})();
