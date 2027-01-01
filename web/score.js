// Turns note lists into ABC notation. Times are in ticks, 960 per quarter.
(function(root) {
  const Q = 960;
  const LETTERS = ["F", "C", "G", "D", "A", "E", "B"]; // line of fifths, F = -1
  const KEYS = { "-7":"Cb","-6":"Gb","-5":"Db","-4":"Ab","-3":"Eb","-2":"Bb","-1":"F",
    "0":"C","1":"G","2":"D","3":"A","4":"E","5":"B","6":"F#","7":"C#" };
  const mod = (a, b) => ((a % b) + b) % b;

  const MARKS = { "Staccato": ".", "Tenuto": "!tenuto!", "Accent": "!accent!", "Trill": "!trill!",
    "Trill Major": "!trill!", "Trill Minor": "!trill!", "Tremolo": "!///!", "Harmonics": "!open!",
    "Stopped": "!+!", "Breath": "!breath!" };
  const TEXTS = { "Portamento": "port.", "Scoop": "scoop", "Doit": "doit", "Fall": "fall" };
  // Techniques stay in force, so they are written only where they change.
  const TECHNIQUES = [
    { off: "arco", names: { "Pizz.": "pizz.", "C. Legno": "col legno", "Arco": "" } },
    { off: "ord.", names: { "Bridge": "sul pont.", "Fingerb.": "sul tasto", "Center": "" } },
    { off: "senza sord.", names: { "Con Sordino": "con sord.", "Cup": "cup mute", "Stem": "stem mute",
      "Straight": "straight mute", "Senza Sordino": "" } }];
  const LEVELS = { pp: 0, p: 0.2, mp: 0.4, mf: 0.6, f: 0.8, ff: 1 };

  // Nearest named level. Stays on the current one for small differences, so
  // expressive note-to-note variation doesn't cover the page in markings.
  function levelOf(value, levels, current) {
    const list = Object.entries(levels || LEVELS).sort((a, b) => a[1] - b[1]);
    const gap = (list[list.length - 1][1] - list[0][1]) / (list.length - 1);
    if (current && Math.abs(value - (levels || LEVELS)[current]) <= 0.7 * gap) return current;
    return list.reduce((a, b) => Math.abs(b[1] - value) < Math.abs(a[1] - value) ? b : a)[0];
  }

  // Finds gradual changes over three or more notes: runs that keep rising or
  // falling. Even steps count from one level; uneven ones need to go further,
  // so ordinary expressive variation isn't mistaken for a hairpin.
  function findHairpins(heads, values, levels) {
    const all = Object.values(levels || LEVELS), gap = (Math.max(...all) - Math.min(...all)) / (all.length - 1);
    const found = [];
    let i = 0;
    while (i + 1 < heads.length) {
      const dir = Math.sign(values[i + 1] - values[i]);
      let j = i;
      while (j + 1 < heads.length && values[j] !== null && values[j + 1] !== null &&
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

  const KNOWN = new Set([...Object.keys(MARKS), ...Object.keys(TEXTS), "Slur",
    ...TECHNIQUES.flatMap(t => Object.keys(t.names))]);

  // Returns, per quantized note, the ABC to write before it and slur ends.
  function markings(notes, grid, dyn) {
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
    const hairpins = dyn ? findHairpins(heads, values, dyn.levels) : [];
    heads.forEach((h, i) => {
      const text = [];
      TECHNIQUES.forEach((t, k) => {
        const name = Object.keys(t.names).find(x => t.names[x] && h.arts.has(x));
        const label = name ? t.names[name] : "";
        if (label !== now[k]) { text.push(label || t.off); now[k] = label; }
      });
      for (const a of h.arts) {
        if (TEXTS[a]) text.push(TEXTS[a]);
        else if (!KNOWN.has(a)) text.push(a.toLowerCase().replace(/["\\%]/g, ""));
      }
      const next = heads[i + 1];
      const joins = h.arts.has("Slur") && next && next.on - h.off <= grid;
      let s = "";
      if (joins && !open) { open = h; s = "("; }
      else if (!joins && open) { ends.set(h.notes[0], true); open = null; }
      s += text.length ? '"^' + text.join(", ") + '"' : "";
      s += [...new Set([...h.arts].map(a => MARKS[a]).filter(Boolean))].join("");
      if (dyn && values[i] !== null) {
        const starts = hairpins.find(p => p.from === i), ending = hairpins.find(p => p.to === i);
        if (!hairpins.some(p => p.from < i && i < p.to)) {
          const to = levelOf(values[i], dyn.levels, starts || ending ? null : level);
          if (to !== level || ending) s += "!" + to + "!";
          level = to;
        }
      }
      if (s) pre.set(h.on, s);
    });
    return { pre, ends, hairpins: hairpins.map(p => ({ on: heads[p.from].on, to: heads[p.to].on, sign: p.sign })) };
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
    let best = 0, score = 0.01;
    for (let k = 0; k < 12; k++) {
      const fifths = mod(k * 7 + 5, 12) - 5; // -5..6
      const a = corr(maj, k), b = corr(min, mod(k + 9, 12)); // relative minor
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

  function abcPitch(pitch, key, acc, tiedIn, written) {
    const { letter, alter, octave } = spell(pitch, key, written);
    const id = letter + octave;
    const current = id in acc ? acc[id] : keyAlter(letter, key);
    let s = "";
    if (alter !== current && !tiedIn) {
      s = alter === 0 ? "=" : (alter > 0 ? "^" : "_").repeat(Math.abs(alter));
      acc[id] = alter;
    }
    s += octave >= 5 ? letter.toLowerCase() + "'".repeat(octave - 5) : letter + ",".repeat(4 - octave);
    return s;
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
      const prev = last[n.p];
      if (prev && prev.off > n.on) prev.off = n.on;
      last[n.p] = n;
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

  // Returns per-measure ABC and lyric tokens for one staff.
  function staffMeasures(q, ms, key, grid, dyn) {
    const { notes, trip } = q;
    const { pre, ends, hairpins } = markings(notes, grid, dyn);
    const cuts = new Set();
    for (const n of notes) { cuts.add(n.on); cuts.add(n.off); }
    for (const m of ms) { cuts.add(m.start); cuts.add(m.end); }
    const times = [...cuts].sort((a, b) => a - b);
    const out = ms.map(() => ({ abc: "", words: [], events: 0, marks: [] }));
    let next = 0, active = [], mi = 0, acc = {}, tripLeft = 0;
    const segs = [];
    for (let i = 0; i + 1 < times.length; i++) {
      const t = times[i];
      active = active.filter(n => n.off > t);
      while (next < notes.length && notes[next].on <= t) active.push(notes[next++]);
      const prev = segs[segs.length - 1];
      if (!active.length && prev && !prev.notes.length && !ms.some(m => m.start === t)) prev.b = times[i + 1];
      else segs.push({ a: t, b: times[i + 1], notes: active.slice() });
    }
    // Lay out triplet groups so the "(3" count is known.
    const pieces = [];
    for (const s of segs) {
      while (mi + 1 < ms.length && ms[mi].end <= s.a) mi++;
      const m = ms[mi];
      if (s.a >= m.end) continue;
      for (const p of splitSpan(s.a, s.b, m, trip, !s.notes.length)) pieces.push({ mi, notes: s.notes, ...p });
    }
    let lastM = -1;
    pieces.forEach((p, i) => {
      const m = ms[p.mi], o = out[p.mi];
      if (p.mi !== lastM) { acc = {}; lastM = p.mi; }
      const beatLen = p.trip ? Q : m.beat;
      if (o.abc && (p.a - m.start) % beatLen === 0) o.abc += " ";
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
      const len = fraction(p.trip ? (p.b - p.a) * 1.5 : p.b - p.a);
      o.events++;
      const fresh = p.notes.filter(n => n.on === p.a);
      if (fresh.length && pre.has(p.a)) o.abc += pre.get(p.a);
      o.marks.push({ at: o.abc.length, a: p.a, b: p.b, notes: p.notes, measure: p.mi });
      if (!p.notes.length) {
        // abcjs resizes "z8" to the opening meter, so avoid it in mixed-meter scores.
        o.abc += len === "8" && ms[0].end !== 4 * Q ? "z4z4" : "z" + len;
        return;
      }
      const heads = p.notes.slice().sort((x, y) => x.p - y.p)
        .filter((n, j, arr) => !j || arr[j - 1].p !== n.p)
        .map(n => abcPitch(n.p, key, acc, n.on < p.a, n.raw[8]) + "\u0000" + (n.off > p.b ? "-" : ""));
      o.abc += heads.length === 1 ? heads[0].replace("\u0000", len)
        : "[" + heads.map(h => h.replace("\u0000", "")).join("") + "]" + len;
      o.abc += ")".repeat(p.notes.filter(n => ends.has(n) && n.off <= p.b).length);
      const sung = fresh.find(n => cleanLyric(n.lyric));
      o.words.push(sung ? cleanLyric(sung.lyric) : "*");
    });
    out.hairpins = hairpins;
    return out;
  }

  function splitStaves(name, notes, clef) {
    if (clef === "grand") return [
      { clef: "treble", notes: notes.filter(n => n[2] >= 60) },
      { clef: "bass", notes: notes.filter(n => n[2] < 60) }];
    if (clef && clef !== "auto") return [{ clef, notes }];
    const ps = notes.map(n => n[2]).sort((a, b) => a - b);
    const at = f => ps[Math.floor((ps.length - 1) * f)];
    if (!ps.length) return [{ clef: "treble", notes }];
    // Instruments that read one staff keep their usual clef, whatever their range.
    if (/viola(?! da)/i.test(name)) return [{ clef: "alto", notes }];
    if (/violin|flute|piccolo|oboe|clarinet|horn|trumpet|cornet|sax|soprano/i.test(name)) return [{ clef: "treble", notes }];
    if (/cello|bass|trombone|tuba/i.test(name)) return [{ clef: "bass", notes }];
    if (at(0.15) < 55 && at(0.85) > 65) return [
      { clef: "treble", notes: notes.filter(n => n[2] >= 60) },
      { clef: "bass", notes: notes.filter(n => n[2] < 60) }];
    return [{ clef: at(0.5) < 57 ? "bass" : "treble", notes }];
  }

  // parts: [{name, notes}], opts: {meters, bpm, grid, triplets, key, lyrics, title}
  function toABC(parts, opts) {
    const all = parts.flatMap(p => p.notes);
    const grid = opts.grid || Q / 4;
    const key = opts.key === undefined || opts.key === null ? detectKey(all) : opts.key;
    const end = all.reduce((m, n) => Math.max(m, n[1]), 0);
    const ms = buildMeasures(opts.meters, Math.max(end - grid / 2, opts.minEnd || 0));
    const voices = [], layout = [];
    parts.forEach((part, pi) => {
      const staves = splitStaves(part.name, part.notes, part.clef);
      const ids = staves.map((s, si) => {
        const id = "P" + pi + "S" + si;
        const q = quantize(s.notes, ms, grid, opts.triplets !== false);
        voices.push({ id, part: pi, staff: si, staves: staves.length, clef: s.clef, name: si ? "" : part.name,
          notes: q.notes, data: staffMeasures(q, ms, key, grid, opts.dynamics ? { levels: opts.levels } : null) });
        return id;
      });
      layout.push(ids.length > 1 ? "{" + ids.join(" ") + "}" : ids[0]);
    });
    const plain = s => String(s).replace(/["\\%\r\n]/g, "");
    const lines = ["X:1", "T:" + plain(opts.title || ""), `M:${ms[0].num}/${ms[0].den}`, "L:1/8"];
    if (opts.bpm) lines.push("Q:1/4=" + Math.round(opts.bpm));
    if (voices.length > 1) lines.push("%%score " + layout.join(" "));
    lines.push("K:" + KEYS[key]);
    for (const v of voices) lines.push(`V:${v.id} clef=${v.clef}` + (v.name ? ` name="${plain(v.name)}"` : ""));
    // Break systems by how busy the measures are.
    let text = lines.join("\n") + "\n", system = 0, width = 0;
    const map = [];
    let i = 0;
    while (i < ms.length) {
      let j = i, weight = 0;
      while (j < ms.length && (opts.panorama || j - i < 6)) {
        const w = Math.max(4, ...voices.map(v => v.data[j].events +
          (opts.lyrics ? v.data[j].words.join("").length / 6 : 0)));
        if (!opts.panorama && j > i && weight + w > 30) break;
        weight += w; j++;
      }
      for (const [vi, v] of voices.entries()) {
        let s = `[V:${v.id}] `;
        const words = [];
        for (let k = i; k < j; k++) {
          const m = ms[k], p = ms[k - 1];
          if (p && (p.num !== m.num || p.den !== m.den)) s += `[M:${m.num}/${m.den}] `;
          for (const e of v.data[k].marks) map.push({ char: text.length + s.length + e.at, a: e.a, b: e.b,
            notes: e.notes, measure: e.measure, voice: vi, system });
          s += v.data[k].abc + (k === ms.length - 1 ? " |]" : " | ");
          words.push(...v.data[k].words);
        }
        text += s + "\n";
        if (opts.lyrics && words.some(w => w !== "*")) text += "w: " + words.join(" ") + "\n";
      }
      width = Math.max(width, weight * 33 + 160);
      i = j; system++;
    }
    return { abc: text, key, measures: ms, map, voices, width };
  }

  root.Score = { LEVELS, levelOf, toABC, detectKey, splitStaves, spell, keyAlter, KEYS, _test: { quantize, buildMeasures, spell, keyAlter } };
})(typeof module === "object" ? module.exports : window);
