// Reduces all tracks to chords and the notes that are at odds with them. Pure, and also loads in Node.
// Times are in ticks, 960 per quarter.
//
//   Reduction.reduce({ tracks: [{ id, name, notes }], meters, grid, triplets, chords })   chords as Harmony finds them
//     -> { chords: [{ from, to, heads: [head] }], dissonances, rest: [head] }
//   head        { t, p, alter, of: [{ track, raw }] }, a pitch and every note that plays it there
//   dissonance  a head with { chord: index, kind, resolved, ways: [{ t, p, track, other, before, after }] }
// A way is where one track takes the note: t and p are null if it doesn't resolve, before and after
// are the pitches around it, and other is set where another track has the resolution.
// It may resolve into another dissonance, which then has its own way on. rest is every other note.
(function(root) {
  const node = typeof module === "object", Score = node ? require("./score.js").Score : root.Score, Harmony = node ? require("./harmony.js").Harmony : root.Harmony;
  const Q = 960, step = d => Math.abs(d) === 1 || Math.abs(d) === 2, by = (list, of) => list.length ? list.reduce((a, b) => of(b) < of(a) ? b : a) : null;

  function reduce({ tracks, meters, grid = Q / 4, triplets = true, chords }) {
    const end = tracks.reduce((m, t) => t.notes.reduce((x, n) => Math.max(x, n[1]), m), 0), ms = Score.buildMeasures(meters, end);
    const lines = tracks.filter(Harmony.pitched).map(t => ({ track: t.id, notes: Score.quantize(t.notes, ms, grid, triplets).notes })).filter(l => l.notes.length);
    const at = t => { let lo = 0, hi = chords.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (chords[mid].from <= t) lo = mid; else hi = mid - 1; } return lo; };
    const roleIn = (c, p) => (c.members.find(m => m.pc === p % 12) || {}).role;
    const calm = role => role && role !== "seventh" && role !== "ninth";

    // A new inversion, or a seventh that joins, doesn't make a new chord here.
    const triad = c => c.members.slice(0, 3).map(m => m.pc).join(), group = [];
    chords.forEach((c, i) => { const last = chords[i - 1]; group.push(last && c.root !== null && c.root === last.root && triad(c) === triad(last) ? group[i - 1] : i); });
    const endOf = i => { while (i + 1 < chords.length && group[i + 1] === group[i]) i++; return chords[i].to; };

    // Every note, cut where the chord changes under it.
    const all = [];
    for (const line of lines) for (const n of line.notes) {
      n.line = line; n.parts = [];
      for (let c = at(n.on); c < chords.length && chords[c].from < n.off; c++) {
        const t = Math.max(n.on, chords[c].from), part = { n, c, t, to: Math.min(n.off, chords[c].to), p: n.p, held: t > n.on };
        // A note that only just rings on into the next chord isn't meant to belong there.
        if (part.held && part.to - t < Q / 2) continue;
        part.role = roleIn(chords[c], n.p);
        part.calm = calm(part.role);
        n.parts.push(part); all.push(part);
      }
    }
    // Where no chord is clear, the later of two notes that clash is the dissonance, or the higher.
    const inChord = chords.map(() => []);
    for (const a of all) inChord[a.c].push(a);
    chords.forEach((c, i) => {
      if (c.root !== null) return;
      const here = inChord[i].sort((a, b) => a.t - b.t || a.p - b.p);
      here.forEach((a, k) => {
        a.calm = true;
        for (let j = k - 1; j >= 0 && a.calm; j--) if (here[j].calm && here[j].to > a.t && [1, 2, 6, 10, 11].includes(Math.abs(a.p - here[j].p) % 12)) a.calm = false;
      });
    });

    // What the same track plays right before and after a note. Of several notes, the nearest.
    const voice = n => n.raw[9] || 1;
    function around(n, later) {
      const list = n.line.notes, slack = Math.min(grid, (n.off - n.on) / 2);
      let found = [], when = null;
      if (later) {
        for (let i = first(list, n.on); i < list.length; i++) {
          const x = list[i];
          if (x.on <= n.on || x.on < n.off - slack) continue;
          if (x.on > n.off + Q || when !== null && x.on > when) break;
          when = x.on; found.push(x);
        }
      } else {
        for (const x of list) {
          if (x.on >= n.on) break;
          if (x.off < n.on - Q || x.off > n.on + grid) continue;
          if (when === null || x.off > when) { when = x.off; found = []; }
          if (x.off === when) found.push(x);
        }
      }
      const own = found.filter(x => voice(x) === voice(n));
      return own.length ? own : found;
    }
    const first = (list, t) => { let lo = 0, hi = list.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid].on < t) lo = mid + 1; else hi = mid; } return lo; };
    const nearest = (list, p) => by(list, x => Math.abs(x.p - p));
    const partAt = (n, t) => n.parts.find(x => x.t === t) || n.parts[0];

    const starts = new Map(); // what each moment brings, in any track
    for (const a of all) if (!a.held) { if (!starts.has(a.t)) starts.set(a.t, []); starts.get(a.t).push(a); }

    function explain(part) {
      const { n, p, role } = part, seventh = role === "seventh" || role === "ninth";
      const back = around(n, false), before = nearest(back, p), same = back.find(x => x.p === p);
      // Repeating the note changes nothing, so look on from the last time it is played.
      let last = n, next = around(n, true);
      for (let x; (x = next.find(x => x.p === p)) && x.on < endOf(part.c) && !partAt(x, x.on)?.calm;) { last = x; next = around(x, true); }
      const ready = part.held || !!same && same.off >= n.on - grid && !!same.parts.length && same.parts[same.parts.length - 1].calm;
      const way = { track: n.line.track, before: part.held ? p : before ? before.p : null, after: null, t: null, p: null, other: null };
      const go = (kind, x, t = x.on) => ({ ...way, kind, t, p: x.p, after: x.p });

      // The chord moves and takes the note in.
      const on = last.parts.find(x => x.t > part.t && x.calm);
      if (on && on.c > part.c) return go(seventh ? role : ready ? "pedal" : "anticipation", last, on.t);

      const down = d => d === -1 || d === -2;
      if (seventh) {
        // It may leave for another note of the chord first, and resolve when the chord does.
        const change = endOf(part.c), entry = n.line.notes.filter(x => x.on >= change && x.on <= change + Q);
        const x = next.find(x => down(x.p - p)) || entry.find(x => x.on === entry[0].on && down(x.p - p));
        way.after = (nearest(next, p) || {}).p ?? null;
        return x ? go(role, x) : elsewhere({ ...way, kind: role }, p, change, down);
      }
      const x = nearest(next.filter(x => step(x.p - p)), p), still = next.find(x => x.p === p);
      const from = before && !ready ? p - before.p : null;
      if (ready && x) return go(x.p < p ? "suspension" : "retardation", x);
      if (still) return go("anticipation", still);
      // The second of two neighbors, which the line reached by a leap from the first.
      if (x && before && before.parts.length && !before.parts[0].calm && around(before, false).some(y => y.p === x.p)) return go("neighbor", x);
      if (x) return go(step(from) ? Math.sign(from) === Math.sign(x.p - p) ? "passing" : "neighbor" : "appoggiatura", x);
      const leap = nearest(next, p);
      way.after = leap ? leap.p : null;
      // Both neighbors of a note, one after the other, and then the note.
      if (leap && !ready && Math.abs(leap.p - p) <= 4 && leap.parts.length && !leap.parts[0].calm) {
        const home = around(leap, true).find(x => step(x.p - p) && step(x.p - leap.p) && (x.p - p) * (x.p - leap.p) < 0);
        if (home) return go("neighbor", home);
      }
      return elsewhere({ ...way, kind: ready ? "suspension" : step(from) ? "escape" : "free" }, p, last.off, step);
    }
    // Another track may take over just as the note ends, at the same height.
    function elsewhere(way, p, t, fits) {
      const x = by((starts.get(t) || []).filter(a => a.calm && a.n.line.track !== way.track && fits(a.p - p)), a => Math.abs(a.p - p));
      return x ? { ...way, other: x.n.line.track, t, p: x.p } : way;
    }

    const heads = new Map(), key = (t, p) => t + "/" + p;
    const head = (map, t, part, more) => {
      const id = key(t, part.p);
      if (!map.has(id)) map.set(id, { t, p: part.p, alter: part.n.raw[8] ?? null, of: [], ...more });
      const h = map.get(id);
      if (!h.of.some(o => o.track === part.n.line.track && o.raw === part.n.raw)) h.of.push({ track: part.n.line.track, raw: part.n.raw });
      return h;
    };

    const odd = new Map(), told = new Set(); // one that is repeated, or returns in an arpeggio, is shown once
    for (const part of all.filter(a => !a.calm).sort((a, b) => a.t - b.t)) {
      const again = [part.n.line.track, group[part.c], part.p].join(), list = part.n.line.notes;
      if (told.has(again) && (part.role || list[first(list, part.n.on) - 1]?.p === part.p)) continue;
      told.add(again);
      const h = head(odd, part.t, part, { chord: part.c, ways: [] });
      h.ways.push(explain(part));
    }
    const list = [...odd.values()];
    for (const h of list) {
      h.ways.sort((a, b) => (a.t === null) - (b.t === null));
      h.resolved = h.ways[0].t !== null;
      h.kind = h.ways[0].kind;
    }
    const out = [];
    chords.forEach((c, i) => {
      if (group[i] !== i) return;
      const own = new Map();
      for (let k = i; group[k] === i; k++) for (const a of inChord[k]) if (a.calm) head(own, c.from, a);
      out.push({ from: c.from, to: endOf(i), heads: [...own.values()].sort((a, b) => a.p - b.p) });
    });
    const rest = new Map();
    for (const a of all) if (!a.held && !odd.has(key(a.t, a.p))) head(rest, a.t, a);
    return { chords: out, dissonances: list, rest: [...rest.values()].sort((a, b) => a.t - b.t || a.p - b.p) };
  }

  root.Reduction = { reduce };
})(typeof module === "object" ? module.exports : window);
