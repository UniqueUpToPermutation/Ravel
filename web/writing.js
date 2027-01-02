// Turns music that Claude writes, in the same words that claude.js uses to show it, into
// notes. What Claude leaves as it was keeps every detail, also those that the words leave out.
const Writing = (() => {
  const Q = 960;
  class Problem extends Error {} // something Claude can act on or pass on
  const SHAPES = { crescendo: [-12, -6, 0], diminuendo: [0, -6, -12], swell: [-12, 0, -12] };
  const NATURAL = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }, SIGNS = { "": 0, "#": 1, b: -1, "##": 2, x: 2, bb: -2 };

  // Times played by hand land near the beat; the small difference isn't music to read.
  const tidy = t => { const near = Math.round(t / 40) * 40; return Math.abs(near - t) <= 12 ? near : t; };
  // Commas and semicolons inside a lyric don't count.
  const split = (text, mark) => text.match(new RegExp(`(?:"[^"]*"|[^${mark}"]|")+`, "g")) || [];

  function pitch(text, where) {
    const m = /^([A-G])(##|#|x|bb|b)?(-?\d)$/.exec(text.replace(/♯/g, "#").replace(/♭/g, "b").replace(/♮/g, ""));
    const p = m ? NATURAL[m[1]] + SIGNS[m[2] || ""] + 12 * (+m[3] + 1) : -1;
    if (p < 0 || p > 127) throw new Problem(`${where}: "${text}" isn't a pitch. Write a capital letter, # or b, and the octave, such as F#4.`);
    return { p, alter: SIGNS[m[2] || ""] };
  }

  // One bar of a track, such as "1 D4+F#4 2 [mf, slur]; 3 A4 2", as groups of notes that sound together.
  function parse(text, m, known, where) {
    const groups = [];
    if (/^\s*(silent|rest)?\.?\s*$/i.test(text)) return groups;
    for (const piece of split(text, ";").map(s => s.trim()).filter(Boolean)) {
      if (/^held from before/.test(piece)) continue; // belongs to the bar where it starts
      const found = /^(\d+(?:\.\d+)?)\s+(\S+)\s+(\d+(?:\.\d+)?)(?:\s*\[(.*)\])?$/.exec(piece);
      if (!found) throw new Problem(`${where}: can't read "${piece}". Write where it starts, the pitch and the length, such as "1 D4+F#4 2 [mf, slur]", with a semicolon between notes. Leave rests out.`);
      const on = m.start + Math.round((+found[1] - 1) * Q), length = Math.round(+found[3] * Q);
      if (on < m.start || on >= m.end) throw new Problem(`${where}: "${piece}" starts outside the bar, which goes from 1 to just before ${(m.end - m.start) / Q + 1}, in quarter notes.`);
      if (length < 20 || length > 64 * Q) throw new Problem(`${where}: the length of "${piece}" doesn't work. It is in quarter notes, up to 64.`);
      const g = { on, off: on + length, pitches: found[2].split("+").map(s => pitch(s, where)), arts: [], level: null, swell: null, voice: null, lyric: null };
      for (const mark of split(found[4] || "", ",").map(s => s.trim()).filter(Boolean)) {
        const swell = /^swell (-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)(?: dB)?$/.exec(mark), voice = /^voice ([1-4])$/.exec(mark), lyric = /^lyric "(.*)"$/.exec(mark);
        if (mark in known.levels) g.level = mark;
        else if (known.articulations.has(mark)) g.arts.push(mark);
        else if (swell) g.swell = swell.slice(1).map(Number);
        else if (Object.hasOwn(SHAPES, mark)) g.swell = SHAPES[mark];
        else if (voice) g.voice = +voice[1];
        else if (lyric) g.lyric = lyric[1];
        else throw new Problem(`${where}: Ravel doesn't know "${mark}". It knows ${[...Object.keys(known.levels), ...known.articulations, ...Object.keys(SHAPES)].join(", ")}, and voice 1 or 2.`);
      }
      groups.push(g);
    }
    return groups;
  }

  // The notes of one bar after the change. "old" are those that start in it now, "before" is the note
  // that precedes it, and "carried" the dynamic that Claude wrote last, which lasts until the next,
  // and whether it was "fresh", not just what was there.
  function notes(groups, old, before, carried, known, where) {
    const free = new Set(old), made = [];
    const wanted = groups.flatMap(g => g.pitches.map(({ p, alter }) => ({ g, p, alter })));
    const take = fits => { for (const w of wanted) if (!w.old) for (const n of free) if (tidy(n[0]) === w.g.on && fits(n, w)) { w.old = n; free.delete(n); break; } };
    take((n, w) => n[2] === w.p && tidy(n[1]) === w.g.off); take((n, w) => n[2] === w.p); take(() => true);
    let { level, fresh } = carried, last = before ? before[6] : null;
    for (const { g, p, alter, old: o } of wanted) {
      let loud = o ? o[6] : last;
      const fits = l => typeof loud === "number" && Score.levelOf(loud, known.levels, l) === l;
      if (g.level) { level = g.level; fresh = !o || !fits(level); }
      // Notes without a dynamic of their own stay so, unless Claude wrote a new one before them.
      if (level && !fits(level) && (!o || fresh || g.level || loud !== null)) loud = known.levels[level];
      if (g.lyric !== null && g.lyric !== (o ? Score.cleanLyric(o[3]).replace(/~/g, " ") : "")) throw new Problem(`${where}: lyrics can't be written yet. Leave them out; notes that stay keep theirs.`);
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), spelled = s => { const x = Score.spell(p, known.key, s); return x.alter === alter; };
      const swell = g.swell && o && o[7] && same(o[7].map(v => Math.round(v)), g.swell.map(v => Math.round(v))) ? o[7] : g.swell;
      const written = o && o[2] === p && spelled(o[8]) ? o[8] : spelled(null) ? null : Math.abs(alter) < 2 ? alter : null;
      const n = [o ? o[0] : g.on, o && tidy(o[1]) === g.off ? o[1] : g.off, p, o ? o[3] : "", o && same(o[4].slice().sort(), [...new Set(g.arts)].sort()) ? o[4] : [...new Set(g.arts)],
        o ? o[5] : -1, loud, swell, written, g.voice];
      made.push(o && same(n, [...o, null, null].slice(0, 10)) ? o : n);
      last = loud;
    }
    return { made, carried: { level, fresh } };
  }

  // A pitch can't start again in a track while it still sounds.
  function collide(after, before) {
    const fresh = after.filter(n => !before.includes(n));
    for (const n of fresh) {
      const other = after.find(x => x !== n && x[2] === n[2] && tidy(x[0]) < tidy(n[1]) && tidy(x[1]) > tidy(n[0]));
      if (other) return { n, other };
    }
    return null;
  }

  // The shortest note value that the page has to show for these notes.
  function finest(list, measures) {
    let grid = Infinity;
    for (const n of list) {
      const m = measures.find(m => n[0] < m.end);
      for (const t of [n[0] - m.start, n[1] - n[0]]) if (t % 120 === 0) grid = Math.min(grid, t % 240 ? 120 : t % 480 ? 240 : 480);
    }
    return grid;
  }

  return { Problem, tidy, parse, notes, collide, finest };
})();
