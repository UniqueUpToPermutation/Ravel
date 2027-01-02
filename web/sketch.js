// An opened idea is a piece of its own with one track, shown and edited with all that the score has.
// This stands in for the host meanwhile: it answers edits as the host would, plays, and keeps the idea
// on the board. What the real host says in the meantime waits until the user is back at the score.
// Ideas without beats have no bars, so they can't be opened like this; see ideas.js.
//
// What the idea remembers about its look is its "view": { piece, track }, in the format of settings.js.
const Sketch = (() => {
  const el = id => document.getElementById(id);
  let id = null, away = null;      // the idea, and the score as it was left
  let least = 0, known = "";       // its length when it was opened, and how this page last saw it
  const late = new Map();          // the last words of the host, by what they are about
  const left = new Map();          // how each idea was left, with its steps to undo, until Ravel is closed

  const idea = () => Ideas.get(id);
  const look = i => JSON.stringify([i.meters, i.bpm, i.name, i.key, i.length]);
  function metaOf(i) {
    const { piece, track } = i.view || {}, first = { v: 1, shortest: i.notes.some(n => n[1] - n[0] < 200) ? 32 : 16 };
    return { t: "meta", protocol: 2, file: "idea " + i.id, title: i.name, meters: i.meters, bpm: i.bpm, current: 0, seek: true, storage: true, arrange: 0,
      tracks: [{ name: { piano: "Piano", voice: "Voice" }[i.source] || "Idea", order: 0, settings: { ...track, id: "1" } }],
      settings: { ...(piece || first), id: i.id, ...(!piece || Number.isInteger(piece.key) ? { key: i.key } : {}) } };
  }
  const still = at => ({ t: "pos", at, playing: false, bpm: idea().bpm, m: null });

  // Why the page can't change pieces now, or "".
  const busy = () => Editor.drafting || /^(checking|waiting|unheard)$/.test(Listen.mode) ? "Add or discard the notes you recorded first."
    : Listen.mode ? "Stop what you are recording or tapping first."
    : Editor._busy() ? "Ravel is still saving your last change. Try again in a moment." : "";

  // Both say whether they did it.
  function enter(i) {
    const why = busy();
    if (why) { Editor.message(why); return false; }
    Editor.message("");
    id = i.id; least = i.length; known = look(i);
    const was = left.get(id), same = was && was.notes === i.notes && was.known === known;
    Transport.stand(edit);
    away = exchange({ meta: metaOf(i), tracks: { 0: i.notes }, pos: still(0), part: "all", editor: same ? was.editor : { server: { 0: i.notes } } });
    return true;
  }
  function leave() {
    const why = busy();
    if (why) { Editor.message(why); return false; }
    stop();
    const i = idea(), back = away;
    Editor.message("");
    Transport.stand(null);
    id = away = null;
    const was = exchange(back);
    if (i) left.set(i.id, { notes: i.notes, known: look(i), editor: was.editor });
    for (const msg of late.values()) receive(msg);
    late.clear();
    return true;
  }

  // The host goes on in the background. True if the message is kept for later.
  function holds(msg) {
    if (!id || !/^(meta|track|pos|link)$/.test(msg.t)) return false;
    const about = msg.t + (msg.i ?? "");
    late.delete(about); late.set(about, msg);
    return true;
  }

  const same = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
  async function edit(ops) {
    const i = idea(), errors = [];
    if (!i) return { ok: false, reason: "This idea was deleted, so the change was not saved.", errors, tracks: [] };
    let notes = i.notes.slice(), written = false, set = false;
    for (const o of ops) {
      if (o.k === "play") play(o.at ?? pos.at);
      else if (o.k === "stop") stop();
      else if (o.k === "seek") { if (playing) play(o.at); else { if (following) Sound.stop(); receive(still(o.at)); Ideas.place(o.at); } }
      else if (o.k === "settings") { i.view = { piece: o.piece, track: o.tracks[0] ? o.tracks[0].settings : i.view && i.view.track }; set = true; }
      else if (/^(set|del|add)$/.test(o.k)) {
        const k = o.from ? notes.findIndex(n => same(n, o.from)) : -1;
        if (o.from && k < 0) { errors.push("the note has changed since"); continue; }
        if (k >= 0) notes.splice(k, 1);
        if (o.to) notes.push(o.to);
        written = true;
      } else errors.push("this isn't possible in an idea");
    }
    if (written) {
      i.notes = notes.sort((a, b) => a[0] - b[0] || a[2] - b[2]); i.edited = true;
      const end = notes.reduce((m, n) => Math.max(m, n[1]), 1);
      i.length = Math.max(least, Score.buildMeasures(i.meters, end - 1).pop().end);
    }
    if (written || set) {
      const key = i.view && i.view.piece && !Number.isInteger(i.view.piece.key) ? Score.detectKey(i.notes) : set ? i.view.piece.key : i.key, turned = key !== i.key;
      i.key = key; known = look(i);
      if (set || turned) queueMicrotask(() => { if (id === i.id) receive(metaOf(i)); });
      save(i);
    }
    return { ok: true, errors, tracks: [{ i: 0, notes: i.notes }] };
  }

  // One at a time, and only the last of several, as a long idea is a lot to write.
  const unsaved = new Set();
  let saving = false;
  async function save(i) {
    unsaved.add(i);
    if (saving) return;
    saving = true;
    while (unsaved.size) { const [next] = unsaved; unsaved.delete(next); if (Ideas.get(next.id) === next) await Ideas.save(next); }
    saving = false;
  }

  // ---- Playing ----

  let playing = null;
  const perMs = () => idea().bpm * 0.016; // ticks
  function tell(mine) {
    const at = mine.at + Math.max(0, performance.now() - mine.began) * perMs(), ms = view ? view.measures : [], m = ms.findIndex(m => at < m.end);
    receive({ t: "pos", at, playing: true, bpm: idea().bpm, m: m < 0 ? null : m });
  }
  function play(at) {
    const { notes, bpm } = idea(), before = playing;
    playing = null;
    if (before) { clearInterval(before.timer); Sound.stop(); }
    if (!notes.some(n => n[1] > at)) at = 0;
    const mine = { at, began: performance.now() + 60 };
    const { begun } = Sound.play(notes.filter(n => n[1] > at).map(n => [Math.max(0, n[0] - at), n[1] - at, ...n.slice(2)]), bpm, () => {
      if (playing !== mine) return;
      clearInterval(mine.timer); playing = null;
      if (!id) return;
      receive(still(Math.round(mine.at + Math.max(0, performance.now() - mine.began) * perMs()))); Ideas.place(pos.at);
    });
    playing = mine; tell(mine);
    begun.then(() => { if (playing === mine) { mine.began = performance.now() + 60; mine.timer = setInterval(() => tell(mine), 200); tell(mine); } });
  }
  function stop() { if (playing || following) Sound.stop(); }
  // Its recording is at this place, which the score shows too. "on" while it plays.
  let following = false;
  function follow(at, on) {
    following = on;
    const m = view ? view.measures.findIndex(m => at < m.end) : -1;
    receive(on ? { t: "pos", at, playing: true, bpm: idea().bpm, m: m < 0 ? null : m } : still(Math.round(at)));
  }

  // ---- The idea changed by other means: its name, its beats, or it was deleted ----

  document.addEventListener("ideas", () => {
    if (!id) return;
    const i = idea();
    if (!i || i.free) return Ideas.open(true, i ? id : null);
    if (i.notes !== tracks[0] && !Editor._busy()) { // its beats are others now
      stop(); least = i.length; Editor.reset();
      receive(metaOf(i)); receive({ t: "track", i: 0, notes: i.notes }); render();
    } else if (known !== look(i)) receive(metaOf(i));
    known = look(i);
  });

  return { follow, enter, leave, holds, busy, get on() { return id !== null; }, get id() { return id; }, get name() { return id ? idea().name : ""; } };
})();
