// Step-entry editing. Notes are arrays: [on, off, pitch, lyric, articulations, group, dynamic, shape, accidental, voice].
// The shape is loudness in dB at the start, middle and end of the note, or null.
// The accidental is how the note was written (-1, 0 or 1), or null to follow the key.
// The voice, counted within its track, is 1 to 4 if it was chosen, or null to leave it to the page.
// Every change is applied here at once, sent to Instrument X, and then replaced
// by what Instrument X actually holds.
const Editor = (() => {
  const el = id => document.getElementById(id);
  // On Windows, Ctrl and Alt do what Cmd and Option do on a Mac.
  const windows = /^Win/.test(navigator.platform), adds = event => event.metaKey || (windows && event.ctrlKey);
  const keyName = text => windows ? text.replace("Cmd", "Ctrl").replace("Option", "Alt") : text;
  const LETTERS = "CDEFGAB", NATURAL = [0, 2, 4, 5, 7, 9, 11];
  const BOTTOM = { treble: 30, bass: 18, alto: 24, tenor: 22 }; // bottom line, diatonic steps from C0
  // Steps are always of the pitch that sounds. Some instruments are written octaves above it (v.octave).
  const lowest = v => BOTTOM[v.clef] - 7 * v.octave;
  const LENGTHS = [["Whole", 3840, "7"], ["Half", 1920, "6"], ["Quarter", 960, "5"], ["8th", 480, "4"], ["16th", 240, "3"], ["32nd", 120, "2"]];
  const COMMON = ["staccato", "tenuto", "accent", "slur", "trill-major", "tremolo"];
  const EFFECTS = ["portamento", "harmonic", "breath", "scoop", "doit", "fall", "stopped", "open", "trill-minor"];
  const PLAYING = ["pizzicato", "arco", "col-legno", "sul-ponticello", "sul-tasto", "ordinario"];
  const MUTES = ["con-sordino", "senza-sordino", "cup-mute", "stem-mute", "straight-mute"];
  // Button names, where they aren't just the name with a capital.
  const LABELS = { "trill-major": "Trill Major", "trill-minor": "Trill Minor", harmonic: "Harmonics", pizzicato: "Pizz.",
    "col-legno": "C. Legno", "sul-ponticello": "Bridge", "sul-tasto": "Fingerb.", ordinario: "Center",
    "con-sordino": "Con Sordino", "senza-sordino": "Senza Sordino", "cup-mute": "Cup", "stem-mute": "Stem", "straight-mute": "Straight" };
  const ALL = [...COMMON, ...EFFECTS, ...PLAYING, ...MUTES];

  const S = { on: false, input: false,
    roll: false,  // during input, the bar under the pointer is a piano roll
    base: 960, dot: false, trip: false, acc: null,
    caret: null, layer: 0, sel: [], track: null,
    others: [],   // notes selected on further tracks: { track, sel }
    bar: null,    // selected bars: { voice, last, from, to, anchor }, first and last staff and measure
    mark: null }; // id of a selected marking, such as a slur or "pizz."
  let server = {}, queue = [], busy = false, undo = [], redo = [], frozen = { clef: {}, key: null, spread: {}, groups: null }, attached = true;
  let timeline = [], layout = [], marks = [], beams = [], pressed = null, link = null, drag = null, stale = true, wide = 1;

  const same = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
  const length = () => S.base * (S.dot ? 1.5 : 1) * (S.trip ? 2 / 3 : 1);
  const message = t => el("message").textContent = t || "";
  const plain = () => { S.bar = S.mark = null; S.others = []; }; // leaves only S.sel
  const parts = () => [{ track: S.track, sel: S.sel }, ...S.others].filter(p => p.sel.length);
  const voice = () => S.caret && view && view.voices[S.caret.voice];
  // Tracks of the same instrument share a staff. Its voices are numbered from 0:
  // the main voice of each track, then the second voice of each, and so on. Winds
  // have up to four to a track, others two.
  const trackOf = (v, layer) => v.tracks[layer % v.tracks.length];
  const voicesOn = v => v.most * v.tracks.length;
  const inTrack = (v, layer) => Math.floor(layer / v.tracks.length) + 1; // as kept with the note
  // With more than two voices, each staff has its own two.
  const holds = (v, layer) => v.spread ? v.data.slots.includes(layer) : layer < voicesOn(v);
  // Pointing at a staff chooses one of its voices; choosing a voice goes to its staff.
  const fitLayer = v => { if (!holds(v, S.layer)) S.layer = v.data.slots[0]; };
  function fitCaret() {
    const v = voice();
    if (!v || holds(v, S.layer)) return;
    const k = view.voices.findIndex(x => x.part === v.part && holds(x, S.layer));
    if (k >= 0) S.caret.voice = k; else if (S.layer >= voicesOn(v)) S.layer = 0;
  }
  // Selects notes given as { track, raw }.
  function choose(list, keep = []) {
    const all = keep.map(p => ({ track: p.track, sel: p.sel.slice() }));
    for (const { track, raw } of list) {
      let p = all.find(p => p.track === track);
      if (!p) all.push(p = { track, sel: [] });
      if (!p.sel.some(n => same(n, raw))) p.sel.push(raw);
    }
    all.forEach(p => p.sel.sort((a, b) => a[0] - b[0]));
    if (!all.length) { S.sel = []; S.others = []; return; }
    S.track = all[0].track; S.sel = all[0].sel; S.others = all.slice(1);
  }

  // ---- Talking to Instrument X ----

  function received(msg) {
    server[msg.i] = msg.notes;
    if (busy || queue.length || draft && draft.i === msg.i) return false; // keep showing local edits until confirmed
    tracks[msg.i] = msg.notes;
    return true;
  }

  // Shows what the host holds, except where a draft is being checked.
  const confirmed = () => Object.keys(server).forEach(i => { if (!draft || +i !== draft.i) tracks[i] = server[i]; });

  const linked = msg => { link = msg; Settings.retry(); };
  const outdated = () => !!meta && meta.protocol !== 2;
  const blocked = () => outdated() || !!link && !link.allow;
  const RESCAN = "The Ravel panel in Instrument X is out of date. Choose Rescan in the script menu there, then try again.";

  // Goes out together with any edit made in the same breath, as one step.
  function save(ops) { queue.push(...ops); Promise.resolve().then(flush); }

  const refusal = (result, stopped) => result.reason ? result.reason : result.lost ? "Ravel lost its connection, so the change was not saved."
    : outdated() ? RESCAN : stopped ? "Editing is switched off. Tick “Allow editing from page” in the Ravel panel in Instrument X."
    : !link ? RESCAN
    : link.clipboard === "empty" ? windows ? "Instrument X couldn't read the clipboard, which edits travel through. Close other programs that use the clipboard, then try again." : "macOS isn't letting Instrument X read the clipboard, which edits travel through. Allow it in System Settings > Privacy & Security > Paste from Other Apps."
    : "Instrument X didn't answer, so the change was not saved. (" + link.clipboard + ")";

  async function flush() {
    if (busy || !queue.length) return;
    busy = true;
    const ops = queue.splice(0, MOST); // a long take goes in several parts
    let result;
    const stopped = blocked();
    if (stopped) result = { ok: false, errors: [], tracks: [] };
    else try {
      result = await Transport.edit(ops);
    } catch (e) { result = { ok: false, lost: true, errors: [], tracks: [] }; }
    busy = false;
    result.tracks.forEach(t => server[t.i] = t.notes);
    const outcome = { ok: result.ok, errors: result.errors, reason: result.ok ? "" : refusal(result, stopped) };
    if (!result.ok) {
      queue = []; undo = []; redo = []; settled();
      message(refusal(result, stopped));
    } else {
      const now = new Map(result.tracks.map(t => [t.i, t.notes]));
      const kept = ops.some(o => o.k === "del" && (now.get(o.i) || []).some(n => same(n, o.from)) && !ops.some(p => p.to && p.i === o.i && same(p.to, o.from)));
      message(result.errors.length ? "Instrument X refused a change: " + result.errors[0]
        : kept ? "Instrument X kept a note that was deleted here. Delete it in Instrument X instead." : "");
    }
    if (queue.length) { flush(); return outcome; }
    confirmed();
    render();
    return outcome;
  }

  // ---- Adding and removing tracks ----

  // The host numbers tracks by their place, so the numbers shift when one comes or
  // goes. Until the host has answered, news of its tracks is held back, so that
  // notes never show under another track's name.
  let arranging = false, held = null;
  const holdsBack = msg => { if (arranging) held = msg; return arranging; };
  const makeKey = () => "gone" + crypto.getRandomValues(new Uint32Array(2)).join("-");

  // "rename" is { i, was, to } for a track that gets another name in the same step.
  const addTrack = (name, like, rename) => arrange({ k: "track-new", name, ...(rename ? { rename } : {}), ...(like === null ? {} : { like, likeName: meta.tracks[like].name }) });
  const renameTrack = (i, to) => arrange({ k: "track-name", i, was: meta.tracks[i].name, to });
  const removeTrack = i => arrange({ k: "track-del", i, key: makeKey(), name: meta.tracks[i].name, notes: tracks[i].length });

  // Resolves to what went wrong, or "". Each one is a step to undo; "to" is the
  // list it goes on, if it is itself undoing or redoing.
  async function arrange(op, to = null) {
    if (draft) return DECIDE;
    if (arranging) return "Ravel is still busy with the last change.";
    arranging = true; held = null;
    while (busy || queue.length) await new Promise(done => setTimeout(done, 30));
    busy = true;
    const stopped = blocked();
    let result = { ok: false, errors: [] };
    if (!stopped) try { result = await Transport.edit([op]); } catch (e) { result = { ok: false, lost: true, errors: [] }; }
    busy = arranging = false;
    const now = held; held = null;
    if (!result.ok || result.errors.length || !now) {
      if (!result.ok || to) { undo = []; redo = []; settled(); }
      if (now) receive(now);
      if (queue.length) flush();
      confirmed();
      render();
      return result.ok && result.errors.length ? "Instrument X refused the change: " + result.errors[0].replace(/^track-\w+: /, "") + "." : refusal(result, stopped);
    }
    // Steps to undo on a track that went are kept under its key until it is back.
    const at = result.at, went = op.k === "track-del";
    const place = i => op.k === "track-name" ? i : went ? i === at ? op.key : i > at ? i - 1 : i : i === op.key ? at : i >= at ? i + 1 : i;
    const shifted = o => o.rename ? { ...o, rename: { ...o.rename, i: place(o.rename.i) } } : o;
    for (const list of [undo, redo]) list.forEach((ops, k) => { list[k] = ops.map(o => o.i === undefined ? o : shifted({ ...o, i: place(o.i) })); list[k].change = ops.change; });
    changes.forEach(c => c.where.forEach(w => w.track = place(w.track)));
    if (!to) { redo = []; to = undo; }
    to.push([shifted({ ...op, i: at })]);
    if (op.rename || op.k === "track-name") Instruments.renamed(op.rename || op);
    for (const i in server) if (i >= now.tracks.length) delete server[i];
    tracks = { ...server };
    reset();
    rearranged(now, place);
    if (queue.length) flush();
    return "";
  }

  function send(ops) {
    if (draft && ops.some(o => o.from || o.to)) return keepInDraft(ops);
    queue.push(...ops); flush();
  }

  // Works out the smallest set of changes between two versions of a track, so
  // edited notes keep details the page doesn't show (dynamics, pitch curves).
  function diff(i, before, after) {
    const id = n => JSON.stringify([n.slice(0, 5), n[6], n[7], n[8], n[9]]), count = {};
    before.forEach(n => count[id(n)] = (count[id(n)] || 0) + 1);
    const added = after.filter(n => !(count[id(n)] > 0 && count[id(n)]--));
    const removed = before.filter(n => count[id(n)] > 0 && count[id(n)]--);
    const ops = [];
    for (const match of [(a, b) => a[0] === b[0] && a[2] === b[2], (a, b) => a[0] === b[0]])
      for (let k = added.length - 1; k >= 0; k--) {
        const j = removed.findIndex(n => match(n, added[k]));
        if (j >= 0) ops.push({ k: "set", i, from: removed.splice(j, 1)[0], to: added.splice(k, 1)[0] });
      }
    removed.forEach(n => ops.push({ k: "del", i, from: n }));
    added.forEach(n => ops.push({ k: "add", i, to: n }));
    // Shorten and delete before adding, so notes never collide on the way.
    const rank = { del: 0, set: 1, add: 2 };
    return ops.sort((a, b) => rank[a.k] - rank[b.k]);
  }

  const invert = ops => ops.map(o => o.k === "set" ? { ...o, from: o.to, to: o.from }
    : o.k === "del" ? { k: "add", i: o.i, to: o.from } : { k: "del", i: o.i, from: o.to })
    .sort((a, b) => ["del", "set", "add"].indexOf(a.k) - ["del", "set", "add"].indexOf(b.k));

  function alter(ops) {
    for (const o of ops) {
      const notes = tracks[o.i].slice();
      if (o.from) {
        const j = notes.findIndex(n => same(n, o.from));
        if (j < 0) continue;
        o.to ? notes[j] = o.to : notes.splice(j, 1);
      } else notes.push(o.to);
      tracks[o.i] = notes.sort((a, b) => a[0] - b[0] || a[2] - b[2]);
    }
  }

  function apply(ops) {
    alter(ops);
    send(ops);
    render();
  }

  function commit(i, after) {
    const ops = diff(i, tracks[i], after);
    if (batch) { alter(ops); batch.push(...ops); return; }
    if (!ops.length) return render();
    undo.push(ops); redo = [];
    apply(ops);
  }

  // Runs an edit on each track that has selected notes, as one step to undo.
  let batch = null;
  function each(edit) {
    const all = parts();
    if (!all.length) return;
    batch = [];
    for (const p of all) { S.track = p.track; S.sel = p.sel; edit(); p.sel = S.sel; }
    const ops = batch; batch = null;
    S.track = all[0].track; S.sel = all[0].sel; S.others = all.slice(1);
    if (!ops.length) return render();
    undo.push(ops); redo = [];
    send(ops);
    render();
  }

  // Besides notes, a step may be a track that came, went or got a name, or { k: "do", i, run }, which
  // is something the page itself does. run(i) puts back what was there and returns what does it again,
  // or nothing if it was left alone. "i" is a track, if it is about one, and shifts like the others.
  function turned({ k, i, key, name, was, to, rename: r }) {
    const back = r ? { rename: { i: r.i, was: r.to, to: r.was } } : {};
    return k === "track-name" ? { k, i, was: to, to: was } : k === "track-del" ? { k: "track-back", key, name, ...back }
      : { k: "track-del", i, key: makeKey(), name, notes: tracks[i].length, ...back };
  }
  const redone = ops => ops.map(o => typeof o.i === "string" ? null : { ...o, run: o.run(o.i) }).filter(o => o && o.run).reverse();

  function history(from, to) {
    if (arranging) return "";
    const ops = from.pop();
    if (!ops) return "";
    const change = ops.change;
    if (ops[0].k.startsWith("track-")) return arrange(turned(ops[0]), to).then(problem => {
      if (!problem) { to[to.length - 1].change = change; recount(change); }
      message(problem); return problem;
    });
    if (ops[0].k === "do") {
      const back = redone(ops);
      if (back.length) { back.change = change; to.push(back); }
      recount(change); draw();
      return "";
    }
    const back = invert(ops);
    back.change = change;
    to.push(back);
    recount(change);
    plain();
    const ids = [...new Set(back.map(o => o.i))].map(i => ({ track: i, sel: back.filter(o => o.i === i && o.to).map(o => o.to) }));
    S.track = ids[0].track; S.sel = ids[0].sel; S.others = ids.slice(1);
    apply(back);
  }

  // ---- A take to check ----

  // Notes that were sung or played stand in the score as a draft: "tracks" shows them, but
  // the host hears of them only when they are added. Until then the draft has its own steps to undo.
  let draft = null; // { i, v, layer, from, base, own, rest, before: { undo, redo } }; base is the track without it
  const DECIDE = "Add or discard the notes you recorded first.";
  const drafted = () => draft ? tracks[draft.i].filter(n => !draft.rest.includes(n)) : [];

  function keepInDraft(ops) {
    if (ops.every(o => o.i === draft.i && !(o.from && draft.rest.some(n => same(n, o.from))))) return message("");
    alter(invert(ops));
    for (const list of [undo, redo]) { const k = list.indexOf(ops); if (k >= 0) list.splice(k, 1); }
    S.sel = []; plain();
    message(DECIDE);
  }

  // Where a take would go: the caret, or the start of what is selected.
  // A piano fills the whole track, also on two staves, unless another voice than the first is chosen.
  // "at", if given, is { voice, t }, and otherwise it is the caret.
  function spotForTake(source, at = null) {
    if (!S.on) toggle();
    if (!S.on || !view) return null;
    if (at) { S.caret = { ...at }; S.layer = 0; S.sel = []; plain(); }
    fitCaret();
    const v = voice() || view.voices[0], t = S.caret ? Math.round(S.caret.t) : 0, i = trackOf(v, S.layer), own = v.notes.filter(n => n.layer === S.layer);
    const pitches = own.map(n => n.p).sort((a, b) => a - b);
    return { voice: view.voices.indexOf(v), v, i, layer: S.layer, whole: source === "piano" && inTrack(v, S.layer) === 1, t, name: meta.tracks[i].name || "Track " + (i + 1),
      middle: pitches.length ? pitches[pitches.length >> 1] : pitchAt(lowest(v) + 4, 0) };
  }

  // How many hands a take for this place is written for: two if it needs two staves.
  const handsFor = ({ v, i, whole }, pitches) => !whole ? 1 : v.staves > 1 && !v.spread ? 2 : Math.min(2, Score.splitStaves(meta.tracks[i].name || "", pitches.map(p => [0, 0, p]), v.clef === "grand" ? "grand" : "auto").length);
  // The staff of a part that a pitch is drawn on.
  const staffAt = (k, pitch) => Math.max(0, view.voices.indexOf(staffFor(view.voices[k], pitch)));

  // Shows notes, as { on, off, pitch }, as a draft in a place from spotForTake.
  function layDraft(spot, list) {
    const { v, i, layer, t, whole } = spot;
    if (!draft) {
      draft = { i, v, layer, whole, clef: frozen.clef[i], from: t, base: tracks[i], own: whole ? tracks[i] : v.notes.filter(q => q.layer === layer).map(q => q.raw), before: { undo, redo } };
      undo = []; redo = [];
    }
    const a = Math.min(draft.from, ...list.map(n => n.on)), b = Math.max(...list.map(n => n.off)), own = n => draft.own.some(o => same(o, n));
    draft.rest = draft.base.filter(n => !(own(n) && n[0] >= a && n[0] < b)).map(n => own(n) && n[0] < a && n[1] > a ? [n[0], a, ...n.slice(2)] : n);
    const before = draft.own.filter(n => n[0] < a).pop(); // as loud as the note before
    const made = list.map(n => n.raw ? [n.on, n.off, ...n.raw.slice(2)] : [n.on, n.off, n.pitch, "", [], -1, before ? before[6] : null, null, n.alter ?? null, whole ? null : inTrack(v, layer)])
      .filter(n => !draft.rest.some(o => same(o, n)));
    tracks[i] = [...draft.rest, ...made].sort((a, b) => a[0] - b[0] || a[2] - b[2]);
    if (whole && frozen.clef[i] && Score.splitStaves(meta.tracks[i].name || "", tracks[i]).length > 1) frozen.clef[i] = "grand"; // both hands
    S.input = false; S.sel = []; plain();
    S.caret = { voice: Math.max(0, view.voices.findIndex(x => x.tracks.includes(i) && x.staff === v.staff)), t: a };
    render();
  }

  // Moves the whole draft in time. False if it would begin before the music does.
  function shiftDraft(by) {
    const list = drafted().map(raw => ({ on: raw[0] + by, off: raw[1] + by, raw }));
    if (!list.length || list.some(n => n.on < 0)) return false;
    draft.from += by;
    undo = []; redo = []; // those steps are about the old places
    layDraft(draft, list);
    return true;
  }

  // Puts other notes, { on, off, pitch, alter }, in the place of some notes of the draft, as one step to undo.
  function redraft(raws, list) {
    if (!draft) return;
    const like = raws[0], out = [...tracks[draft.i].filter(n => !raws.some(r => same(r, n))), ...list.map(n => [n.on, n.off, n.pitch, ...like.slice(3, 8), n.alter ?? null, ...like.slice(9)])];
    S.sel = []; plain();
    commit(draft.i, out.sort((a, b) => a[0] - b[0] || a[2] - b[2]));
  }

  // Ends the draft. Its notes go to the host as one step to undo, or nowhere.
  function endDraft(add) {
    if (!draft) return;
    const { i, base, before, clef } = draft, after = tracks[i], end = Math.max(0, ...drafted().map(n => n[1]));
    draft = null; undo = before.undo; redo = before.redo;
    tracks[i] = add ? base : server[i] || base;
    S.sel = []; plain();
    if (!add) { if (clef) frozen.clef[i] = clef; return render(); }
    if (S.caret) S.caret.t = end;
    commit(i, after);
  }

  // Where a time and a pitch, which may lie between two notes, fall on a staff.
  function pointAt(k, t, pitch) {
    refresh();
    const at = place(t), row = line(k), e = row.find(e => e.a <= t && t < e.b);
    if (!at || !e) return null;
    const low = Math.floor(pitch), a = stepOf(low, null), b = stepOf(low + 1, null);
    return { x: at.x, y: yOf(e, a + (b - a) * (pitch - low)), staff: e.staff, row: e.system };
  }

  // The drawn notes of the draft, for the marks beside them.
  const draftSpots = () => !draft ? [] : layout.filter(e => trackOf(view.voices[e.voice], e.layer) === draft.i)
    .flatMap(e => e.notes.filter(n => n.on === e.a && !draft.rest.some(o => same(o, n.raw))).map(n => ({ raw: n.raw, x: (e.left + e.right) / 2, top: Math.min(e.high, e.staff.top), bottom: Math.max(e.low, e.staff.bottom) })));

  // ---- Changes by Claude ----

  // Each is one step to undo. Its bars stay marked until the user keeps it or takes it back.
  let changes = []; // { title, where: [{ track, bars }] }, oldest first
  const news = () => document.dispatchEvent(new Event("changes"));
  const settled = () => { changes = []; news(); };
  const WAITING = "The user is checking notes they recorded, and has to add or discard them first. Ask them to, then try again.";
  // A change stays in the list as long as one of its steps can be undone.
  function recount(change) {
    if (!change || change.kept) return;
    changes = changes.filter(c => c !== change);
    if (undo.some(o => o.change === change)) changes.push(change);
    news();
  }
  const MOST = 500; // notes at once, as the host has only a few seconds to confirm them

  // Waits for the user's own edits to arrive first.
  async function rest() {
    for (let k = 0; arranging || busy || queue.length || drag; k++) {
      if (k === 200) return "Ravel is busy with another change. Try again in a moment.";
      await new Promise(done => setTimeout(done, 50));
    }
    return !attached ? "Ravel shows a pasted score, which can't be changed." : blocked() ? refusal({}, true) : "";
  }

  // "make" returns the new notes of each track it changes, as [track, notes], from the tracks as they are then.
  async function propose(title, make) {
    const problem = draft ? WAITING : await rest();
    if (problem) return { problem };
    const ops = make().flatMap(([i, after]) => diff(i, tracks[i], after));
    if (!ops.length) return { count: 0, errors: [] };
    if (ops.length > MOST) return { problem: `That changes ${ops.length} notes at once, and Ravel takes up to ${MOST}. Do it in several parts.` };
    const found = new Map(), ends = Math.max(...ops.flatMap(o => [o.from, o.to]).filter(Boolean).map(n => n[1])), ms = Score.buildMeasures(meta.meters, ends);
    for (const o of ops) for (const n of [o.from, o.to]) if (n) {
      if (!found.has(o.i)) found.set(o.i, new Set());
      found.get(o.i).add(ms.findIndex(m => n[0] < m.end));
    }
    const change = ops.change = { title, where: [...found].map(([track, bars]) => ({ track, bars: [...bars].sort((a, b) => a - b) })) };
    undo.push(ops); redo = []; changes.push(change);
    alter(ops); queue.push(...ops);
    const sent = flush();
    render(); news();
    if (!S.input && !(pos && pos.playing)) showChange();
    const { ok, errors, reason } = await sent;
    if (!ok) return { problem: reason, sent: true };
    if (errors.length >= ops.length) { undo = undo.filter(o => o !== ops); changes = changes.filter(c => c !== change); news(); draw(); }
    return { count: ops.length, errors, change };
  }

  // Several things done to the tracks, such as addTrack, as one change. "title" is asked once they are done. Each of "work" resolves to what
  // went wrong, or "". Stops at the first that does.
  async function proposeTracks(title, work) {
    let problem = draft ? WAITING : await rest(), count = 0;
    const change = { where: [] };
    for (const one of problem ? [] : work) {
      problem = await one();
      if (problem) break;
      undo[undo.length - 1].change = change; count++;
    }
    change.title = title();
    recount(change); draw();
    return { problem, count };
  }

  // Something that is done already, as one change. "backs" are functions that put it back, as in "do", or { i, run } for a track.
  function proposeDone(title, backs) {
    const change = { title, where: [] }, step = backs.map(b => ({ k: "do", ...(typeof b === "function" ? { run: b } : b) }));
    step.change = change; undo.push(step); redo = []; recount(change); draw();
  }

  // Takes back a change that isn't about notes. If the user did something since, that is a new step to undo.
  async function takeBackSteps(change) {
    for (let k; (k = undo.findLastIndex(o => o.change === change)) >= 0;) {
      const step = undo[k], o = step[0];
      if (k === undo.length - 1) { const problem = await history(undo, redo); if (problem) return { problem }; continue; }
      if (o.k === "do") { const back = redone(step); if (back.length) { undo.push(back); redo = []; } }
      else if (o.k === "track-del" || typeof o.i === "number") {
        if (/^track-(new|back)$/.test(o.k) && tracks[o.i].length) return { problem: `${o.name} has notes now, so it stays. Use Undo in the Home tab to go back step by step, or remove the track.` };
        const problem = await arrange(turned(o));
        if (problem) return { problem };
      }
      if (undo[k]) undo[k].change = undefined;
    }
    recount(change);
    return { left: 0, count: 1, errors: [], change };
  }

  // Takes back the last one, but leaves alone what the user has changed since.
  async function takeBack() {
    const change = changes[changes.length - 1], step = undo.find(o => o.change === change);
    if (!draft && change && step && step[0].k === "do") return takeBackSteps(change);
    const problem = draft ? WAITING : await rest();
    if (!problem && change && step && step[0].k.startsWith("track-")) return takeBackSteps(change);
    if (problem) return { problem };
    if (!change || !step) return { problem: "There is no change by Claude to take back. The user may have kept or undone it." };
    const id = n => JSON.stringify([...n.slice(0, 4), n[4].slice().sort(), n[6] === null ? null : Math.round(n[6] * 1000), n[8] ?? null, n[9] ?? null]);
    const now = {}, ops = [];
    let left = 0;
    for (const o of invert(step)) {
      const notes = now[o.i] || (now[o.i] = (tracks[o.i] || []).slice()), j = o.from ? notes.findIndex(n => id(n) === id(o.from)) : -1;
      const blocks = o.to && notes.some((n, k) => k !== j && n[2] === o.to[2] && n[0] < o.to[1] && n[1] > o.to[0]
        && !step.some(s => s.i === o.i && s.to && id(s.to) === id(n))); // the change's own notes go too
      if (o.from && j < 0 || blocks) { left++; continue; }
      if (j >= 0) notes.splice(j, 1);
      if (o.to) notes.push(o.to);
      ops.push(o);
    }
    changes = changes.filter(c => c !== change); news();
    if (!ops.length) { draw(); return { left, count: 0, errors: [], change }; }
    if (!left && undo[undo.length - 1] === step) { undo.pop(); redo.push(ops); ops.change = change; }
    else { undo.push(ops); redo = []; }
    alter(ops); queue.push(...ops);
    const sent = flush();
    render();
    const { ok, errors, reason } = await sent;
    return ok ? { left, count: ops.length, errors, change } : { problem: reason };
  }

  const replacing = (track, from, to, notes) => tracks[track].filter(n => n[0] < from || n[0] >= to).map(n => n[0] < from && n[1] > from ? [n[0], from, ...n.slice(2)] : n).concat(notes);

  // Puts notes into a track from one time to another, in place of what is there. One step to undo.
  // Resolves to what went wrong, or "".
  async function put(track, from, to, notes) {
    const problem = draft ? DECIDE : await rest();
    if (problem) return problem;
    const after = replacing(track, from, to, notes);
    if (diff(track, tracks[track], after).length > MOST) return `That is more than ${MOST} notes at once. Copy a shorter idea.`;
    commit(track, after);
    return "";
  }

  function keepChanges() { changes.forEach(c => c.kept = true); settled(); draw(); }

  // Brings the last one into view.
  function showChange() {
    draw();
    const marks = el("overlay").querySelectorAll(".claude.last");
    if (marks.length) reveal(marks[0]);
  }

  // ---- Editing operations ----

  // Clears [a, b) on one staff: later notes go, earlier ones are cut short.
  function clear(notes, v, a, b, layer, keep) {
    const gone = new Set(), cut = new Map();
    for (const q of v.notes) {
      if (q.layer !== layer) continue; // the other voice stays as it is
      if (keep && keep(q.raw) || q.off <= a || q.on >= b) continue;
      q.on >= a ? gone.add(q.raw) : cut.set(q.raw, a);
    }
    return notes.filter(n => !gone.has(n)).map(n => cut.has(n) ? [n[0], cut.get(n), ...n.slice(2)] : n);
  }

  // The staff a pitch belongs on (grand staves split at middle C as written; staves
  // that divide voices keep their own).
  function staffFor(v, pitch) {
    if (v.staves < 2 || v.spread) return v;
    return view.voices.find(x => x.part === v.part && x.staff === (pitch + 12 * v.octave >= 60 ? 0 : 1));
  }

  function insert(pitch, chord, written = null) {
    fitCaret();
    let v = voice();
    if (!v) return message("Click in the music to choose where to start.");
    if (pitch < 0 || pitch > 127) return;
    if (pitch !== null) v = staffFor(v, pitch);
    const i = trackOf(v, S.layer), t = S.caret.t, d = length();
    if (S.track !== i) S.sel = [];
    S.track = i; plain();
    if (chord && S.sel.length) {
      const base = S.sel[S.sel.length - 1];
      if (tracks[i].some(n => n[0] === base[0] && n[2] === pitch)) return message("That note is already there.");
      const note = [base[0], base[1], pitch, "", base[4].slice(), base[5], base[6], base[7], written, v.most > 2 ? null : base[9]];
      S.sel = [note];
      // For winds it is another player, and who is on top may change, so let the page decide.
      const rest = v.most > 2 ? tracks[i].map(n => n[0] === base[0] && n[1] === base[1] && n[9] ? [...n.slice(0, 9), null] : n) : tracks[i];
      commit(i, rest.concat([note]));
      return hear([note]);
    }
    const after = clear(tracks[i], v, t, t + d, S.layer);
    S.sel = [];
    if (pitch !== null) {
      // A new note is as loud as the one before it.
      const before = v.notes.filter(n => n.on < t && trackOf(v, n.layer) === i).pop();
      const note = [t, t + d, pitch, "", [], -1, before ? before.raw[6] : null, null, written, inTrack(v, S.layer)];
      if (after.some(n => same(n, note))) return message("The other voice already has that note, with the same length.");
      after.push(note); S.sel = [note];
    }
    S.caret = { voice: view.voices.indexOf(v), t: t + d };
    S.acc = null;
    if (S.base < +el("grid").value) Settings.change("grid", String(S.base));
    commit(i, after);
    hear(S.sel);
  }

  // Sounds notes as they are written or moved: the first ones, if they begin at different times.
  const hearing = () => localStorage.hear !== "off";
  function hear(list) {
    if (!hearing() || !list.length || pos && pos.playing || /^(opening|recording|finishing)$/.test(Listen.mode)) return;
    const on = Math.min(...list.map(n => n[0]));
    Sound.tap([...new Set(list.filter(n => n[0] === on).map(n => n[2]))]);
  }
  const hearChosen = () => hear(parts().flatMap(p => p.sel));
  // The same for notes that are still being dragged.
  const hearMoved = steps => hear(parts().flatMap(p => p.sel).map(n => [n[0], n[1], pitchAt(stepOf(n[2], n[8]) + steps, null)]).filter(n => n[2] >= 0 && n[2] <= 127));

  const picked = () => S.mark && marks.find(m => m.id === S.mark);

  // The ribbon changes the notes under a selected marking.
  function adopt() {
    const m = picked();
    if (!m || m.sign.why) return;
    S.mark = null;
    choose([m.sign, ...m.sign.also].flatMap(s => (s.kind === "dynamic" ? s.first : s.notes)
      .map(raw => ({ track: trackOf(view.voices[m.voice], s.layer), raw }))));
  }

  function change(fn) {
    each(() => {
      const old = S.sel.slice(), made = [];
      const after = tracks[S.track].map(n => {
        if (!old.some(s => same(s, n))) return n;
        const m = fn(n.slice()) || n;
        made.push(m);
        return m;
      });
      S.sel = made;
      commit(S.track, after);
    });
  }

  // How many voices can be chosen: those of the staff in use, or of any staff.
  const choices = () => voice() ? voicesOn(voice()) : Math.max(2, ...(view ? view.voices.map(voicesOn) : []));

  // Chooses the voice to write in, and moves selected notes to it. On a staff of
  // several tracks that may take them to another track.
  function setVoice(layer) {
    adopt();
    const all = parts(), home = p => view.voices.find(v => v.tracks.includes(p.track)), moving = !S.input && all.length;
    if (layer >= (moving ? Math.min(...all.map(p => voicesOn(home(p)))) : choices())) return message("This instrument has fewer voices. Choose a lower number.");
    S.layer = layer;
    if (!moving) return draw();
    const moved = [], taken = [];
    batch = [];
    for (const p of all) {
      const v = home(p), to = trackOf(v, layer), stay = tracks[p.track].filter(n => !p.sel.some(s => same(s, n)));
      const made = p.sel.map(n => { const m = n.slice(); while (m.length < 9) m.push(null); m[9] = inTrack(v, layer); return m; });
      if (to === p.track) commit(to, [...stay, ...made]);
      else {
        // Two notes can't be the same in one track, so such a note stays where it is.
        const free = made.filter(m => !tracks[to].some(n => same(n, m)) || !taken.push(m));
        if (!free.length) continue;
        commit(p.track, tracks[p.track].filter(n => !free.some(m => same(m, n))));
        commit(to, [...tracks[to], ...free]);
      }
      moved.push(...made.filter(m => !taken.includes(m)).map(raw => ({ track: to, raw })));
    }
    const ops = batch; batch = null;
    S.bar = null;
    if (moved.length) choose(moved);
    if (taken.length) message("That voice already has the same note, so it stayed where it was.");
    if (!ops.length) return render();
    undo.push(ops); redo = [];
    send(ops);
    render();
  }

  // dir is how many steps, semitones or octaves up.
  function move(kind, dir, heard = false) {
    change(n => {
      let p = n[2], written = null;
      if (kind === "octave") p += 12 * dir;
      else if (kind === "semitone") p += dir;
      else {
        p = pitchAt(stepOf(p, n[8]) + dir, null);
      }
      if (kind === "octave") written = n[8];
      if (p >= 0 && p <= 127) { n[2] = p; n[8] = written; }
      return n;
    });
    if (!heard) hearChosen();
  }

  function resize() {
    if (!S.input) each(resizeTrack);
  }

  function resizeTrack() {
    const d = length(), sel = S.sel.slice(), made = [];
    if (S.base < +el("grid").value) Settings.change("grid", String(S.base));
    const starts = [...new Set(tracks[S.track].map(n => n[0]))].sort((a, b) => a - b);
    const single = new Set(sel.map(n => n[0])).size === 1;
    let after = tracks[S.track];
    if (single) {
      const q = view.voices.flatMap(v => v.notes.map(n => [v, n])).find(([v, n]) => trackOf(v, n.layer) === S.track && same(n.raw, sel[0]));
      if (q) after = clear(after, q[0], q[1].on, q[1].on + d, q[1].layer, n => n[0] === sel[0][0]);
    }
    after = after.map(n => {
      if (!sel.some(s => same(s, n))) return n;
      const next = starts.find(t => t > n[0]);
      const m = [n[0], single || !next ? n[0] + d : Math.min(n[0] + d, next), ...n.slice(2)];
      made.push(m);
      return m;
    });
    S.sel = made;
    commit(S.track, after);
  }

  // ---- Ties ----

  // A held note is one note, drawn as several that are tied. These are the times in
  // it at which a tie ends, so where it can be broken.
  let knots = { of: null, at: null };
  function tiesOf(track, raw) {
    if (knots.of !== view) {
      knots = { of: view, at: new Map() };
      for (const m of view ? view.map : []) for (const n of m.notes) {
        if (m.a <= n.on || m.a <= n.raw[0] || m.a >= n.raw[1]) continue;
        const id = [trackOf(view.voices[m.voice], m.layer), ...n.raw.slice(0, 3)].join();
        knots.at.set(id, [...new Set([...(knots.at.get(id) || []), m.a])].sort((a, b) => a - b));
      }
    }
    return knots.at.get([track, ...raw.slice(0, 3)].join()) || [];
  }

  // The note of the same pitch that begins where this one ends, or ends where it begins.
  function neighbor(track, raw, dir) {
    const all = view.voices.flatMap(v => v.notes.filter(q => q.raw[2] === raw[2] && trackOf(v, q.layer) === track));
    const me = all.find(q => same(q.raw, raw)), next = me && all.filter(q => q !== me && (dir > 0 ? q.on === me.off : q.off === me.on));
    return next && next.length ? (next.find(q => q.layer === me.layer) || next[0]).raw : null;
  }

  // What belongs to the start of a note, and what to its end. A slur leads on to the next note.
  const STARTS = ["accent", "scoop", "portamento"], ENDS = ["slur", "breath", "fall", "doit"];
  const shaped = s => Math.max(...s) - Math.min(...s) < 0.5 ? null : s.map(x => Math.round(x * 10) / 10);

  // Cuts a note at these times. The parts are struck again, and together sound as loud as it did.
  function cutNote(n, times) {
    const edges = [n[0], ...times, n[1]], last = edges.length - 2;
    const loud = t => { const x = 2 * (t - n[0]) / (n[1] - n[0]), k = x < 1 ? 0 : 1; return n[7][k] + (n[7][k + 1] - n[7][k]) * (x - k); };
    return edges.slice(1).map((b, k) => {
      const a = edges[k], m = n.slice();
      m[0] = a; m[1] = b;
      if (k) m[3] = "";
      m[4] = n[4].filter(x => !(k && STARTS.includes(x)) && !(k < last && ENDS.includes(x)));
      if (n[7]) m[7] = shaped([loud(a), loud((a + b) / 2), loud(b)]);
      return m;
    });
  }

  // Makes one note of two. The first says how loud it is, and how it is written.
  function joinNotes(a, b) {
    const m = a.slice();
    m[1] = b[1];
    m[4] = [...new Set([...a[4].filter(x => !ENDS.includes(x)), ...b[4].filter(x => !STARTS.includes(x))])];
    if (a[7] || b[7]) {
      const x = a[7] || [0, 0, 0], y = b[7] || [0, 0, 0], half = (a[0] + b[1]) / 2, first = half < a[1], n = first ? a : b, s = first ? x : y;
      const at = 2 * (half - n[0]) / (n[1] - n[0]), k = at < 1 ? 0 : 1;
      m[7] = shaped([x[0], s[k] + (s[k + 1] - s[k]) * (at - k), y[2]]);
    }
    return m;
  }

  // Breaks the tied notes among those selected, or else ties notes of the same pitch. Of one
  // note or chord, it breaks the tie before the part that was clicked, or the first one. Of
  // several, it breaks every tie.
  function tie() {
    adopt();
    const all = parts();
    if (!all.length) return message("Select a tied note to break it, or a note to tie it to the next one.");
    const ons = new Set(all.flatMap(p => p.sel.map(n => n[0]))), one = ons.size === 1 && !S.bar, at = S.caret && S.caret.t;
    const breaks = all.some(p => p.sel.some(n => tiesOf(p.track, n).length));
    // Worked out beforehand, as the page is drawn from the notes as they are now.
    const plans = new Map(all.map(({ track, sel }) => {
      const plan = { gone: [], made: [] };
      if (breaks) for (const n of sel) {
        const ties = tiesOf(track, n), times = !one ? ties : ties.includes(at) ? [at] : ties.slice(0, 1);
        if (times.length) { plan.gone.push(n); plan.made.push(...cutNote(n, times)); }
      }
      else for (const n of sel) {
        if (plan.gone.some(g => same(g, n))) continue;
        let whole = n, next;
        if (one) {
          const before = neighbor(track, n, -1), after = neighbor(track, n, 1);
          // While writing, it is the note just written that carries on the one before.
          if (before && (S.input || !after)) { whole = joinNotes(before, n); plan.gone.push(before, n); }
          else if (after) { whole = joinNotes(n, after); plan.gone.push(n, after); }
        } else {
          for (let end = n; (next = neighbor(track, end, 1)) && sel.some(x => same(x, next)); end = next) {
            if (whole === n) plan.gone.push(n);
            whole = joinNotes(whole, next); plan.gone.push(next);
          }
        }
        if (whole !== n) plan.made.push(whole);
      }
      return [track, plan];
    }));
    if (![...plans.values()].some(p => p.made.length))
      return message(one ? "There is no note of the same pitch right before or after this one to tie it to." : "None of the selected notes can be tied: they need the same pitch, without a rest between them.");
    S.bar = null;
    each(() => {
      const { gone, made } = plans.get(S.track), has = (list, n) => list.some(x => same(x, n));
      S.sel = [...S.sel.filter(n => !has(gone, n)), ...made].sort((a, b) => a[0] - b[0]);
      commit(S.track, [...tracks[S.track].filter(n => !has(gone, n)), ...made]);
    });
  }

  // For the menu: what can be done about a tie on the note under the pointer, or null.
  function tieAt(event) {
    const at = aim(event), sign = at && at.mark && at.mark.sign;
    if (sign && sign.kind === "tie") return { name: "Break the tie", run() {
      if (!S.on) toggle();
      if (!S.on) return;
      message(""); S.input = false; plain(); S.sel = [];
      S.mark = at.mark.id; S.caret = { voice: at.mark.voice, t: sign.on };
      refresh(); tie();
    } };
    if (!at || !at.hit || !holds(view.voices[at.e.voice], at.e.layer)) return null;
    const track = trackOf(view.voices[at.e.voice], at.e.layer), raw = at.hit, tied = tiesOf(track, raw).length;
    if (!tied && !neighbor(track, raw, 1) && !neighbor(track, raw, -1)) return null;
    return { name: tied ? "Break the tie" : neighbor(track, raw, 1) ? "Tie to the next note" : "Tie to the note before", run() {
      if (!S.on) toggle();
      if (!S.on || !tracks[track].some(n => same(n, raw))) return;
      message(""); S.input = false; plain();
      S.track = track; S.sel = [raw]; S.layer = at.e.layer; S.caret = { voice: at.e.voice, t: at.e.a };
      tie();
    } };
  }

  function articulate(name) {
    adopt();
    if (!parts().length) return message("Select one or more notes first.");
    const all = parts().flatMap(p => p.sel).every(n => n[4].includes(name));
    change(n => { n[4] = all ? n[4].filter(a => a !== name) : [...new Set([...n[4], name])]; return n; });
  }

  // On one note or chord, a dynamic lasts until the next marking, as on paper.
  // With several starting points selected, it applies to exactly those notes.
  function dynamic(name) {
    adopt();
    if (!parts().length) return message("Select one or more notes first.");
    each(() => setDynamic(name));
  }

  function setDynamic(name) {
    const levels = meta.levels || Score.LEVELS, value = levels[name];
    const old = S.sel.slice(), at = old[0][0], targets = old.slice();
    if (!S.bar && old.every(n => n[0] === at)) {
      const level = n => typeof n[6] === "number" ? Score.levelOf(n[6], levels) : null;
      const was = level(old[0]);
      const ours = (v, q) => trackOf(v, q.layer) === S.track;
      const staff = view.voices.find(v => v.notes.some(q => ours(v, q) && same(q.raw, old[0])));
      for (const q of staff ? staff.notes : []) {
        if (q.raw[0] <= at || !ours(staff, q)) continue;
        if (level(q.raw) !== was) break;
        targets.push(q.raw);
      }
    }
    const set = n => [...n.slice(0, 6), value, ...n.slice(7)];
    S.sel = old.map(set);
    commit(S.track, tracks[S.track].map(n => targets.some(t => same(t, n)) ? set(n) : n));
  }

  const SHAPES = { Crescendo: [-12, -6, 0], Diminuendo: [0, -6, -12], Swell: [-12, 0, -12] };
  const { shapeOf } = Score;

  // One note or chord: shapes the loudness inside it. Several: steps the level
  // from the first to the last, which can be given their own dynamics first.
  function hairpin(name) {
    adopt();
    if (!parts().length) return message("Select a note, or a range of notes, first.");
    const all = parts().every(p => p.sel.every(n => shapeOf(n[7]) === name));
    each(() => setHairpin(name, all));
  }

  function setHairpin(name, all) {
    const old = S.sel.slice(), ons = [...new Set(old.map(n => n[0]))].sort((a, b) => a - b);
    const on = ons[0], last = ons[ons.length - 1];
    let edit;
    if (ons.length === 1) {
      const shape = all ? null : SHAPES[name];
      edit = n => n[0] === on ? [...n.slice(0, 7), shape, ...n.slice(8)] : n;
    } else {
      if (name === "Swell") return message("A swell applies to one note. For several, use Crescendo and then Diminuendo.");
      const levels = Object.values(meta.levels || Score.LEVELS).sort((a, b) => a - b);
      const low = levels[0], high = levels[levels.length - 1], two = 2 * (high - low) / (levels.length - 1);
      const at = t => { const v = old.filter(n => n[0] === t).map(n => n[6]).filter(x => typeof x === "number"); return v.length ? Math.max(...v) : null; };
      const up = name === "Crescendo", middle = (low + high) / 2;
      let a = at(on), b = at(last);
      if (a === null) a = b !== null ? Math.max(low, Math.min(high, b + (up ? -two : two))) : up ? middle - two / 2 : middle + two / 2;
      if (b === null || (up ? b <= a : b >= a)) b = Math.max(low, Math.min(high, a + (up ? two : -two)));
      if (a === b) return message(up ? "The first note is already at the loudest level." : "The first note is already at the softest level.");
      edit = n => old.some(s => same(s, n))
        ? [...n.slice(0, 6), Math.round((a + (b - a) * (n[0] - on) / (last - on)) * 1000) / 1000, ...n.slice(7)] : n;
    }
    S.sel = old.map(edit);
    commit(S.track, tracks[S.track].map(edit));
  }

  // Draws hairpins straight into the score, so they print. They line up with
  // the dynamics letters, stop short of them, and continue over line breaks.
  function drawHairpins() {
    el("paper").querySelectorAll(".shape").forEach(e => e.remove());
    const svg = el("paper").querySelector("svg");
    if (!svg || !view || !el("dynamics").checked) return;
    if (!view.voices.some(v => v.data.hairpins.length || v.notes.some(n => n.raw[7]))) return;
    const origin = el("stage").getBoundingClientRect(), back = svg.getScreenCTM().inverse();
    const point = (x, y) => { const p = new DOMPoint(x + origin.left, y + origin.top).matrixTransform(back); return p.x.toFixed(1) + " " + p.y.toFixed(1); };
    const letters = [...svg.querySelectorAll(".abcjs-dynamics")].map(d => d.getBoundingClientRect())
      .map(b => ({ left: b.left - origin.left, right: b.right - origin.left, y: (b.top + b.bottom) / 2 - origin.top }));

    // One wedge between two times; open0 and open1 say how wide each end is (0 to 1).
    function wedge(voice, from, to, open0, open1, whole, sign, above) {
      const all = line(voice);
      const row = all.filter(e => e.a < to && e.b > from || !whole && e.a === to);
      const staves = [...new Set(row.map(e => e.staff))];
      const parts = staves.map(staff => {
        const own = row.filter(e => e.staff === staff), first = own[0], last = own[own.length - 1];
        const after = all.find(e => e.staff === staff && e.a >= to), h = staff.bottom - staff.top;
        const along = (e, t) => {
          const k = all.indexOf(e), next = all[k + 1];
          const end = next && next.staff === staff ? next.left : staff.right;
          return e.left + (end - e.left) * Math.max(0, Math.min(1, (t - e.a) / (e.b - e.a)));
        };
        let x0 = along(first, Math.max(from, first.a)), x1 = after && !whole ? after.left : along(last, to);
        if (whole && to >= last.b) {
          const bar = staff.bars[last.measure - Math.min(...all.filter(e => e.staff === staff).map(e => e.measure))];
          x1 = Math.min(x1, bar || x1) - h * 0.25; // not into a silent bar that follows
        }
        const near = letters.filter(d => (above ? d.y < staff.top && d.y > staff.top - h * 2.5 : d.y > staff.bottom && d.y < staff.bottom + h * 2.5) && d.right > x0 - h * 0.3 && d.left < x1 + h * 0.3);
        for (const d of near) {
          if (d.left < x0 + h * 0.3) x0 = Math.max(x0, d.right + h * 0.12);
          else if (d.right > x1 - h * 0.3) x1 = Math.min(x1, d.left - h * 0.12);
        }
        const low = Math.max(...own.map(e => e.low)), high = Math.min(...own.map(e => e.high));
        const y = near.length ? near[0].y : above ? Math.min(staff.top - h * 0.8, high - h * 0.3) : Math.max(staff.bottom + h * 0.8, low + h * 0.3);
        return { x0, x1: Math.max(x1, x0 + h * 0.3), y, w: h * 0.17 };
      });
      const total = parts.reduce((t, p) => t + p.x1 - p.x0, 0);
      let done = 0, d = "";
      for (const p of parts) {
        const at = x => open0 + (open1 - open0) * x / total;
        const a = at(done), b = at(done += p.x1 - p.x0);
        for (const side of [-1, 1]) d += `M${point(p.x0, p.y + side * p.w * a)}L${point(p.x1, p.y + side * p.w * b)}`;
      }
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("class", "shape"); path.setAttribute("d", d);
      svg.append(path);
      for (const p of parts) addMark(voice, sign, path, { left: p.x0, right: p.x1, top: p.y - p.w, bottom: p.y + p.w });
    }

    view.voices.forEach((v, i) => {
      for (const p of v.data.hairpins) wedge(i, p.on, p.to, p.sign === "<" ? 0 : 1, p.sign === "<" ? 1 : 0, false, p.mark, p.above);
      const seen = new Set();
      for (const n of v.notes) {
        const kind = shapeOf(n.raw[7]), id = n.on + kind, mid = (n.on + n.off) / 2;
        if (!kind || seen.has(id)) continue;
        seen.add(id);
        const sign = v.data.signs.find(s => s.kind === "shape" && s.on === n.on && s.layer === n.layer);
        if (kind === "Crescendo") wedge(i, n.on, n.off, 0, 1, true, sign);
        else if (kind === "Diminuendo") wedge(i, n.on, n.off, 1, 0, true, sign);
        else {
          const ends = kind === "Dip" ? 1 : 0;
          wedge(i, n.on, mid, ends, 1 - ends, true, sign);
          wedge(i, mid, n.off, 1 - ends, ends, true, sign);
        }
      }
    });
  }

  function remove() {
    const mark = picked();
    if (mark) {
      const signs = [mark.sign, ...mark.sign.also];
      if (mark.sign.why) return message(mark.sign.why);
      if (mark.sign.kind === "tie") {
        adopt();
        tie();
        S.sel = []; S.others = []; // so that Delete doesn't go on to the notes
        return draw();
      }
      if (signs.some(s => s.anchors)) return message("The hairpin needs this dynamic, as it starts or ends there. Delete the hairpin first, or choose another dynamic.");
      choose(signs.map(s => ({ s, track: trackOf(view.voices[mark.voice], s.layer) })).flatMap(({ s, track }) => s.notes.map(raw => ({ track, raw }))));
      S.mark = null;
      each(() => {
        const s = signs.find(s => trackOf(view.voices[mark.voice], s.layer) === S.track);
        S.sel = [];
        commit(S.track, tracks[S.track].map(n => s.notes.some(x => same(x, n)) ? s.erase(n) : n));
      });
      return;
    }
    // While writing, with nothing selected, it takes back the note before the caret.
    if (S.input && S.caret && !parts().length) {
      const before = voice().notes.filter(n => n.layer === S.layer && n.on < S.caret.t), on = Math.max(...before.map(n => n.on));
      choose(before.filter(n => n.on === on).map(n => ({ track: trackOf(voice(), n.layer), raw: n.raw })));
    }
    if (!parts().length) return message(S.input ? "There is no note before the caret to delete." : S.bar ? "There are no notes to delete in the selected bars." : "Click a note to select it first, then press Delete.");
    if (S.input && S.caret) S.caret.t = Math.min(...parts().flatMap(p => p.sel.map(n => n[0]))); // what is typed next takes its place
    each(() => {
      const gone = S.sel; S.sel = [];
      commit(S.track, tracks[S.track].filter(n => !gone.some(s => same(s, n))));
    });
  }

  // ---- Pitch and geometry ----

  // step: diatonic steps from C0. acc null means "as the key signature says".
  function pitchAt(step, acc) {
    const letter = LETTERS[((step % 7) + 7) % 7];
    const alter = acc === null ? Score.keyAlter(letter, view.key) : acc;
    return 12 * (Math.floor(step / 7) + 1) + NATURAL[LETTERS.indexOf(letter)] + alter;
  }

  const stepOf = (pitch, written) => { const s = Score.spell(pitch, view.key, written); return s.octave * 7 + LETTERS.indexOf(s.letter); };

  // The accidental a letter gets: the one chosen, or the key signature's.
  const writtenAs = letter => S.acc === null ? Score.keyAlter(letter, view.key) : S.acc;

  function letterPitch(letter, above) {
    const last = S.sel[S.sel.length - 1];
    const near = last ? stepOf(last[2], last[8]) : lowest(voice()) + 4;
    let step = LETTERS.indexOf(letter) + 7 * Math.round((near - LETTERS.indexOf(letter)) / 7);
    if (above) while (step <= near) step += 7;
    return pitchAt(step, S.acc);
  }

  // Hairpins are drawn by measurement, so these always go together.
  function refresh() { if (stale) { measure(); drawHairpins(); drawNames(); } }

  let overhead = [];
  const above = () => view.over ? view.over.staves : 0;

  // Measures where everything was drawn, relative to the stage.
  function measure() {
    if (!stale) return;
    stale = false;
    layout = []; marks = []; timeline = []; beams = [];
    if (!view || !view.visual) return;
    wide = paperWidth();
    const origin = el("stage").getBoundingClientRect();
    const staves = [...el("paper").querySelectorAll(".abcjs-staff")].map(s => s.getBoundingClientRect())
      .filter(r => r.width > 0).sort((a, b) => a.top - b.top)
      .map(r => ({ top: r.top - origin.top, bottom: r.bottom - origin.top, left: r.left - origin.left, right: r.right - origin.left, bars: [] }))
      .filter((_, i) => i % (view.voices.length + above()) >= above());
    const inStage = r => ({ left: r.left - origin.left, right: r.right - origin.left, top: r.top - origin.top, bottom: r.bottom - origin.top });
    for (const m of view.map) {
      if (m.hidden) continue; // a rest left out because the other voice sounds
      const found = view.visual.getElementFromChar(m.char);
      const svg = found && found.abselem && found.abselem.elemset && found.abselem.elemset[0];
      const staff = staves[m.system * view.voices.length + m.voice];
      if (!svg || !svg.getBoundingClientRect || !staff) continue;
      // Use a notehead when there is one: the whole element includes ties and marks.
      const part = svg.querySelector && svg.querySelector(".abcjs-notehead") || svg;
      const r = part.getBoundingClientRect();
      layout.push({ ...m, svg, left: r.left - origin.left, right: r.right - origin.left, staff,
        low: svg.getBoundingClientRect().bottom - origin.top, high: svg.getBoundingClientRect().top - origin.top });
      if (m.notes.some(n => n.on === m.a)) signsOn(svg, m);
    }
    // The notes of an idea over the score only help to say where its moments lie.
    overhead = [];
    for (const m of view.over ? view.over.map : []) {
      const found = m.notes.length && view.visual.getElementFromChar(m.char), svg = found && found.abselem && found.abselem.elemset && found.abselem.elemset[0];
      const head = svg && svg.querySelector && svg.querySelector(".abcjs-notehead");
      if (!head || !staves[m.system * view.voices.length]) continue;
      const r = head.getBoundingClientRect();
      overhead.push({ ...m, left: r.left - origin.left, right: r.right - origin.left, staff: staves[m.system * view.voices.length] });
    }

    const drawn = [...Array(view.over ? view.over.lines : 0), ...view.voices.flatMap((v, voice) => v.data.slots.map((layer, k) => ({ voice, layer, first: !k })))]; // as abcjs counts them

    // What a score can't do without can be selected too, to say how to change it.
    function fixedSigns() {
      for (const part of el("paper").querySelectorAll(Object.keys(FIXED).join())) {
        const at = k => +(new RegExp("abcjs-" + k + "(\\d+)").exec(part.getAttribute("class")) || [])[1];
        const own = drawn[at("v")], kind = Object.keys(FIXED).find(k => part.matches(k));
        if (!own) continue;
        const on = (view.measures[at("mm")] || view.measures[0]).start;
        addMark(own.voice, { kind: "fixed", label: kind + at("l"), on, to: on, layer: own.layer, first: [], notes: [], also: [], why: FIXED[kind] }, part, inStage(part.getBoundingClientRect()));
      }
    }

    // Articulations and words are drawn inside the note they belong to.
    function signsOn(svg, m) {
      const sung = svg.querySelector(".abcjs-lyric"), singer = sung && m.notes.find(n => n.on === m.a && Score.cleanLyric(n.raw[3]));
      if (singer) addMark(m.voice, { kind: "lyric", label: "", on: m.a, to: m.a, layer: m.layer, first: [singer.raw], notes: [singer.raw], also: [],
        erase: n => [...n.slice(0, 3), "", ...n.slice(4)] }, sung, inStage(sung.getBoundingClientRect()));
      const own = view.voices[m.voice].data.signs.filter(s => s.on === m.a && s.layer === m.layer);
      for (const s of own.filter(s => s.kind === "mark"))
        for (const part of svg.querySelectorAll(`[data-name="${GLYPHS[s.label]}"]`)) addMark(m.voice, s, part, inStage(part.getBoundingClientRect()));
      const words = own.filter(s => s.kind === "text"), text = words.length && svg.querySelector(".abcjs-annotation");
      if (!text) return;
      const r = inStage(text.getBoundingClientRect()), total = text.getComputedTextLength(), count = text.getNumberOfChars();
      const x = k => r.left + (r.right - r.left) * (k <= 0 ? 0 : k >= count ? 1 : text.getSubStringLength(0, k) / total);
      let from = 0;
      for (const s of words) {
        addMark(m.voice, s, null, { ...r, left: x(from), right: x(from + s.label.length) });
        from += s.label.length + 2; // ", "
      }
    }

    // Barlines, dynamics and slurs are separate, labeled with their line and voice.
    const rows = new Map(); // what each voice has on each staff
    const rowOf = (staff, voice, layer) => {
      if (!rows.has(staff)) rows.set(staff, new Map());
      const known = rows.get(staff);
      if (!known.has(layer)) {
        const own = layout.filter(e => e.staff === staff && e.layer === layer), all = view.voices[voice].data.signs.filter(s => s.layer === layer);
        const at = new Map(all.filter(s => s.kind === "dynamic").map(s => [s.on, s]));
        known.set(layer, { row: own, signs: all.filter(s => s.kind === "slur"), dynamics: own.filter(e => at.has(e.a)).map(e => ({ e, s: at.get(e.a) })) });
      }
      return known.get(layer);
    };
    const stems = new Map();
    for (const part of el("paper").querySelectorAll(".abcjs-beam-elem")) {
      const at = k => +(new RegExp("abcjs-" + k + "(\\d+)").exec(part.getAttribute("class")) || [])[1];
      if (!drawn[at("v")]) continue;
      const { voice, layer } = drawn[at("v")], staff = staves[at("l") * view.voices.length + voice];
      if (!staff) continue;
      const { row } = rowOf(staff, voice, layer), r = inStage(part.getBoundingClientRect());
      if (!stems.has(row)) stems.set(row, row.map(e => ({ e, stem: e.svg.querySelector(".abcjs-stem") })).filter(s => s.stem)
        .map(({ e, stem }) => { const b = inStage(stem.getBoundingClientRect()); return { e, x: (b.left + b.right) / 2 }; }));
      beams.push({ part, joins: stems.get(row).filter(s => s.x > r.left - 2 && s.x < r.right + 2).map(s => s.e) });
    }
    const ties = new Map(); // by what they lead to, as a chord has several
    for (const part of el("paper").querySelectorAll(".abcjs-bar, .abcjs-dynamics, .abcjs-slur")) {
      const at = k => +(new RegExp("abcjs-" + k + "(\\d+)").exec(part.getAttribute("class")) || [])[1];
      if (!drawn[at("v")]) continue;
      const { voice, layer, first } = drawn[at("v")], staff = staves[at("l") * view.voices.length + voice];
      if (!staff) continue;
      const r = inStage(part.getBoundingClientRect()), x = (r.left + r.right) / 2;
      if (part.matches(".abcjs-bar")) { if (first) staff.bars.push(x); continue; }
      const { row, signs, dynamics } = rowOf(staff, voice, layer);
      if (part.matches(".abcjs-tie")) {
        // After a line break, a tie begins before the first note of the line.
        const from = row.filter(e => e.left <= r.left + 3).pop(), time = from ? from.b : row.length ? row[0].a : 0;
        const held = (from || row[0] || { notes: [] }).notes.filter(n => n.on < time && n.off > time);
        const id = [staves.indexOf(staff), voice, layer, time].join();
        // abcjs also calls the rest of a slur a tie, after a line break. There no note is held.
        if (held.length) {
          if (!ties.has(id)) ties.set(id, { voice, layer, time, held, drawn: [] });
          ties.get(id).drawn.push({ part, r });
          continue;
        }
      }
      if (part.matches(".abcjs-slur")) {
        const e = row.filter(e => e.left <= x).pop() || row[0];
        const s = e && signs.find(s => s.on <= e.a && e.a <= s.to);
        if (s) addMark(voice, s, part, r);
      } else {
        const off = e => Math.abs((e.left + e.right) / 2 - x);
        if (dynamics.length) addMark(voice, dynamics.reduce((a, b) => off(b.e) < off(a.e) ? b : a).s, part, r);
      }
    }
    // The ties of a chord are in the order of its notes.
    for (const { voice, layer, time, held, drawn } of ties.values()) {
      const end = ({ part }) => part.getPointAtLength(0).matrixTransform(part.getScreenCTM()).y;
      const notes = held.sort((a, b) => b.p - a.p), parts = drawn.map(d => ({ ...d, y: end(d) })).sort((a, b) => a.y - b.y);
      if (notes.length === parts.length) parts.forEach(({ part, r }, k) =>
        addMark(voice, { kind: "tie", label: String(notes[k].p), on: time, to: time, layer, first: [notes[k].raw], notes: [notes[k].raw], also: [] }, part, r));
    }
    fixedSigns();
    for (const part of el("paper").querySelectorAll(".abcjs-staff-extra")) { // clefs, keys and meters
      const at = k => +(new RegExp("abcjs-" + k + "(\\d+)").exec(part.getAttribute("class")) || [])[1];
      const staff = drawn[at("v")] && staves[at("l") * view.voices.length + drawn[at("v")].voice];
      if (staff) (staff.heads = staff.heads || []).push(inStage(part.getBoundingClientRect()).right);
    }
    for (const s of staves) { s.bars.sort((a, b) => a - b); s.first = Infinity; }
    for (const e of layout) e.staff.first = Math.min(e.staff.first, e.measure);
    timeline = lineUp();
  }

  // What a staff plays in order of time, as one row even where two voices sound.
  function line(voice) {
    const row = layout.filter(e => e.voice === voice);
    if (!row.some(e => e.layer)) return row;
    const at = new Map();
    for (const e of row) { const o = at.get(e.a); if (!o || !o.notes.length && e.notes.length) at.set(e.a, e); }
    const out = [...at.values()].sort((a, b) => a.a - b.a).map(e => ({ ...e }));
    out.forEach((e, i) => { const next = out[i + 1]; if (next) e.b = Math.min(e.b, next.a); });
    return out;
  }

  // How abcjs names the drawing of each articulation.
  const GLYPHS = { ".": "scripts.staccato", "!tenuto!": "scripts.tenuto", "!accent!": "scripts.sforzato", "!trill!": "scripts.trill",
    "!///!": "flags.ugrace", "!open!": "scripts.open", "!+!": "scripts.stopped", "!breath!": "," };

  // Signs that can't be deleted, and why.
  const FIXED = {
    ".abcjs-tempo": "The tempo belongs to the whole project, so it can't be deleted here. Change it in Instrument X.",
    ".abcjs-time-signature": "The meter belongs to the whole project, so it can't be deleted here. Change it in Instrument X.",
    ".abcjs-key-signature": "A key signature can't be deleted. Choose another key under Key in the View tab.",
    ".abcjs-clef": "Every staff needs a clef. Choose another one under Clef in the View tab.",
    ".abcjs-triplet": "The 3 shows that these notes are triplets. To remove it, give the notes another length, or turn off Recognize triplets in the View tab.",
    ".abcjs-voice-name": "This is the name of the track. Change it under Instruments in the Home tab."
  };

  // A marking may be drawn in several pieces, which share an id.
  function addMark(voice, sign, part, box) {
    if (sign) marks.push({ id: [voice, sign.kind, sign.on, sign.label, ...(sign.layer ? [sign.layer] : [])].join(), voice, sign, part, box });
  }

  // The marking at a point on the stage, or close to it, as many are small. Slurs and ties
  // count only near the curve itself, and signs that can't be deleted only right on them.
  const NEAR = 6;
  function markAt(x, y) {
    const outside = b => Math.max(b.left - x, x - b.right, b.top - y, y - b.bottom), curved = m => /^(slur|tie)$/.test(m.sign.kind);
    const closest = list => list.length ? list.reduce((a, b) => outside(b.box) < outside(a.box) ? b : a) : null;
    const best = closest(marks.filter(m => !curved(m) && m.sign.kind !== "fixed" && outside(m.box) <= NEAR));
    if (best && outside(best.box) <= 0) return best;
    const origin = el("stage").getBoundingClientRect();
    let curve = null, off = NEAR + 1;
    for (const m of marks) {
      if (!curved(m) || outside(m.box) > NEAR) continue;
      const back = m.part.getScreenCTM().inverse();
      for (let dy = -NEAR; dy <= NEAR; dy++)
        if (Math.abs(dy) < off && m.part.isPointInFill(new DOMPoint(x + origin.left, y + origin.top + dy).matrixTransform(back))) { curve = m; off = Math.abs(dy); }
    }
    return curve || best || closest(marks.filter(m => m.sign.kind === "fixed" && outside(m.box) <= 1));
  }

  // The bars of a staff run from barline to barline.
  function barOn(staff, x) {
    const row = layout.filter(e => e.staff === staff).map(e => e.measure), first = Math.min(...row);
    return Math.min(Math.max(...row), first + staff.bars.filter(b => b < x).length);
  }

  const yOf = (e, step) => e.staff.bottom - (step - lowest(view.voices[e.voice])) * (e.staff.bottom - e.staff.top) / 8;

  function locate(event) {
    const origin = el("stage").getBoundingClientRect();
    const x = event.clientX - origin.left, y = event.clientY - origin.top;
    let staff = null, best = Infinity;
    for (const e of layout) {
      const d = y < e.staff.top ? e.staff.top - y : y > e.staff.bottom ? y - e.staff.bottom : 0;
      if (d < best) { best = d; staff = e.staff; }
    }
    if (!staff || best > (staff.bottom - staff.top) * 1.5) return null;
    const row = layout.filter(e => e.staff === staff).sort((a, b) => a.a - b.a || a.layer - b.layer);
    let k = 0;
    while (k + 1 < row.length && row[k + 1].left - 4 <= x) k++;
    let e = row[k];
    const space = (staff.bottom - staff.top) / 8;
    const step = lowest(view.voices[e.voice]) + Math.round((staff.bottom - y) / space);
    const over = e => e.notes.length && x >= e.left - 5 && x <= e.right + 5;
    const near = [];
    for (const c of row) if (over(c)) for (const n of c.notes) {
      const off = Math.round(Math.abs(yOf(c, stepOf(n.p, n.raw[8])) - y) / space);
      // In note input, a step above or below is where a second goes.
      if (off <= (S.input ? 0 : 1)) near.push({ off, c, raw: n.raw });
    }
    // Where voices share a note, clicking again takes the next one.
    const closest = near.filter(h => h.off === Math.min(...near.map(h => h.off))), on = parts();
    const now = on.length === 1 && on[0].sel.length === 1 ? closest.findIndex(h => h.raw === on[0].sel[0] || trackOf(view.voices[h.c.voice], h.c.layer) === on[0].track && same(h.raw, on[0].sel[0])) : -1;
    const chosen = closest[(now + 1) % closest.length], hit = chosen ? chosen.raw : null;
    if (chosen) e = chosen.c;
    const onColumn = over(e);
    if (onColumn) return { e, step, hit, onColumn, t: e.a };
    // Otherwise the nearest place in this bar, in steps of the current length. Rests don't
    // tell where a bar begins, as those of a whole bar are drawn in its middle.
    const bar = barOn(staff, x);
    let t = e.a, off = Infinity;
    for (const c of row) if (c.measure === bar) {
      const cell = Math.min(length(), c.b - c.a);
      for (let at = c.a; at < c.b - 1e-6; at += cell) {
        const d = Math.abs(spotOf(at, staff, bar) - x);
        if (d < off) { off = d; t = at; e = c; }
      }
    }
    return { e, step, hit, onColumn, t };
  }

  // Where the middle of a notehead at this time goes. Never past the barline.
  function spotOf(t, staff, bar) {
    const spot = place(t), end = staff.bars[bar - staff.first];
    return Math.min(spot ? spot.x : staff.right, (end || staff.right) - (staff.bottom - staff.top) * 0.25);
  }

  // What a click in note input writes there, or null where it selects a note instead.
  function landing(at) {
    if (!at || at.hit) return null;
    const v = view.voices[at.e.voice], layer = holds(v, S.layer) ? S.layer : v.data.slots[0];
    // On a note of the same voice, this adds to the chord.
    const under = at.onColumn && layout.find(e => e.voice === at.e.voice && e.a === at.e.a && e.layer === layer && e.notes.length) || null;
    return { v, layer, under, pitch: pitchAt(at.step, S.acc), written: writtenAs(LETTERS[((at.step % 7) + 7) % 7]) };
  }

  // What a click would select: a note, then a marking, then the bar.
  function aim(event) {
    refresh();
    const origin = el("stage").getBoundingClientRect(), x = event.clientX - origin.left, y = event.clientY - origin.top;
    const at = locate(event);
    if (at && at.hit) return at;
    const mark = markAt(x, y);
    if (mark) return { mark };
    if (!at) return null;
    const s = at.e.staff, room = (s.bottom - s.top) / 2;
    if (x < s.left || x > s.right || y < s.top - room || y > s.bottom + room) return null;
    return { bar: barOn(s, x), e: at.e };
  }

  // Extending selects every bar and staff between the first bar clicked and this one.
  function selectBar(voice, bar, extend) {
    const anchor = extend && S.bar ? S.bar.anchor : { voice, bar };
    plain();
    S.bar = { anchor, voice: Math.min(anchor.voice, voice), last: Math.max(anchor.voice, voice),
      from: Math.min(anchor.bar, bar), to: Math.max(anchor.bar, bar) };
    const a = view.measures[S.bar.from].start, b = view.measures[S.bar.to].end, found = new Map();
    for (const v of view.voices.slice(S.bar.voice, S.bar.last + 1)) {
      for (const i of v.tracks) // both staves of a grand staff are one track
        found.set(i, (found.get(i) || []).concat(v.notes.filter(n => trackOf(v, n.layer) === i && n.on >= a && n.on < b).map(n => n.raw)));
    }
    const [first, ...rest] = [...found].map(([track, sel]) => ({ track, sel: sel.sort((x, y) => x[0] - y[0]) }));
    S.track = first.track; S.sel = first.sel; S.others = rest;
    S.caret = { voice: S.bar.voice, t: a };
    fitLayer(view.voices[S.bar.voice]);
  }

  // Selects the first bar of a track and brings its staff into view.
  function goTo(track) {
    const k = view ? view.voices.findIndex(v => v.tracks.includes(track)) : -1;
    if (k < 0) return;
    if (!S.on) toggle();
    const at = view && view.voices.findIndex(v => v.tracks.includes(track));
    if (!S.on || !(at >= 0)) return;
    const v = view.voices[at], own = [0, 1, 2, 3, 4, 5, 6, 7].find(layer => trackOf(v, layer) === track && holds(v, layer));
    selectBar(at, 0, false);
    if (v.tracks.length > 1) { plain(); S.sel = []; } // the bar also holds the other tracks' notes
    if (own !== undefined) { S.layer = own; S.track = track; }
    draw();
    const mark = el("overlay").querySelector(".bar, .caret");
    if (mark) reveal(mark);
  }

  // Dragging a note changes its pitch. Dragging from anywhere else draws a box and selects
  // the notes in it, on the staff where it began.
  function startDrag(event) {
    if (event.button || !view) return;
    if (rolling()) return pressRoll(event);
    // Editing makes room for more bars, so work out first what was clicked.
    first = !S.on; skipClick = false;
    pressed = S.on ? null : { at: aim(event) };
    if (!S.on) toggle();
    if (!S.on) return;
    const o = el("stage").getBoundingClientRect();
    drag = { x: event.clientX - o.left, y: event.clientY - o.top, moved: false, add: event.shiftKey || adds(event), kept: event.shiftKey || adds(event) ? parts() : [] };
    if (drag.add) return;
    const at = pressed ? pressed.at : aim(event);
    if (at && at.hit) drag.note = { raw: at.hit, track: trackOf(view.voices[at.e.voice], at.e.layer), steps: 0 };
  }

  // Moves all selected notes along if the dragged one is among them, and else only that one.
  // Redrawing a long score takes too long to follow the pointer, so until the button is
  // released only the notes are drawn, over the page.
  function dragNote(y) {
    const { raw, track } = drag.note;
    if (!parts().some(p => p.track === track && p.sel.some(n => same(n, raw)))) {
      plain(); choose([{ track, raw }]);
      const e = layout.find(e => trackOf(view.voices[e.voice], e.layer) === track && e.notes.some(n => same(n.raw, raw)));
      if (e) { S.caret = { voice: e.voice, t: e.a }; S.layer = e.layer; }
    }
    const { top, bottom } = layout[0].staff;
    const steps = drag.note.canceled ? 0 : Math.round((drag.y - y) / ((bottom - top) / 8));
    if (steps !== (drag.note.steps || 0) && !drag.note.canceled) hearMoved(steps);
    drag.note.steps = steps;
    draw();
  }

  // Draws the notes being dragged where they would go.
  function drawMove() {
    const steps = drag && drag.note ? drag.note.steps : 0, chosen = parts();
    if (!steps) return;
    el("stage").classList.add("moving");
    for (const e of layout) {
      const v = view.voices[e.voice], track = trackOf(v, e.layer), sel = chosen.find(p => p.track === track)?.sel || [];
      const gap = (e.staff.bottom - e.staff.top) / 4, stem = e.svg.querySelector(".abcjs-stem") ? stemOf(e) : "";
      for (const n of e.notes) if (sel.some(s => same(s, n.raw))) {
        const old = stepOf(n.p, n.raw[8]), pitch = pitchAt(old + steps, null), step = pitch < 0 || pitch > 127 ? old : old + steps;
        const own = lengthOf(e.b - e.a), flag = e.svg.querySelector('[data-name^="flags."]');
        let ticks = own.ticks;
        while (stem && !flag && ticks < 960) ticks *= 2; // it hangs from a beam
        const d = document.createElement("div");
        d.className = "ghost moved" + COLORS[Math.min(e.layer, 3)];
        drawNote(d, shapeOfNote(step + 7 * v.octave, v.clef, ticks, null, stem), (e.left + e.right) / 2, (e.staff.top + e.staff.bottom) / 2, gap, false);
        el("overlay").append(d);
      }
    }
  }

  function dragged(event) {
    if (!drag) return;
    if (drag.roll) return pullRoll(event);
    const o = el("stage").getBoundingClientRect(), x = event.clientX - o.left, y = event.clientY - o.top;
    if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) < 5) return;
    drag.moved = true; pressed = null;
    if (drag.note) { event.preventDefault(); return dragNote(y); }
    plain();
    const page = el("desk"); // keep going past the window's edge
    if (event.clientX > page.clientWidth - 40) scrollDesk(24, 0);
    else if (event.clientX < 40) scrollDesk(-24, 0);
    event.preventDefault();
    const box = { left: Math.min(x, drag.x), right: Math.max(x, drag.x), top: Math.min(y, drag.y), bottom: Math.max(y, drag.y) };
    const hits = [];
    for (const e of layout) for (const n of e.notes) {
      const cx = (e.left + e.right) / 2, cy = yOf(e, stepOf(n.p, n.raw[8]));
      if (cx >= box.left && cx <= box.right && cy >= box.top && cy <= box.bottom) hits.push({ v: view.voices[e.voice], n, e, d: Math.abs(cy - drag.y) });
    }
    if (hits.length) {
      const part = drag.kept.length ? view.voices.find(v => v.tracks.includes(drag.kept[0].track)).part : hits.reduce((a, b) => b.d < a.d ? b : a).v.part;
      const own = hits.filter(h => h.v.part === part);
      choose(own.map(h => ({ track: trackOf(h.v, h.e.layer), raw: h.n.raw })), drag.kept);
      if (own.length) S.caret = { voice: own[0].e.voice, t: own[0].e.a };
    } else choose([], drag.kept);
    draw();
    const d = document.createElement("div");
    d.className = "box";
    Object.assign(d.style, { left: box.left + "px", top: box.top + "px", width: box.right - box.left + "px", height: box.bottom - box.top + "px" });
    el("overlay").append(d);
  }

  function released(event) {
    if (drag && drag.roll) return dropRoll();
    const done = drag, moved = done && done.moved, opened = first;
    drag = null; first = false;
    // Turning editing on drew the page again under the pointer, and a browser sends no
    // click when what was pressed is gone, so this press is finished here.
    if (!moved && pressed) click(event);
    if (!moved && !opened) return;
    skipClick = true; setTimeout(() => skipClick = false, 0);
    if (!moved) return;
    if (done.note && done.note.steps) move("step", done.note.steps, true); else draw();
  }
  let skipClick = false, first = false; // first: this press turned editing on

  function click(event) {
    if (!S.on || skipClick || rolling()) return;
    refresh();
    const at = pressed ? pressed.at : S.input ? locate(event) : aim(event);
    pressed = null; typing = false;
    message("");
    if (at && at.bar !== undefined) { selectBar(at.e.voice, at.bar, event.shiftKey); return draw(); }
    const before = parts();
    plain();
    if (!at) { S.sel = []; return draw(); }
    if (at.mark) {
      S.mark = at.mark.id; S.sel = []; S.track = trackOf(view.voices[at.mark.voice], at.mark.sign.layer);
      S.caret = { voice: at.mark.voice, t: at.mark.sign.on };
      return draw();
    }
    const v = view.voices[at.e.voice];
    fitLayer(v);
    const i = trackOf(v, at.hit ? at.e.layer : S.layer);
    if (at.hit) {
      if (adds(event) && before.length) {
        const own = before.find(p => p.track === i), on = own && own.sel.some(n => same(n, at.hit));
        if (on) own.sel = own.sel.filter(n => !same(n, at.hit));
        choose(on ? [] : [{ track: i, raw: at.hit }], before.filter(p => p.sel.length));
        S.caret = { voice: at.e.voice, t: at.e.a }; S.layer = at.e.layer;
        return draw();
      }
      if (S.track !== i) S.sel = [];
      S.track = i;
      if (event.shiftKey && S.sel.length) {
        const ts = [...S.sel.map(n => n[0]), at.hit[0]], lo = Math.min(...ts), hi = Math.max(...ts);
        S.sel = tracks[i].filter(n => n[0] >= lo && n[0] <= hi);
      } else S.sel = [at.hit];
      S.caret = { voice: at.e.voice, t: at.e.a };
      S.layer = at.e.layer;
      draw();
      if (draft && i === draft.i && S.sel.length === 1) Listen.look(at.hit); // what else it may have been
      return;
    }
    S.caret = { voice: at.e.voice, t: at.t };
    const { pitch, written, under } = landing(at);
    if (under) {
      S.track = i; S.sel = [under.notes[0].raw];
      insert(pitch, true, written);
    } else insert(pitch, false, written);
  }

  function step(dir) {
    if (!view) return;
    plain();
    if (S.input && S.caret) { S.caret.t = Math.max(0, S.caret.t + dir * length()); S.sel = []; return draw(); }
    const v = voice() || view.voices[0];
    // Stay in the current voice, and take what there is where it has nothing.
    const mine = v.notes.filter(n => n.layer === S.layer), own = mine.length === v.notes.length ? mine
      : v.notes.filter(n => n.layer === S.layer || !mine.some(o => o.on < n.off && o.off > n.on));
    const ons = [...new Set(own.map(n => n.on))];
    const cur = S.caret ? S.caret.t : -1;
    const t = dir > 0 ? ons.find(o => o > cur) : ons.reverse().find(o => o < cur);
    if (t === undefined) return;
    S.caret = { voice: view.voices.indexOf(v), t };
    choose(own.filter(n => n.on === t).map(n => ({ track: trackOf(v, n.layer), raw: n.raw })));
    draw();
    const mark = el("paper").querySelector(".chosen");
    if (mark) reveal(mark);
  }

  // ---- Drawing and controls ----

  const COLORS = ["", " second", " third", " fourth"]; // of the voices

  // Colors selected notes: their heads, and the stem and the rest once the whole chord is.
  function color(e, notes, paint = part => tint(part, e.layer)) {
    const top = el("stage").getBoundingClientRect().top, heads = [...e.svg.querySelectorAll(".abcjs-notehead")]
      .map(part => { const r = part.getBoundingClientRect(); return { part, y: (r.top + r.bottom) / 2 - top }; });
    if (!heads.length) return;
    const parts = notes.map(n => { const y = yOf(e, stepOf(n.p, n.raw[8])); return heads.reduce((a, b) => Math.abs(b.y - y) < Math.abs(a.y - y) ? b : a).part; });
    if (notes.length === e.notes.length) parts.push(...e.svg.querySelectorAll('.abcjs-stem, [data-name^="flags."], [data-name^="accidentals."], [data-name="dots.dot"]'));
    for (const part of parts) paint(part);
  }
  const tint = (part, layer) => part.classList.add("chosen", ...COLORS[Math.min(layer, 3)].split(" ").filter(Boolean));

  function draw() {
    if (document.body.classList.contains("board")) return buttons(); // nothing can be measured behind the board of ideas
    fitCaret();
    const over = el("overlay");
    over.innerHTML = "";
    hidePointer(false);
    el("paper").querySelectorAll(".picked, .chosen, .drafted").forEach(e => e.classList.remove("picked", "chosen", "drafted", "second", "third", "fourth"));
    el("stage").className = S.on ? "editing" + (S.input ? " input" : "") : "";
    refresh();
    if (S.mark && !picked()) S.mark = null; // it was removed in Instrument X
    buttons();
    document.dispatchEvent(new Event("selection"));
    if (!view) return;
    const put = (cls, css) => { const d = document.createElement("div"); d.className = cls; Object.assign(d.style, css); over.append(d); return d; };
    const box = (cls, top, low, from, to) => { for (const system of new Set(layout.map(e => e.system))) {
      const row = layout.filter(e => e.system === system && e.voice >= top && e.voice <= low);
      if (!row.length) continue;
      const staff = row.reduce((a, e) => e.staff.top < a.top ? e.staff : a, row[0].staff), bottom = Math.max(...row.map(e => e.staff.bottom));
      const ms = row.map(e => e.measure), first = Math.min(...ms);
      const a = Math.max(from, first) - first, b = Math.min(to, Math.max(...ms)) - first;
      if (a > b) continue;
      const left = a ? staff.bars[a - 1] : staff.left, right = staff.bars[b] || staff.right, pad = (staff.bottom - staff.top) * 0.4;
      put(cls, { left: left + "px", width: right - left + "px", top: staff.top - pad + "px", height: bottom - staff.top + 2 * pad + "px" });
    } };
    const marked = new Set(); // bars that several changes touched are marked once
    for (const c of changes.slice().reverse()) for (const { track, bars } of c.where) view.voices.forEach((v, k) => {
      if (!v.tracks.includes(track)) return;
      const fresh = bars.filter(b => !marked.has(k + "|" + b) && marked.add(k + "|" + b));
      for (let i = 0, j; i < fresh.length; i = j) { for (j = i + 1; fresh[j] === fresh[j - 1] + 1;) j++; box("claude" + (c === changes[changes.length - 1] ? " last" : ""), k, k, fresh[i], fresh[j - 1]); }
    });
    if (draft) {
      const own = draftSpots(), bar = t => view.measures.findIndex(m => t < m.end), ons = own.map(o => o.raw);
      view.voices.forEach((v, k) => { if (ons.length && v.tracks.includes(draft.i) && layout.some(e => e.voice === k && e.notes.some(n => ons.some(o => same(o, n.raw)))))
        box("draft", k, k, bar(Math.min(...ons.map(n => n[0]))), bar(Math.max(...ons.map(n => n[1])) - 1)); });
      for (const e of layout) if (trackOf(view.voices[e.voice], e.layer) === draft.i) {
        const on = e.notes.filter(n => !draft.rest.some(o => same(o, n.raw)));
        if (on.length) color(e, on, part => part.classList.add("drafted"));
      }
      for (const b of beams) if (b.joins.length && b.joins.every(e => trackOf(view.voices[e.voice], e.layer) === draft.i && e.notes.every(n => !draft.rest.some(o => same(o, n.raw))))) b.part.classList.add("drafted");
    }
    document.dispatchEvent(new Event("drawn"));
    if (!S.on) return;
    if (S.bar) box("box bar", S.bar.voice, S.bar.last, S.bar.from, S.bar.to);
    const chosen = parts(), pieces = marks.filter(m => m.id === S.mark);
    pieces.forEach(m => m.part && m.part.classList.add("picked"));
    if (pieces.length && !/slur|tie|hairpin|shape/.test(pieces[0].sign.kind)) {
      const edge = (side, pick) => pick(...pieces.map(m => m.box[side])), left = edge("left", Math.min) - 3, top = edge("top", Math.min) - 3;
      put("box", { left: left + "px", top: top + "px", width: edge("right", Math.max) + 3 - left + "px", height: edge("bottom", Math.max) + 3 - top + "px" });
    }
    const whole = new Set();
    for (const e of layout) {
      const on = e.notes.filter(n => chosen.some(p => p.track === trackOf(view.voices[e.voice], e.layer) && p.sel.some(s => same(s, n.raw))));
      if (on.length) color(e, on);
      if (on.length && on.length === e.notes.length) whole.add(e);
    }
    // A beam follows the notes it joins, once all of them are selected.
    for (const b of beams) if (b.joins.length && b.joins.every(e => whole.has(e))) tint(b.part, b.joins[0].layer);
    if (S.input && S.caret && (!rolling() || typing)) {
      const row = line(S.caret.voice);
      const e = row.find(x => x.a <= S.caret.t && S.caret.t < x.b) || row[row.length - 1];
      if (!e) return;
      const h = e.staff.bottom - e.staff.top, inRoll = rolling() && rolled && rolled.bar === e.measure && rollStaves(rolled.voice).includes(S.caret.voice);
      const x = inRoll ? rollX(e.staff, e.measure, S.caret.t) - 1 : spotOf(S.caret.t, e.staff, e.measure) - h * 0.17 - 4;
      const d = put("caret" + COLORS[Math.min(S.layer, 3)], { left: x + "px", top: e.staff.top - 14 + "px", height: e.staff.bottom - e.staff.top + 28 + "px" });
      reveal(d);
    }
    preview();
    drawMove();
  }

  // ---- The note about to be written ----

  // Note input shows it faintly under the pointer, just as a click would write it. While
  // typing, the pitch isn't known yet, so a tag on the caret shows the rest: its length and accidental.
  let pointer = null, typing = false;
  const shapes = new Map(); // as abcjs draws them, with the middle of the staff at 0 and its lines 1 apart

  function shapeOfNote(step, clef, ticks, sign, stem) {
    const id = [step, clef, ticks, sign, stem].join();
    if (shapes.has(id)) return shapes.get(id);
    const div = document.createElement("div"), octave = Math.floor(step / 7), letter = LETTERS[((step % 7) + 7) % 7];
    div.style.cssText = "position:absolute;visibility:hidden;width:900px";
    document.body.append(div);
    const name = { "-1": "_", 0: "=", 1: "^" }[sign] || "";
    const text = name + (octave > 4 ? letter.toLowerCase() + "'".repeat(octave - 5) : letter + ",".repeat(4 - octave)) + ticks / 60;
    ABCJS.renderAbc(div, `X:1\nL:1/64\nM:none\nK:C clef=${clef}\n${text}|`, { add_classes: true, afterParsing: tune => {
      if (stem) tune.lines[0].staff[0].voices[0].unshift({ el_type: "stem", direction: stem });
      return tune;
    } });
    const staff = div.querySelector(".abcjs-staff").getBBox(), note = div.querySelector(".abcjs-note"), head = note.querySelector(".abcjs-notehead").getBBox();
    const gap = staff.height / 4, x = head.x + head.width / 2, y = staff.y + staff.height / 2, box = note.getBBox();
    const bare = [...note.querySelectorAll('path:not(.abcjs-stem, [data-name^="flags."])')].map(p => p.getAttribute("d"));
    const shape = { bare, width: head.width / gap, parts: [...note.querySelectorAll("path")].map(p => p.getAttribute("d")), move: `scale(${1 / gap}) translate(${-x} ${-y})`,
      head: (head.y + head.height / 2 - y) / gap, left: (box.x - x) / gap, right: (box.x + box.width - x) / gap, top: (box.y - y) / gap, bottom: (box.y + box.height - y) / gap };
    div.remove();
    shapes.set(id, shape);
    return shape;
  }

  // x and y are where the middle of the notehead and of the staff go.
  function drawNote(parent, shape, x, y, gap, triplet) {
    const make = (tag, attributes, into) => {
      const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
      for (const k in attributes) e.setAttribute(k, attributes[k]);
      into.append(e);
      return e;
    };
    const svg = make("svg", {}, parent), g = make("g", { transform: `translate(${x} ${y}) scale(${gap}) ${shape.move}` }, svg);
    for (const d of shape.parts) make("path", { d }, g);
    if (!triplet) return;
    const up = shape.head - shape.top > shape.bottom - shape.head; // the number goes beyond the stem
    make("text", { x, y: y + gap * (up ? shape.top - 0.6 : shape.bottom + 1.9), "font-size": gap * 1.9, "text-anchor": "middle" }, svg).textContent = "3";
  }

  // The mouse pointer would cover the coming note, so the note stands in for it.
  const hidePointer = on => document.querySelector("main").classList.toggle("aiming", on);

  function preview() {
    const over = el("overlay"), stage = el("stage"), color = layer => COLORS[Math.min(layer, 3)];
    over.querySelectorAll(".ghost:not(.moved), .next").forEach(e => e.remove());
    stage.classList.remove("taken"); hidePointer(false);
    drawRoll();
    if (!S.on || !S.input || !view || !view.visual || drag && drag.moved) return;
    if (rolling() && !typing) return;
    const ticks = S.base * (S.dot ? 1.5 : 1);
    if (pointer && !typing) {
      const at = locate(pointer), to = landing(at);
      if (at && at.hit) stage.classList.add("taken"); // a click selects that note
      if (!to || to.pitch < 0 || to.pitch > 127) return;
      const v = staffFor(to.v, to.pitch), k = view.voices.indexOf(v);
      const e = v === to.v ? at.e : layout.find(e => e.system === at.e.system && e.voice === k);
      if (!e) return;
      const { top, bottom } = e.staff, gap = (bottom - top) / 4, slots = v.data.slots, place = slots.indexOf(to.layer);
      // With two voices on the staff their stems point apart.
      const busy = v.notes.some(n => n.layer !== to.layer && view.measures[at.e.measure].start < n.off && n.on < view.measures[at.e.measure].end);
      const stem = to.under ? to.under.svg.querySelector(".abcjs-stem") && stemOf(to.under) : busy ? (place < 0 ? slots.length : place) % 2 ? "down" : "up" : "";
      let x = to.under ? (to.under.left + to.under.right) / 2 : spotOf(at.t, at.e.staff, at.e.measure);
      const own = to.under && lengthOf(to.under.b - to.under.a);
      const sign = Score.signOf(v, view.measures, view.key, { t: at.t, layer: to.layer, letter: LETTERS[((at.step % 7) + 7) % 7], octave: Math.floor(at.step / 7), alter: to.written });
      let shape = shapeOfNote(at.step + 7 * v.octave, v.clef, own ? own.ticks : ticks, sign ? to.written : null, stem || "");
      // A second shares the stem, with one head on each side of it.
      const side = stem === "down" ? -1 : 1;
      if (to.under && v === to.v && to.under.notes.some(n => at.step - stepOf(n.p, n.raw[8]) === side)) {
        x += side * shape.width * gap * 0.95;
        shape = { ...shape, parts: shape.bare };
      }
      const d = document.createElement("div");
      d.className = "ghost" + color(to.layer);
      drawNote(d, shape, x, (top + bottom) / 2, gap, own ? own.triplet : S.trip);
      over.append(d);
      hidePointer(true);
      return;
    }
    const caret = over.querySelector(".caret"), e = caret && layout.find(e => e.voice === S.caret.voice);
    if (!e) return;
    const gap = (e.staff.bottom - e.staff.top) / 4 * 0.8, shape = shapeOfNote(34, "treble", ticks, S.acc, "up"), pad = gap * 0.7;
    const d = document.createElement("div"), top = shape.top - (S.trip ? 2.2 : 0), height = (shape.bottom - top) * gap + 2 * pad;
    d.className = "next" + color(S.layer);
    Object.assign(d.style, { left: caret.style.left, top: parseFloat(caret.style.top) - height + "px", width: (shape.right - shape.left) * gap + 2 * pad + "px", height: height + "px" });
    drawNote(d, shape, pad - shape.left * gap, pad - top * gap, gap, S.trip);
    over.append(d);
  }

  // ---- Piano roll ----

  // During input with S.roll, the bar under the pointer shows its notes as bars, as long as
  // they sound. They stay on the staff, and the bar keeps its width, so nothing else moves.
  // rollPlan says what the pointer would change; it is both what is shown and what is done.
  const rolling = () => S.on && S.input && S.roll;
  let rolled = null, hidden = ""; // the bar: { voice, bar }

  // Both staves of a grand staff open together, as a pitch decides between them.
  const rollStaves = k => { const v = view.voices[k]; return v.staves < 2 || v.spread ? [k] : view.voices.map((x, i) => i).filter(i => view.voices[i].part === v.part); };
  const rollStaff = (k, bar) => layout.find(e => e.voice === k && e.measure === bar)?.staff;

  // Where a bar's time begins and ends. In between, time runs evenly.
  function rollEdges(staff, bar) {
    const k = bar - staff.first, h = staff.bottom - staff.top, left = k ? staff.bars[k - 1] : staff.left, right = staff.bars[k] || staff.right;
    return [Math.max(left, ...(staff.heads || []).filter(x => x > left && x < right).map(x => x + h * 0.25)), right];
  }
  function rollX(staff, bar, t) {
    const [a, b] = rollEdges(staff, bar), m = view.measures[bar];
    return a + (b - a) * (t - m.start) / (m.end - m.start);
  }
  // The finest step: the shortest note shown, the chosen length if that is shorter, or a triplet of it.
  const rollStep = () => S.trip ? Math.min(480, S.base) * 2 / 3 : Math.min(+el("grid").value, S.base);

  // The staff, bar, pitch and time at a point in the window.
  function rollAt(event) {
    const o = el("stage").getBoundingClientRect(), x = event.clientX - o.left, y = event.clientY - o.top;
    let near = null, best = Infinity;
    for (const e of layout) {
      const d = Math.max(e.staff.top - y, y - e.staff.bottom, 0);
      if (d < best) { best = d; near = e; }
    }
    if (!near || best > (near.staff.bottom - near.staff.top) * 1.5) return null;
    const { staff, voice } = near, bar = barOn(staff, x), m = view.measures[bar], [a, b] = rollEdges(staff, bar);
    const t = m.start + Math.max(0, Math.min(1, (x - a) / (b - a))) * (m.end - m.start);
    return { x, y, staff, voice, bar, m, t, step: lowest(view.voices[voice]) + Math.round((staff.bottom - y) / ((staff.bottom - staff.top) / 8)) };
  }

  // The bars open now. While dragging, a note may run on into the next ones.
  function rollBars() {
    const to = drag && drag.roll && drag.at ? drag.at.bar : rolled.bar, out = [];
    for (let b = Math.min(rolled.bar, to); b <= Math.max(rolled.bar, to); b++) if (rollStaff(rolled.voice, b) === rollStaff(rolled.voice, rolled.bar)) out.push(b);
    return out;
  }

  // What the pointer would change, as { ops, made }. Nothing is erased, except where the same pitch
  // would sound twice at once in a track. to is null for a note that goes.
  function rollPlan() {
    const ops = [], made = [];
    if (drag && drag.roll) {
      const { kind, raw, layer, v } = drag.roll;
      if (drag.canceled || !drag.at) return { ops, made };
      const { t, m } = drag.at, unit = rollStep(), snap = (x, by = Math.round) => m.start + by((x - m.start) / unit + (by === Math.floor ? 1e-6 : 0)) * unit;
      if (kind === "draw") {
        const from = drag.roll.t, to = drag.moved ? Math.max(from + unit, Math.min(snap(t, Math.floor) + unit, m.end)) : from + length();
        ops.push(rollNote(v, layer, from, to, drag.roll.pitch, drag.roll.written));
      } else if (drag.moved) {
        const by = kind === "body" ? Math.round((t - drag.roll.t) / unit) * unit : snap(t) - raw[kind === "start" ? 0 : 1];
        const all = parts().flatMap(p => p.sel.map(n => ({ track: p.track, n })));
        const least = kind === "end" ? by : Math.max(by, -Math.min(...all.map(o => o.n[0]))); // not before the beginning
        for (const { track, n } of all) {
          const to = n.slice(), short = Math.min(unit, n[1] - n[0]);
          if (kind !== "end") to[0] = kind === "body" ? n[0] + least : Math.min(n[0] + least, n[1] - short);
          if (kind !== "start") to[1] = kind === "body" ? n[1] + least : Math.max(n[1] + by, n[0] + short);
          if (kind === "body" && drag.steps) {
            const pitch = pitchAt(stepOf(n[2], n[8]) + drag.steps, null);
            if (pitch >= 0 && pitch <= 127) { to[2] = pitch; to[8] = null; }
          }
          if (to.slice(0, 3).some((x, k) => x !== n[k])) ops.push({ track, from: n, to });
        }
      }
    } else if (pointer && !typing) {
      const at = rollAt(pointer);
      if (at && !rollHit(at)) { const to = rollStart(at); if (to) ops.push(rollNote(to.v, to.layer, to.t, to.t + length(), to.pitch, to.written)); }
    }
    made.push(...ops);
    for (const track of new Set(made.map(o => o.track))) {
      const own = made.filter(o => o.track === track);
      for (const n of tracks[track]) {
        if (own.some(o => o.from && same(o.from, n))) continue;
        const over = own.map(o => o.to).filter(x => x[2] === n[2] && x[0] < n[1] && x[1] > n[0]);
        if (!over.length) continue;
        const cut = Math.min(...over.map(x => x[0]));
        ops.push({ track, from: n, to: cut > n[0] ? [n[0], cut, ...n.slice(2)] : null });
      }
      // A voice can't hold notes that overlap in another rhythm, so let the page find them a voice.
      const v = view.voices.find(v => v.tracks.includes(track)), others = view.voices.filter(x => x.part === v.part).flatMap(x => x.notes);
      for (const o of own) if (o.to[9]) {
        const clash = others.some(q => trackOf(v, q.layer) === track && inTrack(v, q.layer) === o.to[9] && !ops.some(p => p.track === track && p.from && same(p.from, q.raw))
          && q.raw[0] < o.to[1] && q.raw[1] > o.to[0] && (v.most > 2 || q.raw[0] !== o.to[0] || q.raw[1] !== o.to[1]));
        if (!clash) continue;
        o.to = [...o.to]; o.to[9] = null;
        if (!o.from && v.most === 2) o.layer += (o.layer < v.tracks.length ? 1 : -1) * v.tracks.length; // most likely
      }
    }
    return { ops, made };
  }

  // What a press on an empty place starts, or null outside the range of pitches.
  function rollStart(at) {
    const own = view.voices[at.voice], unit = rollStep(), pitch = pitchAt(at.step, S.acc);
    if (pitch < 0 || pitch > 127) return null;
    const v = staffFor(own, pitch), cells = Math.ceil((at.m.end - at.m.start) / unit - 1e-6);
    return { v, layer: holds(own, S.layer) ? S.layer : own.data.slots[0], pitch, written: writtenAs(LETTERS[((at.step % 7) + 7) % 7]),
      t: at.m.start + Math.min(cells - 1, Math.floor((at.t - at.m.start) / unit + 1e-6)) * unit };
  }
  function rollNote(v, layer, from, to, pitch, written) {
    const track = trackOf(v, layer), before = v.notes.filter(n => n.on < from && trackOf(v, n.layer) === track).pop(); // as loud as the one before it
    return { track, layer, from: null, to: [from, to, pitch, "", [], -1, before ? before.raw[6] : null, null, written, inTrack(v, layer)] };
  }

  // The notes of the open bars, with where each goes: several boxes if it runs over a barline.
  function rollNotes(bars, { ops, made }) {
    const out = [], first = view.measures[bars[0]].start, end = view.measures[bars[bars.length - 1]].end;
    const add = (v, layer, raw, source, track) => {
      if (raw[0] >= end || raw[1] <= first) return;
      const s = Score.spell(raw[2], view.key, raw[8]), k = view.voices.indexOf(v), staff = rollStaff(k, bars[0]);
      if (!staff) return;
      const step = s.octave * 7 + LETTERS.indexOf(s.letter), gap = (staff.bottom - staff.top) / 4;
      const pieces = bars.map(b => [b, view.measures[b]]).filter(([, m]) => raw[0] < m.end && raw[1] > m.start)
        .map(([b, m]) => ({ x0: rollX(staff, b, Math.max(raw[0], m.start)), x1: rollX(staff, b, Math.min(raw[1], m.end)) }));
      out.push({ raw, source, track, layer, v, staff, gap, step, pieces, y: staff.bottom - (step - lowest(v)) * gap / 2, h: gap * 0.94,
        sign: s.alter === Score.keyAlter(s.letter, view.key) ? "" : { "-2": "𝄫", "-1": "♭", 0: "♮", 1: "♯", 2: "𝄪" }[s.alter],
        begins: raw[0] >= first, ends: raw[1] <= end });
    };
    for (const k of rollStaves(rolled.voice)) {
      const v = view.voices[k];
      for (const q of v.notes) {
        const track = trackOf(v, q.layer), op = ops.find(o => o.track === track && o.from && same(o.from, q.raw));
        if (op ? !op.to : q.on >= end || q.off <= first) continue;
        const raw = op ? op.to : q.raw;
        add(made.includes(op) ? staffFor(v, raw[2]) : v, q.layer, raw, q.raw, track);
      }
    }
    for (const o of ops) if (!o.from) { add(staffFor(view.voices[rolled.voice], o.to[2]), o.layer, o.to, null, o.track); }
    // Notes a step apart, or on the same line, such as F and F sharp, are made thinner to fit.
    for (const a of out) {
      const beside = out.filter(b => b !== a && b.staff === a.staff && b.raw[0] < a.raw[1] && b.raw[1] > a.raw[0] && Math.abs(b.step - a.step) < 2);
      if (beside.length) a.h = a.gap * 0.46;
      const level = beside.filter(b => b.step === a.step);
      if (level.length) a.lift = level.some(b => b.raw[2] > a.raw[2] || b.raw[2] === a.raw[2] && b.layer < a.layer) ? 0.25 : -0.25;
    }
    for (const a of out) if (a.lift) a.y += a.lift * a.gap;
    return out;
  }

  // The note at a point, and which part of it: its start, its end or its body.
  function rollHit(at) {
    if (!rolled || at.bar !== rolled.bar || !rollStaves(rolled.voice).includes(at.voice)) return null;
    let best = null;
    for (const n of rollNotes([at.bar], { ops: [], made: [] })) {
      const { x0, x1 } = n.pieces[0], w = x1 - x0, dx = Math.max(x0 - at.x, at.x - x1, 0), dy = Math.abs(at.y - n.y);
      // The middle of the next step is free, so that a second can be written there.
      if (dx > (n.ends && at.x > x1 ? 3 : 0) || dy > n.h * (n.h < n.gap / 2 ? 0.5 : 0.38)) continue;
      const part = n.ends && x1 - at.x < Math.min(7, w * 0.35) ? "end" : n.begins && w > 20 && at.x - x0 < Math.min(6, w * 0.25) ? "start" : "body";
      const off = dx * 10 + dy;
      if (!best || off < best.off) best = { raw: n.raw, track: n.track, layer: n.layer, part, off };
    }
    return best;
  }

  function pressRoll(event) {
    refresh(); typing = false; message("");
    pointer = { clientX: event.clientX, clientY: event.clientY };
    const at = rollAt(pointer);
    if (!at) return;
    rolled = { voice: at.voice, bar: at.bar };
    const hit = rollHit(at), before = parts(), more = event.shiftKey || adds(event);
    plain();
    if (!hit) {
      if (more) { choose([], before); return draw(); }
      const to = rollStart(at);
      if (!to) return;
      S.sel = []; S.layer = to.layer;
      drag = { x: at.x, y: at.y, moved: false, at, roll: { kind: "draw", ...to } };
      hear([[to.t, to.t, to.pitch]]);
      return draw();
    }
    const on = before.some(p => p.track === hit.track && p.sel.some(n => same(n, hit.raw)));
    if (more && on) choose([], before.map(p => p.track === hit.track ? { ...p, sel: p.sel.filter(n => !same(n, hit.raw)) } : p).filter(p => p.sel.length));
    else choose([hit], more || on ? before : []);
    S.layer = hit.layer;
    S.caret = { voice: at.voice, t: hit.raw[0] };
    if (!more) drag = { x: at.x, y: at.y, moved: false, at, steps: 0, roll: { kind: hit.part, raw: hit.raw, track: hit.track, t: at.t, alone: on } };
    draw();
  }

  function pullRoll(event) {
    event.preventDefault();
    const page = el("desk"); // keep going past the window's edge
    if (event.clientX > page.clientWidth - 40) scrollDesk(24, 0); else if (event.clientX < 40) scrollDesk(-24, 0);
    const o = el("stage").getBoundingClientRect(), staff = rollStaff(rolled.voice, rolled.bar);
    if (!drag.moved && Math.hypot(event.clientX - o.left - drag.x, event.clientY - o.top - drag.y) < 4) return;
    drag.moved = true;
    // Time is read along the staff where the drag began, however far up or down the pointer goes.
    const at = rollAt({ clientX: event.clientX, clientY: o.top + (staff.top + staff.bottom) / 2 });
    if (at) drag.at = at;
    if (drag.roll.kind === "body") {
      const steps = Math.round((drag.y - (event.clientY - o.top)) / ((staff.bottom - staff.top) / 8));
      if (steps !== drag.steps && !drag.canceled) hearMoved(steps);
      drag.steps = steps;
    }
    pointer = { clientX: event.clientX, clientY: event.clientY };
    preview();
  }

  function dropRoll() {
    const { ops, made } = rollPlan(), { kind, raw, track, alone, v } = drag.roll, moved = drag.moved, canceled = drag.canceled;
    drag = null;
    if (canceled) return draw();
    if (!ops.length) { if (alone && !moved) choose([{ track, raw }]); return draw(); } // a click on one of several takes it alone
    const was = rollStaff(rolled.voice, rolled.bar), left = was && rollX(was, rolled.bar, view.measures[rolled.bar].start);
    batch = [];
    for (const i of new Set(ops.map(o => o.track))) {
      const own = ops.filter(o => o.track === i);
      commit(i, [...tracks[i].map(n => { const o = own.find(o => o.from && same(o.from, n)); return o ? o.to : n; }).filter(Boolean), ...own.filter(o => !o.from).map(o => o.to)]);
    }
    const all = batch; batch = null;
    choose(made.map(o => ({ track: o.track, raw: o.to })));
    if (kind === "draw") { S.caret = { voice: view.voices.indexOf(v), t: made[0].to[1] }; S.acc = null; }
    if (rollStep() < +el("grid").value && S.base < +el("grid").value) Settings.change("grid", String(S.base));
    if (all.length) { undo.push(all); redo = []; send(all); }
    render();
    // More notes make a bar wider. Keep its start where it was, and the pointer in it.
    const now = rolled && rollStaff(rolled.voice, rolled.bar);
    if (now && was) el("desk").scrollLeft += rollX(now, rolled.bar, view.measures[rolled.bar].start) - left;
  }

  // Hides what is engraved in the open bars.
  function hideRolled(bars) {
    el("paper").querySelectorAll(".rolled").forEach(e => e.classList.remove("rolled"));
    if (!bars.length) return;
    const open = rollStaves(rolled.voice), first = rollStaff(rolled.voice, rolled.bar).first;
    view.voices.flatMap((v, k) => v.data.slots.map(() => k)).forEach((k, i) => {
      const voice = i + (view.over ? view.over.lines : 0);
      if (!open.includes(k)) return;
      for (const b of bars) el("paper").querySelectorAll(`.abcjs-mm${b}.abcjs-v${voice}:is(.abcjs-note, .abcjs-rest, .abcjs-beam-elem, .abcjs-triplet)`).forEach(e => e.classList.add("rolled"));
      // Ties go too, and slurs that lie within the bars.
      const line = layout.find(e => e.measure === bars[0]).system;
      for (const e of el("paper").querySelectorAll(`.abcjs-slur.abcjs-l${line}.abcjs-v${voice}`)) {
        const [, a, b] = /start-m(\d+).*end-m(\d+)/.exec(e.getAttribute("class")) || [], on = k => bars.includes(+k + first);
        if (a !== undefined && (e.matches(".abcjs-tie") ? on(a) || on(b) : on(a) && on(b))) e.classList.add("rolled");
      }
    });
  }

  function drawRoll() {
    const over = el("overlay"), stage = el("stage");
    over.querySelectorAll(".roll, .size").forEach(e => e.remove());
    stage.classList.remove("stretch", "held");
    const at = rolling() && view && view.visual && pointer && !(drag && drag.roll) ? rollAt(pointer) : null;
    if (at) rolled = { voice: at.voice, bar: at.bar };
    if (rolled && (!view || !view.voices[rolled.voice] || !rollStaff(rolled.voice, rolled.bar))) rolled = null;
    if (!rolling() || !rolled) { if (hidden) { hidden = ""; hideRolled([]); } return; }
    const bars = rollBars(), key = [rolled.voice, ...bars].join();
    // A new drawing of the score starts with everything showing.
    if (key !== hidden || !el("paper").querySelector(".rolled")) { hidden = key; hideRolled(bars); }

    const plan = rollPlan(), notes = rollNotes(bars, plan), hit = at && !typing && rollHit(at), unit = rollStep();
    if (drag && drag.roll) stage.classList.add(drag.roll.kind === "body" ? "held" : "stretch");
    else if (hit) stage.classList.add(hit.part === "body" ? "taken" : "stretch");
    const box = document.createElement("div"), svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const make = (tag, attributes, into = svg) => { const e = document.createElementNS(svg.namespaceURI, tag); for (const k in attributes) e.setAttribute(k, attributes[k]); into.append(e); return e; };
    box.className = "roll"; box.append(svg);
    for (const k of rollStaves(rolled.voice)) {
      const staff = rollStaff(k, bars[0]), gap = (staff.bottom - staff.top) / 4, own = notes.filter(n => n.staff === staff);
      const top = Math.min(staff.top - gap * 1.5, ...own.map(n => n.y - gap)), bottom = Math.max(staff.bottom + gap * 1.5, ...own.map(n => n.y + gap));
      for (const b of bars) {
        const m = view.measures[b], [x0, x1] = rollEdges(staff, b), beat = 3840 / m.den, wide = (x1 - x0) * unit / (m.end - m.start);
        make("rect", { class: "ground", x: x0, y: top, width: x1 - x0, height: bottom - top, rx: 3 });
        const lines = (by, cls) => { for (let t = m.start + by; t < m.end - 1; t += by) if (cls === "beat" || Math.abs((t - m.start) / beat - Math.round((t - m.start) / beat)) > 1e-6) { const x = rollX(staff, b, t); make("line", { class: cls, x1: x, x2: x, y1: top, y2: bottom }); } };
        if (wide >= 4) lines(unit, "cell");
        lines(beat, "beat");
      }
      for (const n of own) for (const p of n.pieces)
        for (let s = n.step < lowest(n.v) ? lowest(n.v) - 2 : lowest(n.v) + 10; n.step < lowest(n.v) ? s >= n.step : s <= n.step; s += n.step < lowest(n.v) ? -2 : 2) {
          const y = staff.bottom - (s - lowest(n.v)) * gap / 2;
          make("line", { class: "ledger", x1: p.x0 - gap * 0.3, x2: p.x1 + gap * 0.3, y1: y, y2: y });
        }
    }
    const chosen = parts();
    for (const n of notes) {
      const fresh = plan.made.some(o => o.to === n.raw), on = fresh && drag || n.source && chosen.some(p => p.track === n.track && p.sel.some(s => same(s, n.source)));
      const g = make("g", { class: (fresh && !drag ? "coming" : on ? "on" : "") + COLORS[Math.min(n.layer, 3)] }), r = n.h * 0.28;
      n.pieces.forEach((p, k) => {
        // An end that runs over a barline is a point, so it doesn't look like the end of the note.
        const a = p.x0 + 0.7, b = Math.max(a + 2, p.x1 - 0.7), t = n.y - n.h / 2, d = n.y + n.h / 2, tip = Math.min(n.h * 0.6, (b - a) / 3);
        const from = k || !n.begins, to = k < n.pieces.length - 1 || !n.ends, c = Math.min(r, (b - a) / 3);
        make("path", { class: "long", d: (from ? `M${a} ${t}L${a + tip} ${n.y}L${a} ${d}` : `M${a + c} ${t}Q${a} ${t} ${a} ${t + c}V${d - c}Q${a} ${d} ${a + c} ${d}`)
          + (to ? `H${b - tip}L${b} ${n.y}L${b - tip} ${t}Z` : `H${b - c}Q${b} ${d} ${b} ${d - c}V${t + c}Q${b} ${t} ${b - c} ${t}Z`) }, g);
      });
      if (!n.sign) continue;
      const { x0, x1 } = n.pieces[0], inside = x1 - x0 > n.gap * 1.5;
      make("text", { class: "sign", x: inside ? x0 + n.gap * 0.75 : (x0 + x1) / 2, y: inside ? n.y : n.y - n.gap * 1.25, "font-size": n.gap * 1.7, "stroke-width": n.gap * 0.3 }, g).textContent = n.sign;
    }
    over.append(box);
    if (drag && drag.roll && drag.roll.kind !== "body" && plan.made.length) {
      const o = plan.made.find(o => !o.from || same(o.from, drag.roll.raw)), n = o && notes.find(n => n.raw === o.to);
      if (n) drawSize(n, over);
    }
  }

  // While a length changes, a tag beside the note shows it in notation.
  function drawSize(n, over) {
    const gap = n.gap * 0.8, pad = gap * 0.7, list = [];
    let left = n.raw[1] - n.raw[0];
    const third = Math.abs(left / 120 - Math.round(left / 120)) > 0.02, sizes = LENGTHS.flatMap(l => third ? [l[1]] : [l[1] * 1.5, l[1]]).filter(t => t >= 120 && t <= 3840);
    while (left > 20 && list.length < 5) { const t = sizes.find(t => t * (third ? 2 / 3 : 1) <= left + 2); if (!t) break; list.push(t); left -= t * (third ? 2 / 3 : 1); }
    if (!list.length) return;
    const d = document.createElement("div"), all = list.map(t => shapeOfNote(34, "treble", t, null, "up"));
    const top = Math.min(...all.map(s => s.top)) - (third ? 2.2 : 0), low = Math.max(...all.map(s => s.bottom)) + (all.length > 1 ? 0.8 : 0), height = (low - top) * gap + 2 * pad;
    let x = pad;
    d.className = "size" + COLORS[Math.min(n.layer, 3)];
    const spots = all.map(s => { const at = x - s.left * gap; x = at + s.right * gap + gap * 0.9; drawNote(d, s, at, pad - top * gap, gap, third); return at; });
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), y = pad + (all[0].head + 0.8 - top) * gap;
    spots.slice(1).forEach((b, k) => { // ties
      const p = document.createElementNS(svg.namespaceURI, "path"), a = spots[k], mid = (a + b) / 2;
      p.setAttribute("d", `M${a} ${y}Q${mid} ${y + gap} ${b} ${y}Q${mid} ${y + gap * 0.6} ${a} ${y}`); svg.append(p);
    });
    d.append(svg);
    Object.assign(d.style, { left: n.pieces[n.pieces.length - 1].x1 + 6 + "px", top: n.y - height - n.gap + "px", width: x - gap * 0.9 + pad + "px", height: height + "px" });
    over.append(d);
  }

  // Which way a drawn note's stem goes.
  function stemOf(e) {
    const s = e.svg.querySelector(".abcjs-stem").getBoundingClientRect(), h = e.svg.querySelector(".abcjs-notehead").getBoundingClientRect();
    return (s.top + s.bottom) / 2 < (h.top + h.bottom) / 2 ? "up" : "down";
  }

  // How a length is written, as one note.
  function lengthOf(ticks) {
    for (const [, base] of LENGTHS) for (const [dot, by] of [[1, 1], [1.5, 1], [1, 2 / 3]])
      if (Math.abs(base * dot * by - ticks) < 2) return { ticks: base * dot, triplet: by < 1 };
    return { ticks: LENGTHS.find(l => l[1] <= ticks)?.[1] || 120, triplet: false };
  }

  function pointed(event) {
    const on = event.target.closest && event.target.closest("main") && !event.target.closest(".staves, .harmony");
    const was = pointer;
    pointer = on ? { clientX: event.clientX, clientY: event.clientY } : null;
    if (was && pointer && was.clientX === pointer.clientX && was.clientY === pointer.clientY) return; // the page moved, not the pointer
    if (!was && !pointer) return;
    if (!S.input) return;
    const typed = typing; typing = false; refresh();
    if (rolling() && typed) draw(); else preview(); // takes the caret away
  }

  // ---- Icons: 20x20, drawn with the current text color ----

  const icon = body => `<svg class="i" viewBox="0 0 20 20" aria-hidden="true">${body}</svg>`;
  const head = (x, y, open) => `<ellipse ${open ? "" : 'class="f"'} cx="${x}" cy="${y}" rx="3.1" ry="2.2" transform="rotate(-22 ${x} ${y})"/>`;
  const stem = '<path d="M10.5 14V3"/>';
  const flag = y => `<path d="M10.5 ${y}c.3 2.3 3.8 2.6 3.1 5.6"/>`;
  const under = mark => icon(head(10, 6) + mark);
  const ICONS = {
    input: icon(head(6, 15) + '<path d="M8.900 14V4M14.500 3v6M11.500 6h6"/>'),
    hear: icon('<path class="f" d="M3 8v4h3l4 3.500v-11L6 8z"/><path d="M12.800 7.500a3.500 3.500 0 010 5M15 5a7 7 0 010 10"/>'),
    len3840: icon('<ellipse cx="10" cy="10" rx="4.6" ry="3" stroke-width="2"/>'),
    len1920: icon(head(7.6, 15, true) + stem), len960: icon(head(7.6, 15) + stem),
    len480: icon(head(7.6, 15) + stem + flag(3)), len240: icon(head(7.6, 15) + stem + flag(3) + flag(6)),
    len120: icon(head(7.6, 15) + '<path d="M10.5 14V1"/>' + flag(1) + flag(4) + flag(7)),
    dot: icon(head(6.6, 15) + '<path d="M9.5 14V3"/><circle class="f" cx="14" cy="14.5" r=".9"/>'),
    trip: icon('<path d="M3 9V6h4M17 9V6h-4"/><text class="f" stroke="none" x="10" y="9.5" text-anchor="middle" font-size="9" font-weight="700">3</text>' +
      [4, 10, 16].map(x => `<circle class="f" cx="${x}" cy="15" r="1.5"/>`).join("")),
    tie: icon(head(4.2, 11.5) + head(13.2, 11.5) + '<path d="M6.5 10.5V2.5M15.5 10.5V2.5M4.6 15c2.6 3.4 6.8 3.4 9.4 0"/>'),
    rest: icon('<path d="M8 3l4 4.6L9.2 11l3.6 4c-3-1-4.6.6-2.6 2.6" stroke-width="1.9"/>'),
    roll: icon('<path d="M2 4.500h16M2 10h16M2 15.500h16" stroke-width=".9"/><path class="f" stroke="none" d="M3 11h5.500v3.400H3zM8.500 5.600h4v3.400h-4zM12.500 11H18v3.400h-5.500z"/>'),
    listen: icon('<rect x="7.500" y="2.500" width="5" height="9" rx="2.500"/><path d="M4.500 9.500a5.500 5.500 0 0 0 11 0M10 15v2.500M7 17.500h6"/>'),
    edit: icon('<path d="M4 16l.8-3.4L13.6 3.8l2.6 2.6-8.8 8.8L4 16z"/>'),
    del: icon('<path d="M4 6h12M8 6V4h4v2M5.500 6l.8 10h7.400l.8-10M8.500 9v4.500M11.500 9v4.500"/>'),
    all: icon('<path d="M3.500 6V3.500H6M14 3.500h2.500V6M16.500 14v2.500H14M6 16.500H3.500V14"/><path class="f" d="M7 7h6v6H7z" stroke="none"/>'),
    print: icon('<path d="M6 7V3h8v4M6 14H3.500V7.500h13V14H14M6 11.500h8V17H6z"/>'),
    export: icon('<path d="M10 12.500V3M6.500 6L10 2.800 13.500 6M6 9H4v8h12V9h-2"/>'),
    start: icon('<path d="M5 4v12"/><path class="f" d="M15.500 4.200v11.600L7.500 10z"/>'),
    up: icon('<path d="M10 16V4M5.500 8.500L10 4l4.500 4.500"/>'), down: icon('<path d="M10 4v12M5.500 11.500L10 16l4.500-4.500"/>'),
    hairCrescendo: icon('<path d="M17 5.500L3 10l14 4.500"/>'), hairDiminuendo: icon('<path d="M3 5.500L17 10 3 14.500"/>'),
    hairSwell: icon('<path d="M10 6L1.500 10l8.500 4M10 6l8.500 4-8.500 4"/>'),
    artstaccato: under('<circle class="f" cx="10" cy="14" r="1.1"/>'), arttenuto: under('<path d="M6 14h8" stroke-width="2"/>'),
    artaccent: under('<path d="M5.5 11.5l9 2.7-9 2.7"/>'),
    artslur: icon(head(5, 14) + head(15, 14) + '<path d="M4 9c3-5 9-5 12 0"/>'),
    "arttrill-major": '<span class="dyn" aria-hidden="true">tr</span>',
    arttremolo: icon('<path d="M10 2v16M6 8l8-2.5M6 11.5L14 9M6 15l8-2.5" stroke-width="1.8"/>'),
    undo: icon('<path d="M7 4L3.5 7.5 7 11M4 7.5h7.5a4.2 4.2 0 010 8.4H8"/>'),
    redo: icon('<path d="M13 4l3.5 3.5L13 11M16 7.5H8.500a4.200 4.200 0 000 8.400H12"/>'),
    playsel: icon('<path d="M4 3.500H2.500v13H4M16 3.500h1.500v13H16"/><path class="f" d="M7 5.500v9l7-4.500z"/>'),
    stop: icon('<path class="f" d="M5 5h10v10H5z"/>'),
    play: icon('<path class="f" d="M6 4.200v11.600l9.500-5.800z"/>'),
    keep: icon('<path d="M10 17H4V3h12v6M7 7h6M7 10.500h3M14.500 11.500v6M11.500 14.500h6"/>'),
    lay: icon('<path d="M3 13h14M3 16.500h14M10 2.500v7M7 6.800l3 3 3-3"/>'),
    instruments: icon('<path d="M2.500 5h10M2.500 10h7M2.500 15h7M15 9.500v7M11.500 13h7"/>'),
    help: icon('<circle cx="10" cy="10" r="7.200"/><path d="M8 8a2 2 0 113 1.700c-.700.450-1 .800-1 1.600M10 13.800v.100"/>')
  };

  // Instrument names that stay put while a panorama scrolls underneath.
  function drawNames() {
    const box = el("names");
    box.innerHTML = "";
    if (!view) return;
    view.voices.forEach((v, i) => {
      const e = v.name && layout.find(x => x.voice === i);
      if (!e) return;
      const d = document.createElement("div");
      d.textContent = v.name; d.dataset.track = v.tracks[0];
      d.style.top = (e.staff.top + e.staff.bottom) / 2 + "px";
      box.append(d);
    });
  }

  // Call after the score is redrawn or resized.
  const moved = () => { stale = true; };

  // For each line of music, where its moments lie from left to right. All staves
  // share it, so the playhead never hops between them. Whole-bar rests don't
  // count: they are drawn mid-bar.
  function lineUp() {
    const out = [];
    for (const e of [...layout, ...overhead]) {
      const s = out[e.system] || (out[e.system] = { spots: new Map(), top: Infinity, bottom: 0, first: Infinity, last: 0, staff: e.staff });
      s.top = Math.min(s.top, e.staff.top); s.bottom = Math.max(s.bottom, e.staff.bottom);
      s.first = Math.min(s.first, e.measure); s.last = Math.max(s.last, e.measure);
      const m = view.measures[e.measure];
      if (!e.notes.length && e.a === m.start && e.b >= m.end || e.notes.length && !e.notes.some(n => n.on === e.a)) continue;
      const x = (e.left + e.right) / 2;
      s.spots.set(e.a, Math.min(x, s.spots.has(e.a) ? s.spots.get(e.a) : Infinity));
    }
    for (const s of out.filter(Boolean)) {
      for (let m = s.first; m <= s.last; m++) {
        const t = view.measures[m].start, h = s.staff.bottom - s.staff.top;
        if (!s.spots.has(t)) s.spots.set(t, m > s.first ? s.staff.bars[m - s.first - 1] + h * 0.4 : s.staff.left + h * 2.4);
      }
      s.from = view.measures[s.first].start; s.to = view.measures[s.last].end;
      let x = -Infinity;
      s.line = [...s.spots].sort((a, b) => a[0] - b[0]).filter(p => p[1] > x && (x = p[1], true));
      s.line.push([s.to, Math.max(x, s.staff.right)]);
    }
    return out.filter(Boolean);
  }

  // Where a time falls on the page: a line through every staff of its system.
  function place(t) {
    const s = timeline.find(s => t >= s.from && t < s.to);
    if (!s) return null;
    let lo = 0, hi = s.line.length - 1;
    while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (s.line[mid][0] <= t) lo = mid; else hi = mid; }
    const [a, x0] = s.line[lo], [b, x1] = s.line[hi];
    const k = growth(); // while zooming, the paper is no longer as it was measured
    return { x: k * (x0 + (x1 - x0) * Math.max(0, Math.min(1, (t - a) / (b - a || 1)))), top: k * s.top - 12, bottom: k * s.bottom + 12 };
  }

  // Which of view.voices has the staff nearest to a point in the window.
  function voiceAt(clientY) {
    refresh();
    const y = clientY - el("stage").getBoundingClientRect().top, away = s => Math.max(s.top - y, y - s.bottom, 0);
    return layout.reduce((a, e) => away(e.staff) < away(a.staff) ? e : a).voice;
  }

  // The measure at a point in the window, on the nearest staff.
  // Null past the end of the music.
  function measureAt(clientX, clientY) {
    refresh();
    if (!attached || !layout.length) return null;
    const origin = el("stage").getBoundingClientRect(), x = clientX - origin.left, y = clientY - origin.top;
    const away = s => Math.max(s.top - y, y - s.bottom, 0);
    const staff = layout.reduce((a, e) => away(e.staff) < away(a.staff) ? e : a).staff;
    if (x > staff.right) return null;
    return view.measures[barOn(staff, x)];
  }

  const playFrom = t => send([{ k: "play", at: t }]);

  // Scrolls just enough to bring something into view, in either layout.
  function reveal(node) {
    const r = node.getBoundingClientRect(), page = el("desk");
    if (r.bottom > innerHeight - 20 || r.top < page.getBoundingClientRect().top + 8) scrollDesk(0, r.top - innerHeight / 2);
    if (r.left < 30 || r.right > page.clientWidth - 60) scrollDesk(r.left - page.clientWidth * 0.3, 0);
  }

  const controls = {};
  // style "big" shows an icon over its name; "text" shows the name beside it.
  function button(id, name, key, run, { label = "", style = "only", edits = true, title = "" } = {}) {
    const b = document.createElement("button");
    b.type = "button"; b.id = "b-" + id; b.className = style;
    b.title = title || (key ? `${name} (${keyName(key)})` : name);
    b.setAttribute("aria-label", name);
    b.innerHTML = (ICONS[id] || "") + label + (style === "only" ? "" : `<span>${name}</span>`);
    b.onclick = () => {
      b.blur();
      if (arranging) return;
      message("");
      if (edits && !S.on) toggle();
      if (!edits || S.on) run();
    };
    controls[id] = b;
    return b;
  }

  function group(ribbon, title, kind, ...items) {
    const g = document.createElement("div"), box = document.createElement("div"), t = document.createElement("div");
    g.className = "group"; g.setAttribute("role", "group"); g.setAttribute("aria-label", title);
    box.className = "items " + kind; box.append(...items);
    t.className = "title"; t.textContent = title;
    g.append(box, t);
    el("rib-" + ribbon).append(g);
  }

  function showTab(name) {
    document.querySelectorAll("[role=tab]").forEach(t => {
      const on = t.id === "tab-" + name;
      t.setAttribute("aria-selected", String(on)); t.tabIndex = on ? 0 : -1;
      el(t.getAttribute("aria-controls")).hidden = !on;
    });
  }

  function build() {
    const big = { style: "big" }, text = { style: "text" }, look = { style: "big", edits: false };
    const sign = s => ({ label: `<span class="sign" aria-hidden="true">${s}</span>` });
    const art = (a, options) => button("art" + a, LABELS[a] || a[0].toUpperCase() + a.slice(1), "", () => articulate(a), options);

    group("home", "Mode", "", button("edit", "Edit", "", () => { toggle(); }, look));
    group("home", "History", "", button("undo", "Undo", "Cmd+Z", () => history(undo, redo), look),
      button("redo", "Redo", "Shift+Cmd+Z", () => history(redo, undo), look));
    group("home", "Select", "", button("all", "Select all", "Cmd+A", selectAll, big), button("del", "Delete", "Delete", remove, big));
    group("home", "Score", "", button("instruments", "Instruments", "I", () => Instruments.open(), look));
    group("home", "Ideas", "", button("keep", "Keep as idea", "", () => Ideas.keepSelection(), look), button("lay", "Lay an idea", "", () => Laid.choose(), look));
    group("home", "Output", "", button("print", "Print", "", printScore, look),
      button("export", "Export", "", () => exportScore(), { ...look, title: "Save the score as MusicXML, for MuseScore, Sibelius, Dorico and other programs" }));
    group("home", "Help", "", button("help", "Shortcuts", "", () => el("help").togglePopover(), look));

    group("input", "Input", "", button("input", "Note input", "N", () => toggleInput(), big),
      button("roll", "Piano roll", "R", toggleRoll, big));
    group("input", "Record", "", button("listen", "Microphone", "M", () => Listen.toggle(), big)); // listen.js adds its settings
    group("input", "Note length", "grid icons", ...LENGTHS.map(([name, ticks, key]) => button("len" + ticks, name + " note", key, () => setLength(ticks))));
    group("input", "Rhythm", "", button("dot", "Dotted", ".", () => { S.dot = !S.dot; S.trip = false; resize(); draw(); }, big),
      button("trip", "Triplet", "T", () => { S.trip = !S.trip; S.dot = false; resize(); draw(); }, big),
      button("tie", "Tie", "L", tie, { ...big, title: "Tie notes of the same pitch, or break a tied note (L)" }),
      button("rest", "Rest", "0", () => S.input ? insert(null) : remove(), big));
    group("input", "Voice", "grid icons pairs", ...["first", "second", "third", "fourth"].map((color, k) => button("voice" + (k + 1), "Voice " + (k + 1), "Option+" + (k + 1), () => setVoice(k),
      { label: `<span class="sign ${color}" aria-hidden="true">${k + 1}</span>` })));
    group("input", "Accidentals", "", button("flat", "Flat", "-", () => accidental(-1), sign("♭")),
      button("natural", "Natural", "=", () => accidental(0), sign("♮")),
      button("sharp", "Sharp", "+", () => accidental(1), sign("♯")));
    group("input", "Move pitch", "grid", button("up", "Step up", "↑", () => move("step", 1), text),
      button("down", "Step down", "↓", () => move("step", -1), text),
      button("octup", "Octave up", "Cmd+↑", () => move("octave", 1), text),
      button("octdown", "Octave down", "Cmd+↓", () => move("octave", -1), text));

    group("notate", "Articulations", "", ...COMMON.map(a => art(a, big)));
    group("notate", "Effects", "grid three", ...EFFECTS.map(a => art(a, text)));
    group("notate", "Playing technique", "grid three", ...PLAYING.map(a => art(a, text)));
    group("notate", "Mutes", "grid three", ...MUTES.map(a => art(a, text)));
    group("notate", "Dynamics", "grid", ...["ppp", "mf", "pp", "f", "p", "ff", "mp", "fff"].map(d => button("dyn" + d, d, "", () => dynamic(d),
      { label: `<span class="dyn" aria-hidden="true">${d}</span>` })));

    group("notate", "Hairpins", "grid three", ...Object.keys(SHAPES).map(n => button("hair" + n, n, "", () => hairpin(n), text)));

    group("play", "Playback", "", button("start", "From start", "", () => send([{ k: "play", at: 0 }]), look),
      button("play", "Play", "Space", play, look),
      button("playsel", "From selection", "P", playSelection, look));
    group("play", "While writing", "", button("hear", "Hear notes", "", () => { localStorage.hear = hearing() ? "off" : "on"; buttons(); hearChosen(); }, look));

    document.querySelectorAll("[role=tab]").forEach((t, i, tabs) => {
      t.onclick = () => showTab(t.id.slice(4));
      t.onkeydown = e => {
        const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!d) return;
        e.stopPropagation(); e.preventDefault();
        const to = tabs[(i + d + tabs.length) % tabs.length];
        to.focus(); to.click();
      };
    });
    const page = document.querySelector("main");
    page.addEventListener("mousedown", startDrag);
    page.addEventListener("click", click);
    addEventListener("mousemove", dragged);
    addEventListener("mousemove", pointed);
    document.addEventListener("mouseleave", () => { pointer = null; if (S.input) preview(); });
    el("desk").addEventListener("scroll", () => { if (S.input && pointer && !typing) preview(); }, { passive: true });
    addEventListener("mouseup", released);
    addEventListener("keydown", keys);
    addEventListener("resize", () => { moved(); render(); });
  }

  function buttons() {
    const press = (id, on) => controls[id].setAttribute("aria-pressed", String(!!on));
    press("input", S.input && !S.roll); press("roll", rolling()); press("hear", hearing());
    LENGTHS.forEach(([, t]) => press("len" + t, S.base === t));
    const layers = S.input || !view ? [] : view.voices.flatMap(v => v.notes.filter(q => parts().some(p => p.track === trackOf(v, q.layer) && p.sel.some(n => same(n, q.raw)))).map(q => q.layer));
    [0, 1, 2, 3].forEach(k => press("voice" + (k + 1), layers.length ? layers.every(l => l === k) : S.layer === k));
    [2, 3].forEach(k => controls["voice" + (k + 1)].disabled = k >= choices());
    press("tie", S.mark && picked() ? picked().sign.kind === "tie" : view && parts().some(p => p.sel.some(n => tiesOf(p.track, n).length)));
    press("dot", S.dot); press("trip", S.trip);
    press("flat", S.acc === -1); press("natural", S.acc === 0); press("sharp", S.acc === 1);
    press("edit", S.on); Settings.show();
    const mark = picked(), sel = mark ? mark.sign.kind === "dynamic" ? mark.sign.first : mark.sign.notes : parts().flatMap(p => p.sel);
    Object.keys(SHAPES).forEach(n => press("hair" + n, sel.length && sel.every(x => shapeOf(x[7]) === n)));
    ALL.forEach(a => press("art" + a, sel.length && sel.every(n => n[4].includes(a))));
    const levels = meta && meta.levels || Score.LEVELS;
    Object.keys(Score.LEVELS).forEach(d => {
      press("dyn" + d, sel.length && sel.every(n => typeof n[6] === "number" && Score.levelOf(n[6], levels) === d));
      controls["dyn" + d].disabled = !(d in levels);
    });
    // Gray out what the open track's instrument doesn't support.
    const known = meta && meta.supported && view && view.ids.length === 1 && view.ids[0] === meta.current ? meta.supported : null;
    ALL.forEach(a => controls["art" + a].disabled = !!known && !known.includes(a) && !sel.some(n => n[4].includes(a)));
    controls.undo.disabled = !undo.length; controls.redo.disabled = !redo.length;
  }

  function selectAll() {
    const v = voice() || view && view.voices[0];
    if (!v) return;
    plain();
    choose([], v.tracks.map(track => ({ track, sel: tracks[track].slice() })));
    draw();
  }

  // Prints without the empty measures that editing adds at the end.
  function printScore() {
    const editing = S.on;
    if (editing) toggle();
    printPaper(() => { if (editing) toggle(); });
  }

  function setLength(t) { S.base = t; resize(); draw(); }

  function accidental(a) {
    if (!S.input && S.sel.length) {
      change(n => {
        // Sharp and flat move by a semitone; natural removes the accidental.
        const s = Score.spell(n[2], view.key, n[8]);
        const alter = a === 0 ? 0 : s.alter + a, pitch = n[2] + (a === 0 ? -s.alter : a);
        if (pitch < 0 || pitch > 127) return n;
        n[2] = pitch;
        n[8] = Math.abs(alter) <= 1 ? alter : 0;
        return n;
      });
      return hearChosen();
    }
    S.acc = S.acc === a ? null : a;
    draw();
  }

  // N and R each turn their own way of writing on, or off again.
  const toggleRoll = () => toggleInput(true);
  function toggleInput(roll = false) {
    S.input = !S.input || S.roll !== roll;
    S.roll = roll; rolled = null;
    if (S.input && hearing()) Sound.warm();
    if (S.input) { if (S.bar) S.sel = []; plain(); }
    if (S.input && !S.caret && view) S.caret = { voice: 0, t: 0 };
    draw();
  }

  function play() {
    if (pos && pos.playing) return send([{ k: "stop" }]);
    // Without a known position, Instrument X plays on from its own playhead.
    send([pos ? { k: "play", at: pos.at } : { k: "play" }]);
  }

  // The same for Claude: play (from a tick, or from the playhead), stop or move. Resolves to what went wrong, or "".
  async function control(what, at = null) {
    const problem = await rest();
    if (problem) return problem;
    if (what === "move") {
      if (!pos) return "Ravel can't see the playhead. It can only play from a bar.";
      await seek(at);
      return Math.abs(pos.at - at) < 2000 || pos.playing ? "" : el("message").textContent || "The playhead didn't move.";
    }
    const from = at ?? (pos ? pos.at : null);
    queue.push(what === "stop" ? { k: "stop" } : { k: "play", ...(from === null ? {} : { at: from }) });
    const { ok, errors, reason } = await flush();
    return !ok ? reason : errors[0] ? "Instrument X refused: " + errors[0] : "";
  }

  // Moves the playhead without starting or stopping playback. It shows at its new
  // place at once. Until the host has confirmed it, older positions are held back,
  // and of several quick moves only the last one is sent on.
  let target = null, late = null;
  const holdsPosition = msg => { if (target !== null) late = msg; return target !== null; };
  async function seek(at) {
    if (blocked()) return message(refusal({}, true));
    if (!meta.seek) return message(RESCAN);
    message("");
    const moving = target !== null, before = pos;
    target = at;
    if (pos) movePlayhead({ ...pos, at });
    if (moving) return;
    let result, sent;
    do {
      sent = target;
      try { result = await Transport.edit([{ k: "seek", at: sent }]); } catch (e) { result = { ok: false, errors: [] }; }
    } while (result.ok && !result.errors.length && sent !== target);
    const now = late;
    target = late = null;
    if (!result.ok || result.errors.length) {
      if (pos) movePlayhead(now || before);
      message(result.errors.length ? "Instrument X couldn't move the playhead: " + result.errors[0].replace(/^seek: /, "")
        : result.reason || "Instrument X didn't answer, so the playhead stayed where it was.");
    } else if (now && pos && now.playing !== pos.playing) movePlayhead({ ...pos, playing: now.playing });
  }

  // One bar back or forward. Back goes to the start of this bar first, unless the
  // playhead is there, or while playing, has only just left it.
  function seekBar(dir) {
    if (!view || !meta || !attached) return;
    if (!pos) return message("Ravel can't see the playhead yet. Show the Ravel panel in Instrument X, or click Relaunch for live updates.");
    const at = playheadAt(), near = 10, bars = view.measures;
    const bar = dir > 0 ? bars.find(m => m.start > at + near)
      : bars.findLast(m => m.start < at - (pos.playing ? Math.max(near, (m.end - m.start) / 2) : near));
    if (bar || dir < 0) seek(bar ? bar.start : 0);
  }
  const seekStart = () => { if (meta && attached) seek(0); };

  // The play button turns into a stop button while music plays.
  let sounding = false;
  function showPlaying(on) {
    if (on === sounding) return;
    sounding = on;
    const name = on ? "Stop" : "Play", b = controls.play;
    b.title = name + " (Space)"; b.setAttribute("aria-label", name);
    b.innerHTML = `${ICONS[on ? "stop" : "play"]}<span>${name}</span>`;
  }

  function playSelection() {
    const times = parts().flatMap(p => p.sel.map(n => n[0]));
    if (!times.length && !S.caret) return message("Select a note or a bar to play from first.");
    playFrom(S.bar || !times.length ? S.caret.t : Math.min(...times));
  }

  function toggle() {
    if (!S.on && !attached) return alert("A pasted score is view-only. Reload the page to go back to the live score.");
    S.on = !S.on;
    reset();
    render();
  }

  // Key and clef guesses are held still while editing, so entering a note
  // doesn't re-spell or move the rest of the page.
  function reset() {
    frozen = { clef: {}, key: null, spread: {}, groups: null };
    S.input = false; S.caret = null; S.layer = 0; S.sel = []; S.track = null; plain();
  }

  // Another project: nothing chosen or done in the last one applies to it.
  function opened() {
    queue = []; undo = []; redo = []; draft = null; settled();
    drag = pressed = null;
    reset(); moved(); draw();
  }

  // Another piece takes the place of this one for a while. Takes and returns how each was left.
  function exchange(next) {
    const was = { server, undo, redo, changes, attached, link, on: S.on, frozen };
    queue = []; drag = pressed = null;
    reset();
    ({ server, undo = [], redo = [], changes = [], attached = true, link = { allow: true }, on: S.on = false, frozen = frozen } = next);
    Editor.room = 0; moved(); news();
    return was;
  }

  // Something the page did itself, as a step to undo. "back" puts it back and returns what does it again.
  function did(back) { undo.push([{ k: "do", run: back }]); redo = []; draw(); }

  // What is selected, by track, and the bars if whole bars are.
  function selection() {
    const bars = S.bar && { from: S.bar.from, to: S.bar.to, tracks: [...new Set(view.voices.slice(S.bar.voice, S.bar.last + 1).flatMap(v => v.tracks))] };
    return { bars, notes: parts().map(p => ({ track: p.track, notes: p.sel })) };
  }

  // The tracks that a choice of clef applies to.
  function chosen() {
    const there = list => list.filter(i => meta.tracks[i]); // the page may still show a project that was closed
    if (!view) return [];
    if (new Set(view.voices.map(v => v.part)).size === 1) return there(view.ids);
    if (S.bar) return there([...new Set(view.voices.slice(S.bar.voice, S.bar.last + 1).flatMap(v => v.tracks))]);
    const on = parts().map(p => p.track);
    if (!on.length && S.track !== null) on.push(S.track);
    // Tracks that share a staff share its clef.
    return there([...new Set(view.voices.filter(v => v.tracks.some(i => on.includes(i))).flatMap(v => v.tracks))]);
  }

  // A track's staves may come or go with its clef, so let go of places on the
  // page, and keep the notes that are selected.
  function reclef(list) {
    list.forEach(i => delete frozen.clef[i]);
    frozen.groups = null;
    const on = chosen();
    S.input = false; S.caret = null; S.bar = S.mark = null;
    if (on.length && S.track === null) S.track = on[0];
  }

  function clefFor(i, notes, name) {
    if (!S.on || Score.isHorn(name || "")) return "auto"; // a horn's clefs follow its name
    if (!frozen.clef[i]) {
      const staves = Score.splitStaves(name || "", notes);
      frozen.clef[i] = staves.length > 1 ? "grand" : staves[0].clef;
    }
    return frozen.clef[i];
  }
  // Which tracks share staves, and how their voices are spread over them.
  function groupsFor(named) {
    const what = named.map(t => t.id + t.name).join("\n");
    if (!S.on) return Score.group(named);
    if (!frozen.groups || frozen.groups.what !== what) frozen.groups = { what, list: Score.group(named) };
    return frozen.groups.list;
  }
  const spreadFor = i => S.on ? frozen.spread[i] : undefined;
  function keepSpread() {
    if (S.on) for (const v of view.voices) if (!v.staff) frozen.spread[v.tracks[0]] = v.spread || undefined;
  }
  function keyFor(parts) {
    if (!S.on) return null;
    if (frozen.key === null) frozen.key = Score.detectKey(parts.flatMap(p => p.notes));
    return frozen.key;
  }
  function detach() { attached = false; if (S.on) toggle(); server = {}; }

  function keys(e) {
    // Delete means nothing to a menu or a checkbox, so there it still goes to the score.
    const erases = /^(Backspace|Delete)$/.test(e.key) && e.target.matches("select, [type=checkbox], [type=radio]");
    if (/^(SELECT|INPUT|TEXTAREA)$/.test(e.target.tagName) && !erases || arranging || document.querySelector("dialog[open], #ideas:not([hidden])")) return;
    const cmd = e.metaKey || e.ctrlKey, k = e.key;
    if (drag && drag.roll) { if (k === "Escape") { drag.canceled = true; draw(); } return e.preventDefault(); }
    if (drag && drag.note && drag.moved) { // Esc puts the note back; other keys wait
      if (k === "Escape") { drag.note.canceled = true; drag.note.steps = 0; draw(); }
      return e.preventDefault();
    }
    if (/^[iI]$/.test(k) && !cmd && !e.altKey) { e.preventDefault(); return Instruments.open(); }
    // These move the playhead, whether or not editing is on.
    const back = k === "ArrowLeft", home = k === "Home" && !cmd || cmd && e.shiftKey && back;
    if (!e.altKey && (home || cmd && !e.shiftKey && (back || k === "ArrowRight"))) {
      e.preventDefault();
      return home ? seekStart() : seekBar(back ? -1 : 1);
    }
    if (!S.on && (cmd && k.toLowerCase() !== "z" || e.altKey || !cmd && !/^[ pPmM]$/.test(k))) return;
    const digit = /^Digit(\d)$/.exec(e.code) || /^Numpad(\d)$/.exec(e.code);
    let done = true;
    if (cmd && k.toLowerCase() === "z") e.shiftKey ? history(redo, undo) : history(undo, redo);
    else if (cmd && k.toLowerCase() === "a") selectAll();
    else if (k === "ArrowUp" || k === "ArrowDown") move(cmd ? "octave" : e.shiftKey ? "semitone" : "step", k === "ArrowUp" ? 1 : -1);
    else if (!cmd && e.altKey && digit && /[1-4]/.test(digit[1])) setVoice(digit[1] - 1);
    else if (cmd || e.altKey) done = false;
    else if (k === "ArrowLeft" || k === "ArrowRight") step(k === "ArrowRight" ? 1 : -1);
    else if (k === "Escape") { if (S.input) S.input = false; else { S.sel = []; plain(); } draw(); }
    else if (k === "Backspace" || k === "Delete") remove();
    else if (k === " ") play();
    else if (/^[pP]$/.test(k)) playSelection();
    else if (k === "+") accidental(1);
    else if (k === "-") accidental(-1);
    else if (k === "=") accidental(0);
    else if (k === ".") controls.dot.onclick();
    else if (/^[nN]$/.test(k)) toggleInput();
    else if (/^[rR]$/.test(k)) toggleRoll();
    else if (/^[mM]$/.test(k)) Listen.toggle();
    else if (/^[tT]$/.test(k)) controls.trip.onclick();
    else if (/^[lL]$/.test(k)) controls.tie.onclick();
    else if (/^[a-gA-G]$/.test(k)) {
      if (!S.input) message("Press N to start note input.");
      else if (voice()) insert(letterPitch(k.toUpperCase(), e.shiftKey), e.shiftKey, writtenAs(k.toUpperCase()));
    }
    else if (digit && digit[1] === "0") controls.rest.onclick();
    else if (digit && LENGTHS.some(l => l[2] === digit[1])) setLength(LENGTHS.find(l => l[2] === digit[1])[1]);
    else done = false;
    if (done) e.preventDefault();
    // Typed notes go to the caret, wherever the pointer was left.
    if (done && !cmd && (/^([a-g]|Arrow.*)$/i.test(k) || digit && digit[1] === "0")) { typing = true; preview(); }
  }

  build();
  // For each line of music: its times, its edges and where its moments lie.
  const lines = () => { refresh(); return timeline; };
  // The same while zooming, when measuring again would take too long: what was
  // measured last, grown as much as the paper has since.
  const paperWidth = () => el("paper").getBoundingClientRect().width || 1;
  const growth = () => paperWidth() / wide;
  // One step of a zoom: the selection and all else over the score grows along with the
  // paper, by k, until the zoom settles and it is drawn again. So do the places of the names.
  function zoom(k) {
    for (const e of [...el("overlay").children, ...el("names").children]) {
      const sides = ["left", "top", "width", "height"].filter(side => e.style[side].endsWith("px"));
      for (const side of sides) e.style[side] = parseFloat(e.style[side]) * k + "px";
      if (sides.length) continue;
      e.style.transformOrigin = "0 0"; // a drawing as large as the stage
      e.style.transform = `scale(${(e.grown = (e.grown || 1) * k)})`;
    }
  }
  function grownLines() {
    const k = growth();
    return timeline.map(s => ({ ...s, top: s.top * k, bottom: s.bottom * k, line: s.line.map(([t, x]) => [t, x * k]),
      staff: { ...s.staff, left: s.staff.left * k, right: s.staff.right * k, bars: s.staff.bars.map(x => x * k) } }));
  }
  // Every staff on every line.
  const staffs = () => { refresh(); return [...new Map(layout.map(e => [e.system + "/" + e.voice, { voice: e.voice, staff: e.staff }])).values()]; };

  // Selects notes, given as { track, raw }, on behalf of something beside the score.
  function select(list) {
    if (!view) return;
    const here = list.filter(o => view.voices.some(v => v.tracks.includes(o.track)));
    if (!here.length) return;
    if (!S.on) toggle();
    if (!S.on) return;
    message(""); plain(); S.input = false;
    choose(here);
    const e = layout.find(e => trackOf(view.voices[e.voice], e.layer) === here[0].track && e.notes.some(n => same(n.raw, here[0].raw)));
    if (e) { S.caret = { voice: e.voice, t: e.a }; S.layer = e.layer; }
    draw();
    const mark = el("paper").querySelector(".chosen");
    if (mark) reveal(mark);
  }

  // Selects whole bars on every staff and brings them into view.
  // With "only", on the staves of those tracks; where others lie between them, their notes alone.
  function selectBars(from, to, only = null) {
    if (!view || from < 0 || from >= view.measures.length) return;
    if (!S.on) toggle();
    if (!S.on) return;
    message(""); S.input = false;
    to = Math.min(to, view.measures.length - 1);
    const on = view.voices.map((v, k) => k).filter(k => !only || view.voices[k].tracks.some(i => only.includes(i)));
    if (!on.length) return;
    if (on[on.length - 1] - on[0] < on.length) { selectBar(on[0], from); selectBar(on[on.length - 1], to, true); }
    else {
      const a = view.measures[from].start, b = view.measures[to].end;
      plain(); choose(only.flatMap(i => tracks[i].filter(n => n[0] >= a && n[0] < b).map(raw => ({ track: i, raw }))));
      S.caret = { voice: on[0], t: a }; fitLayer(view.voices[on[0]]);
    }
    draw();
    const box = el("overlay").querySelector(".bar") || el("paper").querySelector(".chosen");
    if (box) reveal(box);
  }

  return { exchange, tieAt, did, control, put, replacing, rest, handsFor, staffAt, spotForTake, layDraft, shiftDraft, redraft, endDraft, drafted, draftSpots, pointAt, reveal, get drafting() { return !!draft; }, room: 0, propose, takeBack, keepChanges, showChange, changes: () => changes, articulations: [...ALL, "trill"], selectBars, get on() { return S.on; }, keyName, draw, lines, grownLines, growth, paperWidth, zoom, staffs, select, goTo, selected: () => S.on ? parts() : [], linked, place, measureAt, voiceAt, playFrom, holdsPosition, showPlaying, message, moved, holdsBack, addTrack, removeTrack, renameTrack, proposeTracks, proposeDone, undo: () => history(undo, redo), redo: () => history(redo, undo), steps: () => ({ undo: undo.length, redo: redo.length }), WAITING, received, reset, opened, selection, chosen, reclef, save, blocked, outdated, RESCAN, attached: () => attached, clefFor, groupsFor, spreadFor, keepSpread, keyFor, detach, _state: S, _layout: () => layout, _marks: () => marks, _beams: () => beams, _busy: () => arranging || busy || target !== null || queue.length > 0 };
})();
