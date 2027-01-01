// Step-entry editing. Notes are arrays: [on, off, pitch, lyric, articulations, group, dynamic, shape, accidental].
// The shape is loudness in dB at the start, middle and end of the note, or null.
// The accidental is how the note was written (-1, 0 or 1), or null to follow the key.
// Every change is applied here at once, sent to Instrument X, and then replaced
// by what Instrument X actually holds.
const Editor = (() => {
  const el = id => document.getElementById(id);
  const LETTERS = "CDEFGAB", NATURAL = [0, 2, 4, 5, 7, 9, 11];
  const BOTTOM = { treble: 30, bass: 18, alto: 24, tenor: 22 }; // bottom line, diatonic steps from C0
  const LENGTHS = [["Whole", 3840, "7"], ["Half", 1920, "6"], ["Quarter", 960, "5"], ["8th", 480, "4"], ["16th", 240, "3"], ["32nd", 120, "2"]];
  const COMMON = ["Staccato", "Tenuto", "Accent", "Slur", "Trill Major", "Tremolo"];
  const EFFECTS = ["Portamento", "Harmonics", "Breath", "Scoop", "Doit", "Fall", "Stopped", "Open", "Trill Minor"];
  const PLAYING = ["Pizz.", "Arco", "C. Legno", "Bridge", "Fingerb.", "Center"];
  const MUTES = ["Con Sordino", "Senza Sordino", "Cup", "Stem", "Straight"];
  const ALL = [...COMMON, ...EFFECTS, ...PLAYING, ...MUTES];

  const S = { on: false, input: false, base: 960, dot: false, trip: false, acc: null,
    caret: null, sel: [], track: null };
  let server = {}, queue = [], busy = false, undo = [], redo = [], frozen = { clef: {}, key: null }, attached = true;
  let layout = [], link = null, drag = null, stale = true;

  const same = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
  const length = () => S.base * (S.dot ? 1.5 : 1) * (S.trip ? 2 / 3 : 1);
  const message = t => el("message").textContent = t || "";
  const has = n => S.sel.some(s => same(s, n));
  const voice = () => S.caret && view && view.voices[S.caret.voice];
  const trackOf = v => view.ids[v.part];

  // ---- Talking to Instrument X ----

  function received(msg) {
    server[msg.i] = msg.notes;
    if (busy || queue.length) return false; // keep showing local edits until confirmed
    tracks[msg.i] = msg.notes;
    return true;
  }

  const linked = msg => { link = msg; };

  async function flush() {
    if (busy || !queue.length) return;
    busy = true;
    const ops = queue; queue = [];
    let result;
    const blocked = link && !link.allow;
    if (blocked) result = { ok: false, errors: [], tracks: [] };
    else try {
      result = await Transport.edit(ops);
    } catch (e) { result = { ok: false, lost: true, errors: [], tracks: [] }; }
    busy = false;
    result.tracks.forEach(t => server[t.i] = t.notes);
    if (!result.ok) {
      queue = []; undo = []; redo = [];
      message(result.reason ? result.reason : result.lost ? "Sheet Music lost its connection, so the change was not saved."
        : blocked ? "Editing is switched off. Tick “Allow editing from page” in the Sheet Music panel in Instrument X."
        : !link ? "The Sheet Music panel in Instrument X is out of date. Choose Scripts > Rescan there, then reload this page."
        : link.clipboard === "empty" ? "macOS isn't letting Instrument X read the clipboard, which edits travel through. Allow it in System Settings > Privacy & Security > Paste from Other Apps."
        : "Instrument X didn't answer, so the change was not saved. (" + link.clipboard + ")");
    } else message(result.errors.length ? "Instrument X refused a change: " + result.errors[0] : "");
    if (queue.length) return flush();
    Object.keys(server).forEach(i => tracks[i] = server[i]);
    render();
  }

  const send = ops => { queue.push(...ops); flush(); };

  // Works out the smallest set of changes between two versions of a track, so
  // edited notes keep details the page doesn't show (dynamics, pitch curves).
  function diff(i, before, after) {
    const id = n => JSON.stringify([n.slice(0, 5), n[6], n[7], n[8]]), count = {};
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

  function apply(ops) {
    for (const o of ops) {
      const notes = tracks[o.i].slice();
      if (o.from) {
        const j = notes.findIndex(n => same(n, o.from));
        if (j < 0) continue;
        o.to ? notes[j] = o.to : notes.splice(j, 1);
      } else notes.push(o.to);
      tracks[o.i] = notes.sort((a, b) => a[0] - b[0] || a[2] - b[2]);
    }
    send(ops);
    render();
  }

  function commit(i, after) {
    const ops = diff(i, tracks[i], after);
    if (!ops.length) return render();
    undo.push(ops); redo = [];
    apply(ops);
  }

  function history(from, to) {
    const ops = from.pop();
    if (!ops) return;
    const back = invert(ops);
    to.push(back);
    S.sel = back.filter(o => o.to).map(o => o.to);
    apply(back);
  }

  // ---- Editing operations ----

  // Clears [a, b) on one staff: later notes go, earlier ones are cut short.
  function clear(notes, v, a, b, keep) {
    const gone = new Set(), cut = new Map();
    for (const q of v.notes) {
      if (keep && keep(q.raw) || q.off <= a || q.on >= b) continue;
      q.on >= a ? gone.add(q.raw) : cut.set(q.raw, a);
    }
    return notes.filter(n => !gone.has(n)).map(n => cut.has(n) ? [n[0], cut.get(n), ...n.slice(2)] : n);
  }

  // The staff a pitch belongs on (grand staves split at middle C).
  function staffFor(v, pitch) {
    if (v.staves < 2) return v;
    return view.voices.find(x => x.part === v.part && x.staff === (pitch >= 60 ? 0 : 1));
  }

  function insert(pitch, chord, written = null) {
    let v = voice();
    if (!v) return message("Click in the music to choose where to start.");
    if (pitch < 0 || pitch > 127) return;
    if (pitch !== null) v = staffFor(v, pitch);
    const i = trackOf(v), t = S.caret.t, d = length();
    S.track = i;
    if (chord && S.sel.length) {
      const base = S.sel[S.sel.length - 1];
      if (tracks[i].some(n => n[0] === base[0] && n[2] === pitch)) return;
      const note = [base[0], base[1], pitch, "", base[4].slice(), base[5], base[6], base[7], written];
      S.sel = [note];
      return commit(i, tracks[i].concat([note]));
    }
    const after = clear(tracks[i], v, t, t + d);
    S.sel = [];
    if (pitch !== null) {
      // A new note is as loud as the one before it.
      const before = v.notes.filter(n => n.on < t).pop();
      const note = [t, t + d, pitch, "", [], -1, before ? before.raw[6] : null, null, written];
      after.push(note); S.sel = [note];
    }
    S.caret = { voice: view.voices.indexOf(v), t: t + d };
    S.acc = null;
    if (S.base < +el("grid").value) el("grid").value = S.base;
    commit(i, after);
  }

  function change(fn) {
    if (!S.sel.length || S.track === null) return;
    const old = S.sel.slice(), made = [];
    const after = tracks[S.track].map(n => {
      if (!old.some(s => same(s, n))) return n;
      const m = fn(n.slice()) || n;
      made.push(m);
      return m;
    });
    S.sel = made;
    commit(S.track, after);
  }

  function move(kind, dir) {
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
  }

  function resize() {
    if (S.input || !S.sel.length || S.track === null) return;
    const d = length(), sel = S.sel.slice(), made = [];
    if (S.base < +el("grid").value) el("grid").value = S.base;
    const starts = [...new Set(tracks[S.track].map(n => n[0]))].sort((a, b) => a - b);
    const single = new Set(sel.map(n => n[0])).size === 1;
    let after = tracks[S.track];
    if (single) {
      const q = view.voices.flatMap(v => v.notes.map(n => [v, n])).find(([, n]) => same(n.raw, sel[0]));
      if (q) after = clear(after, q[0], q[1].on, q[1].on + d, n => n[0] === sel[0][0]);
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

  function articulate(name) {
    if (!S.sel.length) return message("Select one or more notes first.");
    const all = S.sel.every(n => n[4].includes(name));
    change(n => { n[4] = all ? n[4].filter(a => a !== name) : [...new Set([...n[4], name])]; return n; });
  }

  // On one note or chord, a dynamic lasts until the next marking, as on paper.
  // With several starting points selected, it applies to exactly those notes.
  function dynamic(name) {
    if (!S.sel.length) return message("Select one or more notes first.");
    const levels = meta.levels || Score.LEVELS, value = levels[name];
    const old = S.sel.slice(), at = old[0][0], targets = old.slice();
    if (old.every(n => n[0] === at)) {
      const level = n => typeof n[6] === "number" ? Score.levelOf(n[6], levels) : null;
      const was = level(old[0]);
      const staff = view.voices.find(v => view.ids[v.part] === S.track && v.notes.some(q => same(q.raw, old[0])));
      for (const q of staff ? staff.notes : []) {
        if (q.raw[0] <= at) continue;
        if (level(q.raw) !== was) break;
        targets.push(q.raw);
      }
    }
    const set = n => [...n.slice(0, 6), value, n[7], n[8]];
    S.sel = old.map(set);
    commit(S.track, tracks[S.track].map(n => targets.some(t => same(t, n)) ? set(n) : n));
  }

  const SHAPES = { Crescendo: [-12, -6, 0], Diminuendo: [0, -6, -12], Swell: [-12, 0, -12] };
  const shapeOf = s => !s ? "" : s[1] > Math.max(s[0], s[2]) + 0.5 ? "Swell" : s[1] < Math.min(s[0], s[2]) - 0.5 ? "Dip"
    : s[2] > s[0] ? "Crescendo" : "Diminuendo";

  // One note or chord: shapes the loudness inside it. Several: steps the level
  // from the first to the last, which can be given their own dynamics first.
  function hairpin(name) {
    if (!S.sel.length) return message("Select a note, or a range of notes, first.");
    const old = S.sel.slice(), ons = [...new Set(old.map(n => n[0]))].sort((a, b) => a - b);
    const on = ons[0], last = ons[ons.length - 1];
    let edit;
    if (ons.length === 1) {
      const shape = old.every(n => shapeOf(n[7]) === name) ? null : SHAPES[name];
      edit = n => n[0] === on ? [...n.slice(0, 7), shape, n[8]] : n;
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
        ? [...n.slice(0, 6), Math.round((a + (b - a) * (n[0] - on) / (last - on)) * 1000) / 1000, n[7], n[8]] : n;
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
    function wedge(voice, from, to, open0, open1, whole) {
      const all = layout.filter(e => e.voice === voice);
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
        if (whole && to >= last.b) x1 -= h * 0.25;
        const near = letters.filter(d => d.y > staff.bottom && d.y < staff.bottom + h * 2.5 && d.right > x0 - h * 0.3 && d.left < x1 + h * 0.3);
        for (const d of near) {
          if (d.left < x0 + h * 0.3) x0 = Math.max(x0, d.right + h * 0.12);
          else if (d.right > x1 - h * 0.3) x1 = Math.min(x1, d.left - h * 0.12);
        }
        const low = Math.max(...own.map(e => e.low));
        const y = near.length ? near[0].y : Math.max(staff.bottom + h * 0.8, low + h * 0.3);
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
    }

    view.voices.forEach((v, i) => {
      for (const p of v.data.hairpins) wedge(i, p.on, p.to, p.sign === "<" ? 0 : 1, p.sign === "<" ? 1 : 0, false);
      const seen = new Set();
      for (const n of v.notes) {
        if (!n.raw[7] || seen.has(n.on)) continue;
        seen.add(n.on);
        const kind = shapeOf(n.raw[7]), mid = (n.on + n.off) / 2;
        if (kind === "Crescendo") wedge(i, n.on, n.off, 0, 1, true);
        else if (kind === "Diminuendo") wedge(i, n.on, n.off, 1, 0, true);
        else {
          const ends = kind === "Dip" ? 1 : 0;
          wedge(i, n.on, mid, ends, 1 - ends, true);
          wedge(i, mid, n.off, 1 - ends, ends, true);
        }
      }
    });
  }

  function remove() {
    if (!S.sel.length) return;
    const gone = S.sel; S.sel = [];
    commit(S.track, tracks[S.track].filter(n => !gone.some(s => same(s, n))));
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
    const near = last ? stepOf(last[2], last[8]) : BOTTOM[voice().clef] + 4;
    let step = LETTERS.indexOf(letter) + 7 * Math.round((near - LETTERS.indexOf(letter)) / 7);
    if (above) while (step <= near) step += 7;
    return pitchAt(step, S.acc);
  }

  // Measures where everything was drawn, relative to the stage.
  function measure() {
    if (!stale) return;
    stale = false;
    layout = [];
    if (!view || !view.visual) return;
    const origin = el("stage").getBoundingClientRect();
    const staves = [...el("paper").querySelectorAll(".abcjs-staff")].map(s => s.getBoundingClientRect())
      .filter(r => r.width > 0).sort((a, b) => a.top - b.top)
      .map(r => ({ top: r.top - origin.top, bottom: r.bottom - origin.top, right: r.right - origin.left }));
    for (const m of view.map) {
      const found = view.visual.getElementFromChar(m.char);
      const svg = found && found.abselem && found.abselem.elemset && found.abselem.elemset[0];
      const staff = staves[m.system * view.voices.length + m.voice];
      if (!svg || !svg.getBoundingClientRect || !staff) continue;
      // Use a notehead when there is one: the whole element includes ties and marks.
      const part = svg.querySelector && svg.querySelector(".abcjs-notehead") || svg;
      const r = part.getBoundingClientRect();
      layout.push({ ...m, left: r.left - origin.left, right: r.right - origin.left, staff,
        low: svg.getBoundingClientRect().bottom - origin.top });
    }
  }

  const yOf = (e, step) => e.staff.bottom - (step - BOTTOM[view.voices[e.voice].clef]) * (e.staff.bottom - e.staff.top) / 8;

  function locate(event) {
    const origin = el("stage").getBoundingClientRect();
    const x = event.clientX - origin.left, y = event.clientY - origin.top;
    let staff = null, best = Infinity;
    for (const e of layout) {
      const d = y < e.staff.top ? e.staff.top - y : y > e.staff.bottom ? y - e.staff.bottom : 0;
      if (d < best) { best = d; staff = e.staff; }
    }
    if (!staff || best > (staff.bottom - staff.top) * 1.5) return null;
    const row = layout.filter(e => e.staff === staff).sort((a, b) => a.a - b.a);
    let k = 0;
    while (k + 1 < row.length && row[k + 1].left - 4 <= x) k++;
    const e = row[k], space = (staff.bottom - staff.top) / 8;
    const step = BOTTOM[view.voices[e.voice].clef] + Math.round((staff.bottom - y) / space);
    const onColumn = e.notes.length && x >= e.left - 5 && x <= e.right + 5;
    let hit = null;
    if (onColumn) for (const n of e.notes)
      if (Math.abs(yOf(e, stepOf(n.p, n.raw[8])) - y) <= space * 1.1) hit = n.raw;
    // Where within a long rest or note the pointer is, in steps of the current length.
    const next = row[k + 1], from = e.left, to = next ? next.left : staff.right;
    const frac = Math.max(0, Math.min(0.999, (x - from) / Math.max(1, to - from)));
    const cell = Math.min(length(), e.b - e.a);
    return { e, step, hit, onColumn, t: e.a + (onColumn ? 0 : Math.floor(frac * (e.b - e.a) / cell + 1e-6) * cell) };
  }

  // Dragging draws a box and selects the notes in it, on the track where it began.
  function startDrag(event) {
    if (event.button || !view) return;
    if (!S.on) toggle();
    if (!S.on) return;
    const o = el("stage").getBoundingClientRect();
    drag = { x: event.clientX - o.left, y: event.clientY - o.top, moved: false, add: event.shiftKey || event.metaKey, sel: S.sel.slice(), track: S.track };
  }

  function dragged(event) {
    if (!drag) return;
    const o = el("stage").getBoundingClientRect(), x = event.clientX - o.left, y = event.clientY - o.top;
    if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) < 5) return;
    drag.moved = true;
    const page = document.querySelector("main"); // keep going past the window's edge
    if (event.clientX > innerWidth - 40) page.scrollLeft += 24;
    else if (event.clientX < 40) page.scrollLeft -= 24;
    event.preventDefault();
    const box = { left: Math.min(x, drag.x), right: Math.max(x, drag.x), top: Math.min(y, drag.y), bottom: Math.max(y, drag.y) };
    const hits = [];
    for (const e of layout) for (const n of e.notes) {
      const cx = (e.left + e.right) / 2, cy = yOf(e, stepOf(n.p, n.raw[8]));
      if (cx >= box.left && cx <= box.right && cy >= box.top && cy <= box.bottom) hits.push({ i: trackOf(view.voices[e.voice]), n, e, d: Math.abs(cy - drag.y) });
    }
    if (hits.length) {
      const i = drag.add && drag.sel.length ? drag.track : hits.reduce((a, b) => b.d < a.d ? b : a).i;
      const own = hits.filter(h => h.i === i), sel = drag.add && drag.track === i ? drag.sel.slice() : [];
      for (const h of own) if (!sel.some(s => same(s, h.n.raw))) sel.push(h.n.raw);
      S.track = i; S.sel = sel.sort((a, b) => a[0] - b[0]);
      if (own.length) S.caret = { voice: own[0].e.voice, t: own[0].e.a };
    } else S.sel = drag.add ? drag.sel : [];
    draw();
    const d = document.createElement("div");
    d.className = "box";
    Object.assign(d.style, { left: box.left + "px", top: box.top + "px", width: box.right - box.left + "px", height: box.bottom - box.top + "px" });
    el("overlay").append(d);
  }

  function released() {
    if (drag && drag.moved) { draw(); skipClick = true; setTimeout(() => skipClick = false, 0); }
    drag = null;
  }
  let skipClick = false;

  function click(event) {
    if (!S.on || skipClick) return;
    const at = locate(event);
    message("");
    if (!at) { S.sel = []; return draw(); }
    const v = view.voices[at.e.voice], i = trackOf(v);
    if (at.hit) {
      if (S.track !== i) S.sel = [];
      S.track = i;
      if (event.shiftKey && S.sel.length) {
        const ts = [...S.sel.map(n => n[0]), at.hit[0]], lo = Math.min(...ts), hi = Math.max(...ts);
        S.sel = tracks[i].filter(n => n[0] >= lo && n[0] <= hi);
      } else if (event.metaKey) S.sel = has(at.hit) ? S.sel.filter(n => !same(n, at.hit)) : S.sel.concat([at.hit]);
      else S.sel = [at.hit];
      S.caret = { voice: at.e.voice, t: at.e.a };
      return draw();
    }
    S.caret = { voice: at.e.voice, t: at.t };
    if (!S.input) { S.sel = []; S.track = i; return draw(); }
    const pitch = pitchAt(at.step, S.acc), written = writtenAs(LETTERS[((at.step % 7) + 7) % 7]);
    if (at.onColumn) {
      S.track = i; S.sel = [at.e.notes[0].raw];
      insert(pitch, true, written);
    } else insert(pitch, false, written);
  }

  function step(dir) {
    if (!view) return;
    if (S.input && S.caret) { S.caret.t = Math.max(0, S.caret.t + dir * length()); S.sel = []; return draw(); }
    const v = voice() || view.voices[0];
    const ons = [...new Set(v.notes.map(n => n.on))];
    const cur = S.caret ? S.caret.t : -1;
    const t = dir > 0 ? ons.find(o => o > cur) : ons.reverse().find(o => o < cur);
    if (t === undefined) return;
    S.caret = { voice: view.voices.indexOf(v), t };
    S.track = trackOf(v);
    S.sel = v.notes.filter(n => n.on === t).map(n => n.raw);
    draw();
    const mark = el("overlay").querySelector(".head");
    if (mark) reveal(mark);
  }

  // ---- Drawing and controls ----

  function draw() {
    const over = el("overlay");
    over.innerHTML = "";
    el("stage").className = S.on ? "editing" + (S.input ? " input" : "") : "";
    buttons();
    if (stale) { measure(); drawHairpins(); drawNames(); }
    if (!S.on || !view) return;
    const put = (cls, css) => { const d = document.createElement("div"); d.className = cls; Object.assign(d.style, css); over.append(d); return d; };
    for (const e of layout) for (const n of e.notes)
      if (trackOf(view.voices[e.voice]) === S.track && has(n.raw))
        put("head", { left: (e.left + e.right) / 2 + "px", top: yOf(e, stepOf(n.p, n.raw[8])) + "px" });
    if (S.input && S.caret) {
      const row = layout.filter(e => e.voice === S.caret.voice);
      const e = row.find(x => x.a <= S.caret.t && S.caret.t < x.b) || row[row.length - 1];
      if (!e) return;
      const next = row[row.indexOf(e) + 1];
      const to = next && next.staff === e.staff ? next.left : e.staff.right;
      const x = e.left - 4 + (to - e.left) * (S.caret.t - e.a) / (e.b - e.a);
      const d = put("caret", { left: x + "px", top: e.staff.top - 14 + "px", height: e.staff.bottom - e.staff.top + 28 + "px" });
      reveal(d);
    }
  }

  // ---- Icons: 20x20, drawn with the current text color ----

  const icon = body => `<svg class="i" viewBox="0 0 20 20" aria-hidden="true">${body}</svg>`;
  const head = (x, y, open) => `<ellipse ${open ? "" : 'class="f"'} cx="${x}" cy="${y}" rx="3.1" ry="2.2" transform="rotate(-22 ${x} ${y})"/>`;
  const stem = '<path d="M10.5 14V3"/>';
  const flag = y => `<path d="M10.5 ${y}c.3 2.3 3.8 2.6 3.1 5.6"/>`;
  const under = mark => icon(head(10, 6) + mark);
  const ICONS = {
    input: icon(head(6, 15) + '<path d="M8.900 14V4M14.500 3v6M11.500 6h6"/>'),
    len3840: icon('<ellipse cx="10" cy="10" rx="4.6" ry="3" stroke-width="2"/>'),
    len1920: icon(head(7.6, 15, true) + stem), len960: icon(head(7.6, 15) + stem),
    len480: icon(head(7.6, 15) + stem + flag(3)), len240: icon(head(7.6, 15) + stem + flag(3) + flag(6)),
    len120: icon(head(7.6, 15) + '<path d="M10.5 14V1"/>' + flag(1) + flag(4) + flag(7)),
    dot: icon(head(6.6, 15) + '<path d="M9.5 14V3"/><circle class="f" cx="14" cy="14.5" r=".9"/>'),
    trip: icon('<path d="M3 9V6h4M17 9V6h-4"/><text class="f" stroke="none" x="10" y="9.5" text-anchor="middle" font-size="9" font-weight="700">3</text>' +
      [4, 10, 16].map(x => `<circle class="f" cx="${x}" cy="15" r="1.5"/>`).join("")),
    rest: icon('<path d="M8 3l4 4.6L9.2 11l3.6 4c-3-1-4.6.6-2.6 2.6" stroke-width="1.9"/>'),
    edit: icon('<path d="M4 16l.8-3.4L13.6 3.8l2.6 2.6-8.8 8.8L4 16z"/>'),
    del: icon('<path d="M4 6h12M8 6V4h4v2M5.500 6l.8 10h7.400l.8-10M8.500 9v4.500M11.500 9v4.500"/>'),
    all: icon('<path d="M3.500 6V3.500H6M14 3.500h2.500V6M16.500 14v2.500H14M6 16.500H3.500V14"/><path class="f" d="M7 7h6v6H7z" stroke="none"/>'),
    print: icon('<path d="M6 7V3h8v4M6 14H3.500V7.500h13V14H14M6 11.500h8V17H6z"/>'),
    start: icon('<path d="M5 4v12"/><path class="f" d="M15.500 4.200v11.600L7.500 10z"/>'),
    up: icon('<path d="M10 16V4M5.500 8.500L10 4l4.500 4.500"/>'), down: icon('<path d="M10 4v12M5.500 11.500L10 16l4.500-4.500"/>'),
    hairCrescendo: icon('<path d="M17 5.500L3 10l14 4.500"/>'), hairDiminuendo: icon('<path d="M3 5.500L17 10 3 14.500"/>'),
    hairSwell: icon('<path d="M10 6L1.500 10l8.500 4M10 6l8.500 4-8.500 4"/>'),
    artStaccato: under('<circle class="f" cx="10" cy="14" r="1.1"/>'), artTenuto: under('<path d="M6 14h8" stroke-width="2"/>'),
    artAccent: under('<path d="M5.5 11.5l9 2.7-9 2.7"/>'),
    artSlur: icon(head(5, 14) + head(15, 14) + '<path d="M4 9c3-5 9-5 12 0"/>'),
    "artTrill Major": '<span class="dyn" aria-hidden="true">tr</span>',
    artTremolo: icon('<path d="M10 2v16M6 8l8-2.5M6 11.5L14 9M6 15l8-2.5" stroke-width="1.8"/>'),
    undo: icon('<path d="M7 4L3.5 7.5 7 11M4 7.5h7.5a4.2 4.2 0 010 8.4H8"/>'),
    redo: icon('<path d="M13 4l3.5 3.5L13 11M16 7.5H8.500a4.200 4.200 0 000 8.400H12"/>'),
    play: icon('<path class="f" d="M6 4.200v11.600l9.500-5.800z"/>'),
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
      d.textContent = v.name;
      d.style.top = (e.staff.top + e.staff.bottom) / 2 + "px";
      box.append(d);
    });
  }

  // Call after the score is redrawn or resized.
  const moved = () => { stale = true; };

  // Where a time falls on the page: a line through every staff of its system.
  function place(t) {
    const now = layout.filter(e => e.a <= t && t < e.b);
    if (!now.length) return null;
    const e = now.reduce((a, b) => b.a > a.a ? b : a), row = layout.filter(x => x.voice === e.voice);
    const next = row[row.indexOf(e) + 1];
    const to = next && next.staff === e.staff ? next.left : e.staff.right, from = (e.left + e.right) / 2;
    const end = next && next.staff === e.staff ? (next.left + next.right) / 2 : to;
    return { x: from + (end - from) * (t - e.a) / (e.b - e.a),
      top: Math.min(...now.map(n => n.staff.top)) - 12, bottom: Math.max(...now.map(n => n.staff.bottom)) + 12 };
  }

  // Scrolls just enough to bring something into view, in either layout.
  function reveal(node) {
    const r = node.getBoundingClientRect(), page = document.querySelector("main");
    if (r.bottom > innerHeight - 20 || r.top < el("top").offsetHeight + 8) scrollTo({ top: scrollY + r.top - innerHeight / 2 });
    if (r.left < 30 || r.right > innerWidth - 60) page.scrollLeft += r.left - innerWidth * 0.3;
  }

  const controls = {};
  // style "big" shows an icon over its name; "text" shows the name beside it.
  function button(id, name, key, run, { label = "", style = "only", edits = true } = {}) {
    const b = document.createElement("button");
    b.type = "button"; b.id = "b-" + id; b.className = style;
    b.title = key ? `${name} (${key})` : name;
    b.setAttribute("aria-label", name);
    b.innerHTML = (ICONS[id] || "") + label + (style === "only" ? "" : `<span>${name}</span>`);
    b.onclick = () => {
      b.blur(); message("");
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
    const art = (a, options) => button("art" + a, a, "", () => articulate(a), options);

    group("home", "Mode", "", button("edit", "Edit", "", () => { toggle(); }, look));
    group("home", "History", "", button("undo", "Undo", "Cmd+Z", () => history(undo, redo), look),
      button("redo", "Redo", "Shift+Cmd+Z", () => history(redo, undo), look));
    group("home", "Select", "", button("all", "Select all", "Cmd+A", selectAll, big), button("del", "Delete", "Delete", remove, big));
    group("home", "Output", "", button("print", "Print", "", printScore, look));
    group("home", "Help", "", button("help", "Shortcuts", "", () => el("help").togglePopover(), look));

    group("input", "Input", "", button("input", "Note input", "N", toggleInput, big));
    group("input", "Note length", "", ...LENGTHS.map(([name, ticks, key]) => button("len" + ticks, name, key, () => setLength(ticks), big)));
    group("input", "Rhythm", "", button("dot", "Dotted", ".", () => { S.dot = !S.dot; S.trip = false; resize(); draw(); }, big),
      button("trip", "Triplet", "T", () => { S.trip = !S.trip; S.dot = false; resize(); draw(); }, big),
      button("rest", "Rest", "0", () => S.input ? insert(null) : remove(), big));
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
    group("notate", "Dynamics", "grid", ...["pp", "mf", "p", "f", "mp", "ff"].map(d => button("dyn" + d, d, "", () => dynamic(d),
      { label: `<span class="dyn" aria-hidden="true">${d}</span>` })));

    group("notate", "Hairpins", "grid three", ...Object.keys(SHAPES).map(n => button("hair" + n, n, "", () => hairpin(n), text)));

    group("play", "Playback", "", button("start", "From start", "", () => send([{ k: "play", at: 0 }]), look),
      button("play", "Play / stop", "Space", play, look));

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
    addEventListener("mouseup", released);
    addEventListener("keydown", keys);
    addEventListener("resize", () => { moved(); render(); });
  }

  function buttons() {
    const press = (id, on) => controls[id].setAttribute("aria-pressed", String(!!on));
    press("input", S.input);
    LENGTHS.forEach(([, t]) => press("len" + t, S.base === t));
    press("dot", S.dot); press("trip", S.trip);
    press("flat", S.acc === -1); press("natural", S.acc === 0); press("sharp", S.acc === 1);
    press("edit", S.on);
    Object.keys(SHAPES).forEach(n => press("hair" + n, S.sel.length && S.sel.every(x => shapeOf(x[7]) === n)));
    ALL.forEach(a => press("art" + a, S.sel.length && S.sel.every(n => n[4].includes(a))));
    const levels = meta && meta.levels || Score.LEVELS;
    Object.keys(Score.LEVELS).forEach(d => press("dyn" + d, S.sel.length &&
      S.sel.every(n => typeof n[6] === "number" && Score.levelOf(n[6], levels) === d)));
    // Gray out what the open track's instrument doesn't support.
    const known = meta && meta.supported && view && view.ids.length === 1 && view.ids[0] === meta.current ? meta.supported : null;
    ALL.forEach(a => controls["art" + a].disabled = !!known && !known.includes(a) && !S.sel.some(n => n[4].includes(a)));
    controls.undo.disabled = !undo.length; controls.redo.disabled = !redo.length;
  }

  function selectAll() {
    const v = voice() || view && view.voices[0];
    if (!v) return;
    S.track = trackOf(v); S.sel = tracks[S.track].slice();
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
      return change(n => {
        // Sharp and flat move by a semitone; natural removes the accidental.
        const s = Score.spell(n[2], view.key, n[8]);
        const alter = a === 0 ? 0 : s.alter + a, pitch = n[2] + (a === 0 ? -s.alter : a);
        if (pitch < 0 || pitch > 127) return n;
        n[2] = pitch;
        n[8] = Math.abs(alter) <= 1 ? alter : 0;
        return n;
      });
    }
    S.acc = S.acc === a ? null : a;
    draw();
  }

  function toggleInput() {
    S.input = !S.input;
    if (S.input && !S.caret && view) S.caret = { voice: 0, t: 0 };
    draw();
  }

  function play() {
    if (pos && pos.playing) return send([{ k: "stop" }]);
    send([{ k: "play", at: S.sel.length ? S.sel[0][0] : S.caret ? S.caret.t : 0 }]);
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
    frozen = { clef: {}, key: null };
    S.input = false; S.caret = null; S.sel = []; S.track = null;
  }
  function clefFor(i, notes, name) {
    if (!S.on) return "auto";
    if (!frozen.clef[i]) {
      const staves = Score.splitStaves(name || "", notes);
      frozen.clef[i] = staves.length > 1 ? "grand" : staves[0].clef;
    }
    return frozen.clef[i];
  }
  function keyFor(parts) {
    if (!S.on) return null;
    if (frozen.key === null) frozen.key = Score.detectKey(parts.flatMap(p => p.notes));
    return frozen.key;
  }
  function detach() { attached = false; if (S.on) toggle(); server = {}; }

  function keys(e) {
    if (!S.on || /^(SELECT|INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
    const cmd = e.metaKey || e.ctrlKey, k = e.key;
    const digit = /^Digit(\d)$/.exec(e.code) || /^Numpad(\d)$/.exec(e.code);
    let done = true;
    if (cmd && k.toLowerCase() === "z") e.shiftKey ? history(redo, undo) : history(undo, redo);
    else if (cmd && k.toLowerCase() === "a") selectAll();
    else if (k === "ArrowUp" || k === "ArrowDown") move(cmd ? "octave" : e.shiftKey ? "semitone" : "step", k === "ArrowUp" ? 1 : -1);
    else if (cmd || e.altKey) done = false;
    else if (k === "ArrowLeft" || k === "ArrowRight") step(k === "ArrowRight" ? 1 : -1);
    else if (k === "Escape") { if (S.input) S.input = false; else S.sel = []; draw(); }
    else if (k === "Backspace" || k === "Delete") remove();
    else if (k === " ") play();
    else if (k === "+") accidental(1);
    else if (k === "-") accidental(-1);
    else if (k === "=") accidental(0);
    else if (k === ".") controls.dot.onclick();
    else if (/^[nN]$/.test(k)) toggleInput();
    else if (/^[tT]$/.test(k)) controls.trip.onclick();
    else if (/^[a-gA-G]$/.test(k)) {
      if (!S.input) message("Press N to start note input.");
      else if (voice()) insert(letterPitch(k.toUpperCase(), e.shiftKey), e.shiftKey, writtenAs(k.toUpperCase()));
    }
    else if (digit && digit[1] === "0") controls.rest.onclick();
    else if (digit && LENGTHS.some(l => l[2] === digit[1])) setLength(LENGTHS.find(l => l[2] === digit[1])[1]);
    else done = false;
    if (done) e.preventDefault();
  }

  build();
  return { get on() { return S.on; }, draw, linked, place, message, moved, received, reset, clefFor, keyFor, detach, _state: S, _layout: () => layout, _busy: () => busy || queue.length > 0 };
})();
