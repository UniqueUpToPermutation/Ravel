// Turns note lists into ABC notation. Times are in ticks, 960 per quarter.
(function(root) {
  const Q = 960;
  const LETTERS = ["F", "C", "G", "D", "A", "E", "B"]; // line of fifths, F = -1
  const KEYS = { "-7":"Cb","-6":"Gb","-5":"Db","-4":"Ab","-3":"Eb","-2":"Bb","-1":"F",
    "0":"C","1":"G","2":"D","3":"A","4":"E","5":"B","6":"F#","7":"C#" };
  const mod = (a, b) => ((a % b) + b) % b;

  // Articulations have our own names; the script in each host translates them.
  const MARKS = { "staccato": ".", "tenuto": "!tenuto!", "accent": "!accent!", "trill": "!trill!",
    "trill-major": "!trill!", "trill-minor": "!trill!", "tremolo": "!///!", "harmonic": "!open!",
    "stopped": "!+!", "breath": "!breath!" };
  // Single gestures, written on every note that has them.
  const TEXTS = { "scoop": "scoop", "doit": "doit", "fall": "fall" };
  // Techniques stay in force, so they are written only where they change.
  const TECHNIQUES = [
    { off: "arco", names: { "pizzicato": "pizz.", "col-legno": "col legno", "arco": "" } },
    { off: "ord.", names: { "sul-ponticello": "sul pont.", "sul-tasto": "sul tasto", "ordinario": "" } },
    { off: "senza sord.", names: { "con-sordino": "con sord.", "cup-mute": "cup mute", "stem-mute": "stem mute",
      "straight-mute": "straight mute", "senza-sordino": "" } },
    { off: "senza port.", names: { "portamento": "port." }, glides: true }];
  // Used when the host doesn't give its own.
  const LEVELS = { ppp: 0.075, pp: 0.2, p: 0.3, mp: 0.4, mf: 0.5, f: 0.625, ff: 0.775, fff: 0.925 };

  // Nearest named level. Stays on the current one for small differences, so
  // expressive note-to-note variation doesn't cover the page in markings.
  function levelOf(value, levels, current) {
    const list = Object.entries(levels || LEVELS).sort((a, b) => a[1] - b[1]);
    const exact = list.find(l => Math.abs(l[1] - value) < 0.005); // chosen, not variation
    if (exact) return exact[0];
    const gap = (list[list.length - 1][1] - list[0][1]) / (list.length - 1);
    if (current && Math.abs(value - (levels || LEVELS)[current]) <= 0.7 * gap) return current;
    return list.reduce((a, b) => Math.abs(b[1] - value) < Math.abs(a[1] - value) ? b : a)[0];
  }

  // How the loudness moves inside one note, from its start, middle and end.
  const shapeOf = s => !s ? "" : s[1] > Math.max(s[0], s[2]) + 0.5 ? "Swell" : s[1] < Math.min(s[0], s[2]) - 0.5 ? "Dip"
    : s[2] > s[0] ? "Crescendo" : "Diminuendo";

  // Finds gradual changes over three or more notes: runs that keep rising or
  // falling. Even steps count from one level; uneven ones need to go further,
  // so ordinary expressive variation isn't mistaken for a hairpin. A rest of an
  // eighth note or more ends one: silence has no dynamic.
  function findHairpins(heads, values, levels) {
    const all = Object.values(levels || LEVELS), gap = (Math.max(...all) - Math.min(...all)) / (all.length - 1);
    const found = [];
    let i = 0, sounding = 0;
    const held = heads.map(h => sounding = Math.max(sounding, h.off));
    const joined = k => heads[k + 1].on - held[k] < Q / 2;
    while (i + 1 < heads.length) {
      const dir = Math.sign(values[i + 1] - values[i]);
      let j = i;
      while (j + 1 < heads.length && joined(j) && values[j] !== null && values[j + 1] !== null &&
        dir && Math.sign(values[j + 1] - values[j]) === dir) j++;
      const total = Math.abs(values[j] - values[i]);
      if (j - i >= 2) {
        const even = heads.slice(i, j + 1).every((h, k) => Math.abs(values[i] + (values[j] - values[i]) *
          (h.on - heads[i].on) / (heads[j].on - heads[i].on) - values[i + k]) < 0.03);
        if (total >= gap * (even ? 0.95 : 1.5)) found.push({ from: i, to: j, sign: dir > 0 ? "<" : ">" });
      }
      i = Math.max(j, i + 1);
    }
    return found;
  }

  const KNOWN = new Set([...Object.keys(MARKS), ...Object.keys(TEXTS), "slur",
    ...TECHNIQUES.flatMap(t => Object.keys(t.names))]);

  // Returns, per quantized note, the ABC to write before it and slur ends.
  // signs lists everything written, so that it can be selected: where it is, the
  // notes it covers, and erase, which takes a note and returns it without the sign.
  // Words and dynamics belong to the staff; slurs and articulations to one voice of it.
  function markings(notes, grid, dyn, scope) {
    const pre = new Map(), ends = new Map();
    const heads = [];
    for (const n of notes) {
      const h = heads[heads.length - 1];
      if (h && h.on === n.on) { h.notes.push(n); h.off = Math.max(h.off, n.off); }
      else heads.push({ on: n.on, off: n.off, notes: [n] });
    }
    for (const h of heads) h.arts = new Set(h.notes.flatMap(n => n.arts));
    const now = TECHNIQUES.map(() => "");
    let open = null, level = null;
    const values = heads.map(h => {
      const v = h.notes.map(n => n.raw[6]).filter(x => typeof x === "number");
      return v.length ? Math.max(...v) : null;
    });
    const hairpins = dyn && scope === "staff" ? findHairpins(heads, values, dyn.levels) : [];
    const signs = [], raws = (a, b) => heads.slice(a, b).flatMap(h => h.notes.map(n => n.raw));
    const without = (n, names, add) => [...n.slice(0, 4), n[4].filter(a => !names.includes(a)).concat(add || []), ...n.slice(5)];
    const withLevel = (n, v) => [...n.slice(0, 6), typeof n[6] === "number" ? v : n[6], ...n.slice(7)];
    const running = TECHNIQUES.map(() => null);
    let first = 0, letter = null;
    const active = (h, t) => h && Object.keys(t.names).find(x => t.names[x] && h.arts.has(x));
    heads.forEach((h, i) => {
      const text = [], here = { on: h.on, to: h.on, first: raws(i, i + 1) }, own = { slur: "", text: "", marks: "", dyn: "" };
      pre.set(h.on, own);
      if (scope === "voice") return articulations(h, i, here, own);
      TECHNIQUES.forEach((t, k) => {
        const name = active(h, t);
        const label = name ? t.names[name] : "";
        if (label !== now[k]) {
          now[k] = label;
          // A glide needs a note to glide into, so a rest or a fresh attack ends it unsaid.
          const last = heads[i - 1];
          if (t.glides && !label && (!last.arts.has("slur") || h.on - last.off > grid || h.arts.has("staccato"))) {
            if (running[k]) { running[k].end = i; running[k] = null; }
            return;
          }
          text.push(label || t.off);
          // Without this sign, the technique before it carries on.
          const before = active(heads[i - 1], t);
          if (running[k]) running[k].end = i;
          signs.push(running[k] = { ...here, kind: "text", label: label || t.off, start: i, end: heads.length,
            erase: n => without(n, Object.keys(t.names), before) });
        }
      });
      for (const a of h.arts) {
        if (!TEXTS[a] && KNOWN.has(a)) continue;
        const label = TEXTS[a] || a.toLowerCase().replace(/["\\%]/g, "");
        text.push(label);
        signs.push({ ...here, kind: "text", label, notes: here.first, erase: n => without(n, [a]) });
      }
      own.text = text.length ? '"^' + text.join(", ") + '"' : "";
      if (dyn && values[i] !== null) {
        const starts = hairpins.find(p => p.from === i), ending = hairpins.find(p => p.to === i);
        if (!hairpins.some(p => p.from < i && i < p.to)) {
          const to = levelOf(values[i], dyn.levels, starts || ending ? null : level);
          if (letter && (starts || to !== level || ending)) { letter.end = i; letter = null; }
          if (to !== level || ending) {
            own.dyn = "!" + to + "!";
            const before = values.slice(0, i).filter(v => v !== null).pop();
            signs.push(letter = { ...here, kind: "dynamic", label: to, start: i, end: heads.length,
              anchors: !!(starts || ending), erase: n => withLevel(n, before === undefined ? null : before) });
          }
          level = to;
        }
      }
    });

    function articulations(h, i, here, own) {
      const kinds = [...new Set([...h.arts].map(a => MARKS[a]).filter(Boolean))];
      for (const mark of kinds) signs.push({ ...here, kind: "mark", label: mark, notes: here.first,
        erase: n => without(n, Object.keys(MARKS).filter(a => MARKS[a] === mark)) });
      own.marks = kinds.join("");
      if (h.notes.some(n => n.raw[7])) signs.push({ ...here, kind: "shape", label: "", notes: here.first,
        erase: n => [...n.slice(0, 7), null, ...n.slice(8)] });
      const next = heads[i + 1];
      const joins = h.arts.has("slur") && next && next.on - h.off <= grid;
      if (joins && !open) { open = h; first = i; own.slur = "("; }
      else if (!joins && open) {
        ends.set(h.notes[0], true);
        signs.push({ on: open.on, to: h.on, first: raws(first, first + 1), kind: "slur", label: "", notes: raws(first, i), erase: n => without(n, ["slur"]) });
        open = null;
      }
    }
    for (const g of signs) if (!g.notes) g.notes = raws(g.start, g.end);
    // The notes at both ends of a hairpin keep their own dynamics without it.
    for (const p of hairpins) {
      const ends = new Set([...raws(p.from, p.from + 1), ...raws(p.to, p.to + 1)]);
      signs.push({ on: heads[p.from].on, to: heads[p.to].on, first: raws(p.from, p.from + 1), kind: "hairpin", label: p.sign,
        notes: raws(p.from, p.to + 1), erase: n => ends.has(n) ? n : withLevel(n, values[p.from]) });
    }
    return { pre, ends, signs, hairpins: hairpins.map(p => ({ on: heads[p.from].on, to: heads[p.to].on, sign: p.sign })) };
  }

  // Krumhansl key profiles; returns number of sharps (+) or flats (-).
  function detectKey(notes) {
    const maj = [6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88];
    const min = [6.33,2.68,3.52,5.38,2.6,3.53,2.54,4.75,3.98,2.69,3.34,3.17];
    const h = Array(12).fill(0);
    for (const [on, off, p] of notes) h[mod(p, 12)] += Math.min(off - on, 2 * Q);
    const corr = (prof, k) => {
      const mp = prof.reduce((a, b) => a + b) / 12, mh = h.reduce((a, b) => a + b) / 12;
      let n = 0, d = 0, e = 0;
      for (let i = 0; i < 12; i++) {
        const a = prof[i] - mp, b = h[(i + k) % 12] - mh;
        n += a * b; d += a * a; e += b * b;
      }
      return e ? n / Math.sqrt(d * e) : 0;
    };
    const all = h.reduce((a, b) => a + b) || 1, OUTSIDE = 10;
    let best = 0, score = -Infinity;
    for (let k = 0; k < 12; k++) {
      const fifths = mod(k * 7 + 5, 12) - 5; // -5..6
      // Notes outside the scale speak against it, except the leading tone in the relative minor. This also finds the signature of modes.
      const own = [0, 2, 4, 5, 7, 9, 11].reduce((t, i) => t + h[mod(k + i, 12)], 0), lead = h[mod(k + 8, 12)];
      const a = corr(maj, k) - OUTSIDE * (all - own) / all, b = corr(min, mod(k + 9, 12)) - OUTSIDE * (all - own - lead) / all;
      const s = Math.max(a, b);
      if (s > score) { score = s; best = fifths; }
    }
    return best;
  }

  // alter, if given, is the accidental the note was written with.
  function spell(pitch, key, alter) {
    if (typeof alter === "number") {
      const i = [0, 2, 4, 5, 7, 9, 11].indexOf(mod(pitch - alter, 12));
      if (i >= 0) return { letter: "CDEFGAB"[i], alter, octave: Math.floor((pitch - alter) / 12) - 1 };
    }
    let f = mod(pitch * 7, 12);              // fifths from C
    f = key - 3 + mod(f - (key - 3), 12);    // nearest spelling to the key
    const letter = LETTERS[mod(f + 1, 7)], sign = Math.floor((f + 1) / 7);
    const natural = { C:0, D:2, E:4, F:5, G:7, A:9, B:11 }[letter];
    return { letter, alter: sign, octave: (pitch - sign - natural) / 12 - 1 };
  }

  const keyAlter = (letter, key) => Math.floor((key - 1 - LETTERS.indexOf(letter) + 7) / 7);

  // Which notes of one staff get an accidental, in all its voices together. Sets sign on each of these
  // heads, { t, bar, voice, letter, octave, alter, tied }: "needed"; or "courtesy", for a reminder after the letter
  // had another accidental in this bar or the one before, in any voice or octave, or has one at the same time; or "".
  // Like Sibelius, we write reminders without parentheses. Each voice shows its own accidentals, as if it stood alone.
  function setSigns(heads, key) {
    const last = new Map(); // the alterations heard last, and in which bar, by letter and by letter and octave
    let bar = null, own = {}, written = {}; // what holds in this bar: for each voice, and what was written last in any
    heads = heads.slice().sort((a, b) => a.t - b.t);
    for (let i = 0, j; i < heads.length; i = j) {
      for (j = i; j < heads.length && heads[j].t === heads[i].t;) j++;
      const now = heads.slice(i, j), fresh = new Map();
      if (now[0].bar !== bar) { bar = now[0].bar; own = {}; written = {}; }
      for (const h of now) for (const id of [h.letter, h.letter + h.octave]) {
        if (!fresh.has(id)) fresh.set(id, { bar, alters: new Set() });
        fresh.get(id).alters.add(h.alter);
      }
      const differs = (heard, alter) => !!heard && heard.bar >= bar - 1 && [...heard.alters].some(a => a !== alter);
      for (const h of now) {
        const id = h.letter + h.octave, mine = h.voice + id;
        h.sign = "";
        if (h.tied) continue;
        if (h.alter !== (mine in own ? own[mine] : keyAlter(h.letter, key)) || id in written && written[id] !== h.alter) h.sign = "needed";
        else if (written[id] !== h.alter && [last.get(h.letter), last.get(id), fresh.get(h.letter)].some(heard => differs(heard, h.alter))) h.sign = "courtesy";
        if (h.sign) own[mine] = written[id] = h.alter;
      }
      for (const [id, heard] of fresh) last.set(id, heard);
    }
  }

  // The notes of a chord as they are written, from the lowest. Two of the same pitch are one.
  const headsOf = (p, voice, key, raised) => p.notes.slice().sort((x, y) => x.p - y.p).filter((n, j, all) => !j || all[j - 1].p !== n.p).map(n => {
    const { letter, alter, octave } = spell(n.p, key, n.raw[8]);
    return { n, t: p.a, bar: p.mi, voice, letter, alter, octave: octave + raised, tied: n.on < p.a };
  });

  const SIGNS = { "-2": "__", "-1": "_", 0: "=", 1: "^", 2: "^^" };
  const abcPitch = ({ sign, letter, alter, octave }) => (sign ? SIGNS[alter] : "") + (octave >= 5 ? letter.toLowerCase() + "'".repeat(octave - 5) : letter + ",".repeat(4 - octave));

  // Whether a note about to be written at t would get an accidental. v is its staff, as toABC returns it.
  function signOf(v, measures, key, { t, layer, letter, octave, alter }) {
    const bar = measureAt(measures, t), coming = { t, bar, voice: layer, letter, octave: octave + v.octave, alter, tied: false }, heads = [coming];
    for (const l of v.data.layers) for (const m of [bar - 1, bar]) if (l[m]) for (const p of l[m].marks) if (p.a <= t) heads.push(...p.heads.map(h => ({ ...h })));
    setSigns(heads, key);
    return coming.sign;
  }

  function buildMeasures(meters, end) {
    const marks = (meters && meters.length ? meters : [[0, 4, 4]]).slice().sort((a, b) => a[0] - b[0]);
    const out = [];
    let t = 0, i = 0, num = 4, den = 4;
    do {
      const m = out.length;
      while (i < marks.length && marks[i][0] <= m) { num = marks[i][1]; den = marks[i][2]; i++; }
      const len = num * 4 * Q / den;
      const compound = den >= 8 && num % 3 === 0 && num > 3;
      out.push({ start: t, end: t + len, num, den, compound,
        beat: compound ? 3 * 4 * Q / den : den > 4 ? Math.min(len, Q) : 4 * Q / den });
      t += len;
    } while (t < end);
    return out;
  }

  const measureAt = (ms, t) => {
    let lo = 0, hi = ms.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ms[mid].start <= t) lo = mid; else hi = mid - 1; }
    return lo;
  };

  // Chooses straight or triplet rhythm per quarter-note beat, then snaps.
  function quantize(notes, ms, grid, triplets) {
    const beats = new Map();
    const beatOf = t => {
      const m = ms[measureAt(ms, t)];
      const start = m.start + Math.floor((t - m.start) / Q) * Q;
      return { start, ok: triplets && !m.compound && m.den <= 4 && start + Q <= m.end };
    };
    const err = (x, g) => Math.abs(x - Math.round(x / g) * g);
    for (const [on, off] of notes) for (const [t, w] of [[on, 2], [off, 1]]) {
      const b = beatOf(t);
      if (!b.ok) continue;
      const e = beats.get(b.start) || { s: 0, t: 0, hit: false };
      const x = t - b.start;
      e.s += w * err(x, grid); e.t += w * err(x, Q / 3);
      const third = Math.round(x / (Q / 3));
      if (third % 3 && (w === 2 || Math.abs(x - third * Q / 3) <= 5)) e.hit = true;
      beats.set(b.start, e);
    }
    const trip = new Set([...beats].filter(([, e]) => e.hit && e.t < e.s * 0.6).map(([s]) => s));
    const snap = t => {
      const b = beatOf(t);
      if (trip.has(b.start)) return b.start + Math.round((t - b.start) / (Q / 3)) * (Q / 3);
      const m = ms[measureAt(ms, t)];
      return m.start + Math.round((t - m.start) / grid) * grid;
    };
    const out = [];
    for (const raw of notes) {
      const [on, off, p, lyric, arts] = raw;
      const a = Math.max(0, snap(on));
      let b = snap(off);
      if (b <= a) b = a + (trip.has(beatOf(a).start) ? Q / 3 : grid);
      out.push({ on: a, off: b, p, lyric, arts: arts || [], raw });
    }
    out.sort((x, y) => x.on - y.on || x.p - y.p);
    // A repeated pitch must end where its next attack begins.
    const last = {};
    for (const n of out) {
      const same = n.p + "/" + (n.raw[9] || 0), prev = last[same];
      if (prev && prev.off > n.on) prev.off = n.on;
      last[same] = n;
    }
    return { notes: out.filter(n => n.off > n.on), trip };
  }

  // Splits a span inside a measure into writable note values.
  function splitSpan(a, b, m, trip, rest) {
    const out = [];
    while (a < b) {
      const rel = a - m.start;
      const beatStart = m.start + Math.floor(rel / Q) * Q;
      if (trip.has(beatStart)) {
        const e = Math.min(b, beatStart + Q);
        out.push({ a, b: e, trip: e - a < Q });
        a = e; continue;
      }
      let limit = b;
      for (let s = beatStart + Q; s < b; s += Q) if (trip.has(s)) { limit = s; break; }
      const left = limit - a, onBeat = rel % m.beat === 0;
      let d = 0;
      for (let v = 8 * Q; v >= Q / 16 && !d; v /= 2) {
        if (m.compound) {
          if (v * 1.5 <= left && rel % (v * 1.5) === 0 && v * 1.5 >= m.beat) d = v * 1.5;
          else if (v <= left && v < m.beat && (rel % m.beat) + v <= m.beat) d = v;
        } else if (rest) {
          if (v <= left && rel % v === 0) d = v;
        } else {
          if (v * 1.5 <= left && (onBeat || (rel % m.beat) + v * 1.5 <= m.beat)) d = v * 1.5;
          else if (v <= left && (onBeat || (v === left && rel % (v / 2) === 0) || (rel % m.beat) + v <= m.beat)) d = v;
        }
      }
      d = d || Math.min(left, m.beat - rel % m.beat);
      out.push({ a, b: a + d, trip: false });
      a += d;
    }
    return out;
  }

  function fraction(ticks) { // in units of L:1/8
    let n = Math.round(ticks), d = Q / 2;
    const g = (x, y) => y ? g(y, x % y) : x, k = g(n, d);
    n /= k; d /= k;
    return (n === 1 ? "" : n) + (d === 1 ? "" : "/" + d);
  }

  const cleanLyric = s => String(s).replace(/[\\|%"\[\]\r\n]/g, "").trim()
    .replace(/[-_*~]/g, "").replace(/\s+/g, "~");

  // Notes that only overlap the next one a little are played legato, which is
  // not a second voice.
  function trimLegato(notes, grid) {
    const chosen = n => n.raw[9] || null;
    notes.forEach((n, i) => {
      const next = notes.slice(i + 1, i + 9).find(m => m.on > n.on);
      if (next && chosen(n) === chosen(next) && n.off > next.on && n.off - next.on <= grid && next.off > n.off && next.on - n.on > n.off - next.on) n.off = next.on;
    });
  }

  // For winds: gives every note that sounds with others a voice of its own, the
  // highest first. A voice chosen by the user is kept where it has room.
  const LINES = 4;
  function assignLines(notes, grid) {
    trimLegato(notes, grid);
    // rank: how many higher notes sound with a note, at most, leaving out those
    // whose voice the user chose. most: how many sound
    // at once anywhere in the passage it overlaps with.
    const with_ = new Map(notes.map(n => [n, []])), most = new Map();
    let active = [], passage = [], size = 0;
    const close = () => { passage.forEach(n => most.set(n, size)); passage = []; size = 0; };
    for (const n of notes) {
      active = active.filter(m => m.off > n.on);
      if (!active.length) close();
      for (const m of active) { with_.get(m).push(n); with_.get(n).push(m); }
      active.push(n); passage.push(n); size = Math.max(size, active.length);
    }
    close();
    const rank = n => {
      const near = with_.get(n), times = [n.on, ...near.map(m => m.on).filter(t => t > n.on)];
      return Math.max(...times.map(t => near.filter(m => !(m.raw[9] >= 1) && m.p > n.p && m.on <= t && m.off > t).length));
    };
    const held = Array(LINES).fill(null), last = Array(LINES).fill(null);
    for (let i = 0; i < notes.length;) {
      const on = notes[i].on, fresh = [];
      while (i < notes.length && notes[i].on === on) fresh.push(notes[i++]);
      fresh.sort((a, b) => b.p - a.p);
      let free = held.map((n, k) => k).filter(k => !held[k] || held[k].off <= on);
      free.forEach(k => held[k] = null);
      const put = (n, k) => { n.layer = k; held[k] = n; last[k] = n.p; free = free.filter(f => f !== k); };
      const rest = fresh.filter(n => {
        const k = n.raw[9] >= 1 ? n.raw[9] - 1 : -1;
        if (!free.includes(k)) return true;
        put(n, k);
      });
      const extra = rest.splice(free.length);
      const size = Math.max(...fresh.map(n => most.get(n)));
      const cost = (n, k) => 10 * Math.abs(k - Math.min(rank(n), LINES - 1)) + (k >= size ? 5 : 0) + (last[k] === null ? 3 : Math.min(6, Math.abs(last[k] - n.p) / 2)) +
        held.reduce((t, h, j) => t + (h && !(h.raw[9] >= 1) && (j < k ? h.p < n.p : h.p > n.p) ? 50 : 0), 0);
      // The best way to hand the notes, from the top, to free voices in order.
      const best = (a, from) => {
        if (a === rest.length) return { cost: 0, to: [] };
        let found = null;
        for (let f = from; f <= free.length - (rest.length - a); f++) {
          const more = best(a + 1, f + 1), total = cost(rest[a], free[f]) + more.cost;
          if (!found || total < found.cost) found = { cost: total, to: [free[f], ...more.to] };
        }
        return found;
      };
      const to = best(0, 0).to;
      rest.forEach((n, a) => put(n, to[a]));
      extra.forEach(n => n.layer = LINES - 1); // more than four at once
    }
  }

  // Gives each note of a staff a layer: 0, or 1 where a second voice moves
  // separately. Notes that start and end together stay chords in one voice.
  // A voice chosen by the user is kept, and the other notes fit around it.
  function assignLayers(notes, grid, ms) {
    const chosen = n => n.raw[9] >= 1 ? Math.min(n.raw[9], 2) - 1 : null;
    trimLegato(notes, grid);
    const last = [null, null], chords = [];
    let i = 0;
    while (i < notes.length) {
      let j = i + 1, off = notes[i].off;
      while (j < notes.length && notes[j].on < off) off = Math.max(off, notes[j++].off);
      const group = notes.slice(i, j), end = [0, 0];
      i = j;
      const chord = group.every(n => n.on === group[0].on && n.off === group[0].off);
      const put = (n, layer) => { n.layer = layer; end[layer] = Math.max(end[layer], n.off); last[layer] = n.p; };
      if (chord) {
        group.forEach(n => put(n, chosen(n) || 0));
        if (group.length > 1 && group.every(n => chosen(n) === null)) chords.push(group);
        continue;
      }
      const fixed = group.filter(n => chosen(n) !== null);
      fixed.forEach(n => n.layer = chosen(n));
      for (let a = 0; a < group.length;) {
        const on = group[a].on, units = new Map();
        for (; a < group.length && group[a].on === on; a++) {
          if (chosen(group[a]) !== null) put(group[a], group[a].layer);
          else units.set(group[a].off, (units.get(group[a].off) || []).concat(group[a]));
        }
        if (!units.size) continue;
        for (const [off, u] of units) // the same rhythm as a chosen note: one chord
          if (fixed.some(f => !f.layer && f.on === on && f.off === off)) { u.forEach(n => put(n, 0)); units.delete(off); }
        if (!units.size) continue;
        const until = Math.max(...units.keys()), taken = k => fixed.some(f => f.layer === k && f.on < until && f.off > on);
        const mean = u => u.reduce((t, n) => t + n.p, 0) / u.length;
        const list = [...units.values()].sort((x, y) => mean(y) - mean(x)), free = end.map((e, k) => e <= on && !taken(k));
        if (list.length > 1) {
          list.forEach((u, k) => u.forEach(n => put(n, free[0] && free[1] ? Math.min(k, 1) : free[0] || !free[1] && taken(1) ? 0 : 1)));
          continue;
        }
        const unit = list[0], other = group.slice(a).find(n => chosen(n) === null && n.on < unit[0].off);
        let layer = free[0] || !free[1] && taken(1) ? 0 : 1;
        if (free[0] && free[1]) layer = other ? +(mean(unit) < other.p)
          : last[1] !== null && Math.abs(mean(unit) - last[1]) < Math.abs(mean(unit) - last[0]) ? 1 : 0;
        unit.forEach(n => put(n, layer));
      }
    }
    // In a bar with two voices, chords are shared out between them.
    const bars = n => { const out = []; for (let m = measureAt(ms, n.on); m < ms.length && ms[m].start < n.off; m++) out.push(m); return out; };
    const two = new Set(notes.filter(n => n.layer).flatMap(bars));
    for (const c of chords) if (bars(c[0]).every(m => two.has(m)))
      c.sort((a, b) => a.p - b.p).slice(0, Math.floor(c.length / 2)).forEach(n => n.layer = 1);
  }

  // One staff: its ABC per measure for each voice, and everything written on it.
  // Tracks that share it each have a main voice and perhaps a second one. Main
  // voices are numbered first: with two tracks, n.layer is 0 and 1 for their main
  // voices, and 2 and 3 for their second ones. slots lists those in use.
  function numberVoices(qs, grid, ms, wind) {
    qs.forEach((q, t) => {
      if (wind) assignLines(q.notes, grid); else assignLayers(q.notes, grid, ms);
      for (const n of q.notes) n.layer = t + qs.length * n.layer;
    });
  }

  // More than two voices go on several staves, two to each: the higher ones on
  // the first and the lower ones below. A voice stays on its staff throughout.
  // before, if given, is how they were spread, which new voices fit around.
  function spreadVoices(qs, before, wind) {
    const sums = new Map();
    for (const n of qs.flatMap(q => q.notes)) {
      const s = sums.get(n.layer) || sums.set(n.layer, { time: 0, total: 0 }).get(n.layer), d = n.off - n.on;
      s.time += d; s.total += d * n.p;
    }
    if (sums.size < 3) return null;
    const mean = k => sums.get(k).total / sums.get(k).time;
    const order = [...sums.keys()].sort((a, b) => mean(b) - mean(a) || a - b);
    // The voices of a wind track are already in order from the top.
    if (wind) qs.forEach((q, t) => {
      const at = order.map((k, i) => i).filter(i => order[i] % qs.length === t), own = at.map(i => order[i]).sort((a, b) => a - b);
      at.forEach((i, k) => order[i] = own[k]);
    });
    if (!before) return order.reduce((out, k, i) => { if (i % 2) out[out.length - 1].push(k); else out.push([k]); return out; }, []);
    const out = before.map(s => s.filter(k => sums.has(k)));
    for (const k of order) if (!out.some(s => s.includes(k))) {
      const room = out.filter(s => s.length < 2).pop();
      if (room) room.push(k); else out.push([k]);
    }
    return out.filter(s => s.length);
  }

  // slots, if given, says which of the numbered voices this staff has, upper first.
  function buildStaff(qs, ms, key, grid, dyn, wind, slots, raised) {
    const count = qs.length;
    if (!slots) numberVoices(qs, grid, ms, wind);
    const all = qs.flatMap(q => q.notes).sort((a, b) => a.on - b.on || a.p - b.p);
    if (!slots) {
      slots = [0];
      for (let k = 1; k < LINES * count; k++) if (all.some(n => n.layer === k)) slots.push(k);
    }
    const sounds = new Map(slots.map(k => [k, new Set()]));
    for (const n of all) for (let m = measureAt(ms, n.on); m < ms.length && ms[m].start < n.off; m++) sounds.get(n.layer).add(m);

    // Words, dynamics and hairpins, track by track. What tracks share at the same
    // moment is written once; otherwise upper tracks have theirs above the staff.
    const signs = [], hairpins = [], words = new Map(), seen = new Map(), above = new Map(slots.map(k => [k, new Set()]));
    const write = (layer, on) => { const k = layer + "," + on; return words.get(k) || words.set(k, { text: [], dyn: "" }).get(k); };
    const found = qs.map((q, t) => {
      const starts = new Set(q.notes.filter(n => n.layer === t).map(n => n.on));
      return markings(q.notes, grid, dyn, "staff").signs.map(s => ({ ...s, layer: starts.has(s.on) ? t : t + count, also: [] }));
    });
    found.forEach((list, t) => {
      for (const s of list) {
        const id = [s.kind, s.label, s.on, s.to].join(), first = seen.get(id);
        if (first) { first.also.push(s); continue; }
        seen.set(id, s); signs.push(s);
      }
    });
    for (const s of signs) {
      const t = s.layer % count, m = measureAt(ms, s.on), upper = s.layer === slots[0];
      const alone = s.also.length || !slots.some(k => k % count !== t && sounds.get(k).has(m));
      if (s.kind === "hairpin") hairpins.push({ on: s.on, to: s.to, sign: s.label, mark: s, above: !alone && upper });
      else if (s.kind === "dynamic") { write(s.layer, s.on).dyn = "!" + s.label + "!"; if (!alone && upper) above.get(s.layer).add(s.on); }
      else { const w = write(s.layer, s.on); w.text.push(s.label); w.side = alone || upper ? "^" : "_"; }
    }

    const pieces = slots.map(k => layPieces(all.filter(n => n.layer === k), qs[k % count].trip, ms));
    pieces.forEach((list, place) => { for (const p of list) p.heads = headsOf(p, slots[place], key, raised); });
    setSigns(pieces.flatMap(list => list.flatMap(p => p.heads)), key);

    const layers = slots.map((k, place) => {
      const notes = all.filter(n => n.layer === k), own = markings(notes, grid, dyn, "voice"), pre = new Map();
      for (const [on, o] of own.pre) {
        const w = words.get(k + "," + on);
        pre.set(on, o.slur + (w && w.text.length ? '"' + w.side + w.text.join(", ") + '"' : "") + o.marks + (w ? w.dyn : ""));
      }
      // A voice's rests show only while it takes part, and never twice.
      const lower = slots.slice(0, place), heard = new Map(lower.map(j => [j, all.filter(n => n.layer === j)]));
      const silent = (a, b, m) => !sounds.get(k).has(m) ? place > 0 || slots.some(j => sounds.get(j).has(m))
        : lower.some(j => sounds.get(j).has(m) && !heard.get(j).some(n => n.on < b && n.off > a));
      const out = staffMeasures(pieces[place], ms, pre, own.ends, silent);
      // Stems of voices that sound together point up and down in turn.
      out.forEach((o, m) => {
        const now = slots.filter(j => sounds.get(j).has(m));
        o.stem = now.length < 2 || !now.includes(k) ? "auto" : now.indexOf(k) % 2 ? "down" : "up";
      });
      signs.push(...own.signs.map(s => ({ ...s, layer: k, also: [] })));
      return out;
    });
    return { notes: all, layers, slots, signs, hairpins, above };
  }

  // Cuts one voice into the notes, chords and rests to write, each within a bar.
  function layPieces(notes, trip, ms) {
    const cuts = new Set();
    for (const n of notes) { cuts.add(n.on); cuts.add(n.off); }
    for (const m of ms) { cuts.add(m.start); cuts.add(m.end); }
    const times = [...cuts].sort((a, b) => a - b);
    let next = 0, active = [], mi = 0;
    const segs = [];
    for (let i = 0; i + 1 < times.length; i++) {
      const t = times[i];
      active = active.filter(n => n.off > t);
      while (next < notes.length && notes[next].on <= t) active.push(notes[next++]);
      const prev = segs[segs.length - 1];
      if (!active.length && prev && !prev.notes.length && !ms.some(m => m.start === t)) prev.b = times[i + 1];
      else segs.push({ a: t, b: times[i + 1], notes: active.slice() });
    }
    const pieces = [];
    for (const s of segs) {
      while (mi + 1 < ms.length && ms[mi].end <= s.a) mi++;
      const m = ms[mi];
      if (s.a >= m.end) continue;
      for (const p of splitSpan(s.a, s.b, m, trip, !s.notes.length)) pieces.push({ mi, notes: s.notes, ...p });
    }
    return pieces;
  }

  // Returns per-measure ABC and lyric tokens for one voice.
  function staffMeasures(pieces, ms, pre, ends, silent) {
    const out = ms.map(() => ({ abc: "", words: [], events: 0, marks: [] }));
    let tripLeft = 0;
    pieces.forEach((p, i) => {
      const m = ms[p.mi], o = out[p.mi];
      const beatLen = p.trip ? Q : m.beat;
      // A space ends a beam: at each beat, and on both sides of a rest.
      const before = pieces[i - 1], rests = !p.notes.length || before && before.mi === p.mi && !before.notes.length;
      if (o.abc && (rests || (p.a - m.start) % beatLen === 0)) o.abc += " ";
      if (p.trip) {
        if (!tripLeft) {
          const beatEnd = m.start + (Math.floor((p.a - m.start) / Q) + 1) * Q;
          let n = 0;
          while (pieces[i + n] && pieces[i + n].a < beatEnd) n++;
          tripLeft = n;
          o.abc += "(3:2:" + n;
        }
        tripLeft--;
      }
      const hidden = !p.notes.length && silent(p.a, p.b, p.mi), z = hidden ? "x" : "z";
      const len = fraction(p.trip ? (p.b - p.a) * 1.5 : p.b - p.a);
      o.events++;
      const fresh = p.notes.filter(n => n.on === p.a);
      if (fresh.length && pre.has(p.a)) o.abc += pre.get(p.a);
      o.marks.push({ at: o.abc.length, a: p.a, b: p.b, notes: p.notes, heads: p.heads, measure: p.mi, hidden, trip: p.trip });
      if (!p.notes.length) {
        // abcjs resizes "z8" to the opening meter, so avoid it in mixed-meter scores.
        o.abc += len === "8" && ms[0].end !== 4 * Q ? z + "4" + z + "4" : z + len;
        return;
      }
      const heads = p.heads.map(h => abcPitch(h) + "\u0000" + (h.n.off > p.b ? "-" : ""));
      o.abc += heads.length === 1 ? heads[0].replace("\u0000", len)
        : "[" + heads.map(h => h.replace("\u0000", "")).join("") + "]" + len;
      o.abc += ")".repeat(p.notes.filter(n => ends.has(n) && n.off <= p.b).length);
      const sung = fresh.find(n => cleanLyric(n.lyric));
      o.words.push(sung ? cleanLyric(sung.lyric) : "*");
    });
    return out;
  }

  // Wind players have one note each, so what sounds together is several players.
  const isWind = name => /flute|piccolo|recorder|whistle|oboe|clarinet|bassoon|sax|\bhorns?\b|cor anglais|trumpet|cornet|fl[uü]gel|trombone|tuba|euphonium|wood ?wind|\bwinds\b|brass/i.test(name);
  const isHorn = name => /\bhorns?\b/i.test(name) && !/english|anglais|fl[uü]gel|basset/i.test(name);

  // How many octaves above its sound an instrument is written. "Bass" alone is the string instrument.
  const writtenUp = name => !isWind(name) && (/\b(?:double|string|upright)[ -]?bass(?:es)?\b|\b[ck]ontrab[aä]ss/i.test(name) || /^(?:solo )?bass(?:es)?$/i.test(baseName(name))) ? 1 : 0;

  function splitStaves(name, notes, clef) {
    const middle = 60 - 12 * writtenUp(name);
    if (clef === "grand") return [
      { clef: "treble", notes: notes.filter(n => n[2] >= middle) },
      { clef: "bass", notes: notes.filter(n => n[2] < middle) }];
    if (clef && clef !== "auto") return [{ clef, notes }];
    const ps = notes.map(n => n[2]).sort((a, b) => a - b);
    const at = f => ps[Math.floor((ps.length - 1) * f)];
    // Instruments that read one staff keep their usual clef, whatever their range.
    if (/viola(?! da)/i.test(name)) return [{ clef: "alto", notes }];
    if (/violin|flute|piccolo|oboe|clarinet|horn|trumpet|cornet|sax|soprano/i.test(name)) return [{ clef: "treble", notes }];
    if (/cello|bass|trombone|tuba/i.test(name) || writtenUp(name)) return [{ clef: "bass", notes }];
    if (!ps.length) return [{ clef: "treble", notes }];
    if (at(0.15) < 55 && at(0.85) > 65) return [
      { clef: "treble", notes: notes.filter(n => n[2] >= 60) },
      { clef: "bass", notes: notes.filter(n => n[2] < 60) }];
    return [{ clef: at(0.5) < 57 ? "bass" : "treble", notes }];
  }

  // What a track's name says: "Violin II.2" is { base: "Violin", part: 2, voice: 2 }, the
  // second voice of the second violins. Part and voice are 0 if the name has none.
  const NUMBER = /(?:[\s._#(-]*(\d+)|[\s._#(-]+([ivx]{1,4}))\)?$/i, COPY = /[\s_(-]+copy[\s\d)]*$/i;
  const VOICE = /^(.*(?:\d|[\s._#(-][ivx]{1,4}))\)?(?:\s*\.\s*(\d+)|\s*\((\d+)\)|\s*([a-d]))$/i;
  const ORDINAL = /^(1st|2nd|3rd|[4-9]th|first|second|third|fourth)\s+/i;
  const fromRoman = s => [...s.toLowerCase()].map(c => ({ i: 1, v: 5, x: 10 })[c]).reduce((sum, v, i, all) => sum + (v < all[i + 1] ? -v : v), 0);
  function parseName(name) {
    let base = String(name).trim().replace(COPY, ""), part = 0, voice = 0, roman = false;
    const first = ORDINAL.exec(base);
    if (first) {
      base = base.slice(first[0].length);
      part = parseInt(first[1]) || ["first", "second", "third", "fourth"].indexOf(first[1].toLowerCase()) + 1;
    }
    const v = !first && VOICE.exec(base);
    if (v) { base = v[1]; voice = +(v[2] || v[3]) || "abcd".indexOf(v[4].toLowerCase()) + 1; }
    const n = NUMBER.exec(base);
    if (n) {
      const number = n[1] ? +n[1] : fromRoman(n[2]);
      base = base.slice(0, n.index);
      if (first) voice = number; else { part = number; roman = !n[1]; }
    }
    return { base: base.trim(), part, voice, roman };
  }
  const baseName = name => parseName(name).base;
  function instrument(name) {
    const base = baseName(name).toLowerCase().replace(/([^s])s$/, "$1");
    return /^(?:(?:new|unnamed|untitled|midi|audio)\s*)*(?:track|group|instrument)?$/.test(base) ? "" : base;
  }

  // Instruments from the top of an orchestral score to the bottom. The first that
  // matches counts, so the special ones of a family are looked for before the rest.
  const SCORE_ORDER = [
    [1, /piccolo(?! trumpet)/], [3, /(alto|bass) flute/], [2, /flute/], [4, /recorder|whistle/],
    [6, /oboe d|cor anglais|english horn/], [5, /oboe/], [9, /basset/], [10, /bass clarinet/], [8, /clarinet/],
    [11, /soprano sax/], [12, /alto sax/], [13, /tenor sax/], [14, /bari\w* sax/], [15, /sax/],
    [17, /contra ?bassoon|double bassoon/], [16, /bassoon/], [18, /wood ?wind|\bwinds?\b/],
    [20, /\bhorns?\b/], [21, /trumpet/], [22, /cornet|fl[uü]gel/], [24, /bass trombone/], [23, /trombone/], [25, /euphonium/], [26, /tuba/], [27, /brass/],
    [30, /timpani/], [31, /drum|percussion|cymbal|triangle|tambourine|gong|tam-tam/], [32, /glockenspiel|xylophone|vibraphone|marimba|bells|chimes|crotales/],
    [34, /harp(?!si)/], [35, /guitar|lute|mandolin/], [36, /celesta/], [37, /piano|harpsichord|organ|keyboard|synth/],
    [40, /soprano/], [41, /mezzo/], [42, /\balto\b/], [43, /\btenor\b/], [44, /baritone/], [45, /choir|chorus|voice|vocal/],
    [50, /violin/], [51, /viola/], [52, /cello/], [53, /\bbass\b|contrabass/], [54, /string/]];
  // names, in the host's order, become their indexes from the top staff to the bottom one.
  // Those that don't say what they play come last, as the host has them.
  function scoreOrder(names) {
    const keys = names.map(name => {
      const what = instrument(name), found = what && SCORE_ORDER.find(([, like]) => like.test(what));
      return found ? { at: found[0], what, ...parseName(name) } : { at: 99 };
    });
    return keys.map((k, i) => i).sort((i, j) => {
      const a = keys[i], b = keys[j];
      return a.at - b.at || (a.at === 99 ? 0 : (a.what > b.what) - (a.what < b.what) || a.part - b.part || a.voice - b.voice) || i - j;
    });
  }

  // Puts tracks on shared staves, up to four on each: [{ name, notes, clef }] becomes
  // [[index, ...], ...]. Players of a wind instrument go together. Others have a staff for each
  // part, such as Violin I and Violin II, which a voice such as Violin I.2 shares. One that
  // needs a grand staff keeps it to itself.
  function group(tracks) {
    const out = [], open = new Map(), said = tracks.map(t => ({ what: instrument(t.name), ...parseName(t.name) }));
    tracks.forEach((t, i) => {
      const { what, part } = said[i];
      // "Violin" is the first violins, unless there is a "Violin I" beside it.
      const number = part || (said.some(o => o.what === what && o.part === 1 && !o.voice) ? 0 : 1);
      const key = !what || splitStaves(t.name, t.notes, t.clef).length > 1 ? "" : isWind(t.name) ? what : what + " " + number;
      const mates = key && open.get(key);
      if (mates && mates.length < 4) return mates.push(i);
      const fresh = [i];
      out.push(fresh); open.set(key, fresh);
    });
    return out;
  }

  const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
  // "Horn 1" and "Horn 2" share the name "Horn 1, 2", and "Horn I" and "Horn II" are "Horn I, II"; "Violin I" and "Violin I.2" are "Violin I".
  function groupName(names) {
    if (names.length < 2) return names[0];
    const said = names.map(parseName), numbers = [...new Set(said.map(n => n.roman ? ROMAN[n.part] || n.part : n.part))];
    if (numbers.length < 2) {
      const main = said.findIndex(n => !n.voice), name = names[Math.max(main, 0)].trim().replace(COPY, "");
      return main < 0 && !ORDINAL.test(name) ? VOICE.exec(name)[1] : name;
    }
    return !numbers.every(Boolean) ? said[0].base : said[0].base + " " + (numbers.length > 2 ? numbers[0] + "–" + numbers[numbers.length - 1] : numbers.join(", "));
  }

  // A part with "idea" set is laid over the score: it must come first, is drawn on top, and has no say in
  // the key. Its "low" is the set of notes for the lower of two staves. The staves of such parts are left out of "voices" and "map", and are in "over" instead.
  // parts: [{name, notes}] or, for tracks that share staves, [{name, tracks: [{id, notes}]}]; opts: {meters, bpm, grid, triplets, key, lyrics, title}
  function toABC(parts, opts) {
    parts = parts.map((p, i) => p.tracks ? { ...p, notes: p.tracks.flatMap(t => t.notes) } : { ...p, tracks: [{ id: i, notes: p.notes }] });
    const all = parts.flatMap(p => p.notes), own = parts.some(p => !p.idea && p.notes.length) ? parts.filter(p => !p.idea).flatMap(p => p.notes) : all;
    const grid = opts.grid || Q / 4;
    const key = opts.key === undefined || opts.key === null ? detectKey(own) : opts.key;
    const end = all.reduce((m, n) => Math.max(m, n[1]), 0);
    const ms = buildMeasures(opts.meters, Math.max(end - grid / 2, opts.minEnd || 0));
    const voices = [], layout = [];
    parts.forEach((part, pi) => {
      const fine = opts.triplets !== false, dyn = opts.dynamics ? { levels: opts.levels } : null;
      const wind = isWind(part.name), octave = writtenUp(part.name);
      let staves, spread = null, played = null;
      if (wind || part.tracks.length > 1) {
        played = part.tracks.map(t => quantize(t.notes, ms, grid, fine));
        numberVoices(played, grid, ms, wind);
        spread = spreadVoices(played, part.spread, wind);
      }
      if (spread) {
        const clef = splitStaves(part.name, part.notes, part.clef), horns = isHorn(part.name) && (!part.clef || part.clef === "auto");
        staves = spread.map((slots, i) => {
          const own = played.flatMap(q => q.notes.filter(n => slots.includes(n.layer)));
          const low = own.reduce((t, n) => t + n.p, 0) / own.length < 60;
          return { slots, clef: !i ? clef[0].clef : horns ? low ? "bass" : "treble" : clef[clef.length - 1].clef };
        });
      } else staves = part.low ? [{ clef: "treble", notes: part.notes.filter(n => !part.low.has(n)) }, { clef: "bass", notes: part.notes.filter(n => part.low.has(n)) }]
        : splitStaves(part.name, part.notes, part.clef);
      const ids = staves.map((s, si) => {
        const id = "P" + pi + "S" + si;
        const here = new Set(s.notes);
        const qs = s.slots ? played.map(q => ({ trip: q.trip, notes: q.notes.filter(n => s.slots.includes(n.layer)) }))
          : part.tracks.map(t => quantize(t.notes.filter(n => here.has(n)), ms, grid, fine));
        const data = buildStaff(qs, ms, key, grid, dyn, wind, s.slots, octave);
        voices.push({ id, part: pi, staff: si, staves: staves.length, clef: s.clef, octave, name: si ? "" : part.name,
          tracks: part.tracks.map(t => t.id), spread, most: wind ? LINES : 2, notes: data.notes, data, ids: data.slots.map((_, k) => k ? id + "L" + k : id) });
        return data.layers.length > 1 ? "(" + voices[voices.length - 1].ids.join(" ") + ")" : id;
      });
      layout.push(ids.length > 1 ? "{" + ids.join(" ") + "}" : ids[0]);
    });
    const plain = s => String(s).replace(/["\\%\r\n]/g, "");
    const lines = ["X:1", "T:" + plain(opts.title || ""), `M:${ms[0].num}/${ms[0].den}`, "L:1/8"];
    if (opts.bpm) lines.push("Q:1/4=" + Math.round(opts.bpm));
    if (voices.length > 1 || voices[0].ids.length > 1) lines.push("%%score " + layout.join(" "));
    lines.push("K:" + KEYS[key]);
    for (const v of voices) v.ids.forEach((id, k) => lines.push(`V:${id} clef=${v.clef}` + (v.name && !k ? ` name="${plain(v.name)}"` : "")));
    // Break systems by how busy the measures are.
    let text = lines.join("\n") + "\n", system = 0, width = 0;
    // About what the names, clefs, key and meter take before the first note.
    const head = Math.max(160, 90 + 9.5 * Math.max(...voices.map(v => plain(v.name || "").length)) + 12 * Math.abs(key));
    const map = [], above = []; // above: the characters of notes with their dynamic over the staff
    let i = 0;
    while (i < ms.length) {
      let j = i, weight = 0;
      while (j < ms.length && (opts.panorama || j - i < 6)) {
        const w = Math.max(4, ...voices.flatMap(v => v.data.layers).map(data => data[j].events + 0.3 * data[j].marks.filter(p => p.heads.some(h => h.sign === "courtesy")).length +
          (opts.lyrics ? data[j].words.join("").length / 6 : 0)));
        if (!opts.panorama && j > i && weight + w > 30) break;
        weight += w; j++;
      }
      for (const [vi, v] of voices.entries()) for (const [n, data] of v.data.layers.entries()) {
        const layer = v.data.slots[n];
        let s = `[V:${v.ids[n]}] `;
        const words = [];
        for (let k = i; k < j; k++) {
          const m = ms[k], p = ms[k - 1];
          if (p && (p.num !== m.num || p.den !== m.den)) s += `[M:${m.num}/${m.den}] `;
          for (const e of data[k].marks) if (v.data.above.get(layer).has(e.a)) above.push(text.length + s.length + e.at);
          for (const e of data[k].marks) map.push({ char: text.length + s.length + e.at, a: e.a, b: e.b,
            notes: e.notes, measure: e.measure, hidden: e.hidden, voice: vi, layer, system });
          s += data[k].abc + (k === ms.length - 1 ? " |]" : " | ");
          words.push(...data[k].words);
        }
        text += s + "\n";
        if (opts.lyrics && words.some(w => w !== "*")) text += "w: " + words.join(" ") + "\n";
      }
      width = Math.max(width, weight * 33 + head);
      i = j; system++;
    }
    const lead = voices.filter(v => parts[v.part].idea).length;
    if (!lead) return { abc: text, key, measures: ms, map, above, voices, drawn: voices, width, over: null };
    return { abc: text, key, measures: ms, map: map.filter(m => m.voice >= lead).map(m => ({ ...m, voice: m.voice - lead })), above,
      voices: voices.slice(lead), drawn: voices, width,
      over: { staves: lead, lines: voices.slice(0, lead).flatMap(v => v.ids).length, map: map.filter(m => m.voice < lead) } };
  }

  // For abcjs to call between reading and drawing: where only one voice of a
  // staff sounds, its stems go both ways as usual.
  function setStems(tune, { drawn: voices, above }) {
    const high = new Set(above);
    const measure = voices.map(v => v.ids.map(() => 0));
    for (const line of tune.lines) (line.staff || []).forEach((staff, i) => {
      if (voices[i] && voices[i].ids.length > 1) staff.voices.forEach((voice, k) => {
        const out = [];
        let fresh = true;
        for (const e of voice) {
          if (e.el_type === "note") {
            const stem = voices[i].data.layers[k][measure[i][k]].stem, outside = (e.decoration || []).filter(d => /^(staccato|tenuto|accent)$/.test(d));
            let over = false;
            for (let c = e.startChar; above.length && c < e.endChar; c++) over = over || high.has(c);
            if (over || stem !== "auto") e.positioning = { ornamentPosition: stem === "down" ? "below" : "above", volumePosition: over ? "above" : "below", dynamicPosition: "below" };
            // Articulations of divided voices go outside the stems. An ornament we
            // never write keeps room for each until the page moves them there.
            // Beams can make stems longer, so short notes get a little more.
            if (stem !== "auto" && outside.length) for (let n = outside.length + (e.duration < 0.25 ? 2 : 0); n; n--) e.decoration.push("wedge");
          }
          if (fresh && e.el_type === "note") {
            out.push({ el_type: "stem", direction: voices[i].data.layers[k][measure[i][k]].stem });
            fresh = false;
          }
          if (e.el_type === "bar") { measure[i][k]++; fresh = true; }
          out.push(e);
        }
        staff.voices[k] = out;
      });
    });
  }

  root.Score = { buildMeasures, quantize, setStems, group, groupName, scoreOrder, parseName, baseName, instrument, isHorn, writtenUp, LEVELS, levelOf, shapeOf, toABC, detectKey, splitStaves, spell, setSigns, signOf, cleanLyric, keyAlter, KEYS, _test: { quantize, buildMeasures, spell, keyAlter } };
})(typeof module === "object" ? module.exports : window);
