// Puts notes that were heard on the beat and on the keyboard. It takes { start, end, pitch, sure }
// in seconds, from pitch.js or anything else that hears or reports notes, and returns
// { notes: [{ on, off, pitch, other, heard }], late, octaves } in ticks. Pure, so it can be
// done again with other choices, and it also loads in Node.
const Rhythm = (() => {
  const QUARTER = 960, SHARP = [0, 2, 4, 5, 7, 9, 11];

  // Seconds of a take to ticks, from the time of each beat. A steady click is "steady";
  // beats that come and go are { ticks: [...], seconds: [...] }.
  const steady = (bpm, from) => ({ tick: s => from + s * bpm / 60 * QUARTER, perSecond: () => bpm / 60 * QUARTER });
  function beats({ ticks, seconds }) {
    const at = s => { let k = 1; while (k < seconds.length - 1 && seconds[k] <= s) k++; return k; };
    const rate = k => (ticks[k] - ticks[k - 1]) / (seconds[k] - seconds[k - 1]);
    return { tick: s => ticks[at(s) - 1] + (s - seconds[at(s) - 1]) * rate(at(s)), perSecond: s => rate(at(s)) };
  }

  // The places near a time where a note may begin, each with what it costs. Places on the
  // beat are likelier than those between, and so are the two halves of a beat.
  function places(tick, perSecond, { from, shortest, triplets, blur: seconds }) {
    const blur = seconds * perSecond, out = new Map();
    const add = (t, price, third) => {
      if (t < from) return;
      const cost = ((tick - t) / blur) ** 2 / 2 + price, old = out.get(t);
      if (!old || cost < old.cost) out.set(t, { t, cost, third, plain: !(t % QUARTER), fine: t % 480 !== 0 });
    };
    for (const [grid, price, third] of [[QUARTER, 0, false], [480, 0.5, false], [240, 1.7, false], [120, 3.5, false], ...(triplets ? [[320, 2, true]] : [])])
      if (third || grid >= shortest || grid === QUARTER) for (let k = -2, mid = Math.round(tick / grid); k <= 2; k++) add((mid + k) * grid, price, third);
    return [...out.values()];
  }

  function onsets(list, time, options) {
    let before = null;
    const rows = [];
    for (const n of list) {
      const row = places(time.tick(n.start), time.perSecond(n.start), options);
      for (const p of row) {
        p.back = null;
        if (!before) { p.total = p.cost; continue; }
        p.total = Infinity;
        for (const q of before) if (q.t < p.t) {
          // A beat is divided in two or in three, not both.
          const mixed = Math.floor(p.t / QUARTER) === Math.floor(q.t / QUARTER) && !p.plain && !q.plain && p.third !== q.third;
          // Once it is, more of the same is no surprise.
          const alike = Math.floor(p.t / QUARTER) === Math.floor(q.t / QUARTER) && p.fine && q.fine && p.third === q.third;
          const total = q.total + p.cost + (mixed ? 8 : alike ? -1.5 : 0);
          if (total < p.total) { p.total = total; p.back = q; }
        }
      }
      const open = row.filter(p => p.total < Infinity);
      if (!open.length) { rows.push(null); continue; } // no room left: the note is too short for the grid
      rows.push(open); before = open;
    }
    const out = new Array(list.length).fill(null);
    let p = before && before.reduce((a, b) => b.total < a.total ? b : a);
    const cost = p ? p.total : 0;
    for (let k = rows.length - 1; k >= 0; k--) if (rows[k]) { out[k] = p.t; p = p.back; }
    return { out, cost };
  }

  // The same, with the unevenness of the singer that explains the take best.
  const BLURS = [0.02, 0.03, 0.045, 0.065, 0.09];
  function settle(list, make, limits, usual, exact) {
    return BLURS.map(blur => {
      const options = { ...limits, blur }, late = exact ? usual : lateness(list, make, options, usual), { out, cost } = onsets(list, make(late), options);
      return { out, late, cost: cost + list.length * Math.log(blur) + Math.log(blur / 0.045) ** 2 * 2 };
    }).reduce((a, b) => b.cost < a.cost ? b : a);
  }

  // How much later than the click everything came, which depends on the microphone, the
  // headphones and the singer. "usual" is what it was before.
  function lateness(list, make, options, usual) {
    if (list.length < 4) return usual;
    let best = usual, least = Infinity;
    for (let k = -15; k <= 15; k++) {
      const late = usual + k / 100, time = make(late);
      const cost = list.reduce((s, n) => s + Math.min(...places(time.tick(n.start), time.perSecond(n.start), { ...options, from: -Infinity }).map(p => p.cost)), 0) + (k / 8) ** 2 / 2;
      if (cost < least) { least = cost; best = late; }
    }
    return best;
  }

  // ---- Pitch ----

  // The nearest note names, where those of the key are a little nearer than others.
  function names(pitch, key) {
    const list = [];
    for (let p = Math.floor(pitch) - 1; p <= Math.floor(pitch) + 2; p++) list.push({ p, cost: Math.abs(pitch - p) + (key === null || SHARP.includes(((p - key * 7) % 12 + 12) % 12) ? 0 : 0.12) });
    return list.sort((a, b) => a.cost - b.cost);
  }
  // How far the whole take is from concert pitch, in semitones.
  function tuning(list, key) {
    let best = 0, least = Infinity;
    for (let k = -45; k <= 45; k += 3) {
      const cost = list.reduce((s, n) => s + Math.min(0.6, n.end - n.start) * names(n.pitch - k / 100, key)[0].cost, 0) + Math.abs(k) / 100 * 0.05 * list.length * 0.3;
      if (cost < least - 1e-9) { least = cost; best = k / 100; }
    }
    return best;
  }

  // options: from (the tick where the take begins), bpm or beats, shortest (ticks), triplets,
  // key (sharps or -flats, or null), middle (the pitch around which the part lies, or null), late (seconds).
  function write(heard, options) {
    const { bpm, from = 0, shortest = 240, triplets = true, key = null, middle = null, late: usual = 0, exact = false } = options;
    const make = late => { const t = options.beats ? beats(options.beats) : steady(bpm, from); return { tick: s => t.tick(s - late), perSecond: s => t.perSecond(s - late) }; };
    const limits = { from, shortest, triplets }, list = heard.filter(n => make(usual).tick(n.end) > from + 60);
    const { out, late } = settle(list, make, limits, usual, exact), time = make(late);
    const off = exact ? 0 : tuning(list, key), notes = [];
    const sorted = list.map(n => n.pitch - off).sort((a, b) => a - b), mean = sorted[sorted.length >> 1];
    // People sing where their voice is. The part may lie some octaves away.
    const octaves = middle === null || !list.length || Math.abs(middle - mean) < 7 ? 0 : Math.round((middle - mean) / 12);
    list.forEach((n, k) => {
      if (out[k] === null) return;
      const [a, b] = names(n.pitch - off, key), doubt = !exact && b.cost - a.cost < 0.3;
      notes.push({ on: out[k], pitch: a.p + 12 * octaves, other: doubt ? b.p + 12 * octaves : null, heard: n });
    });
    notes.forEach((n, k) => {
      const next = notes[k + 1], rate = time.perSecond(n.heard.end), end = time.tick(n.heard.end);
      // Singers leave a note early to breathe, so a rest is written only for a real silence.
      if (next && (next.on - end) < Math.max(0.28 * rate, 0.45 * QUARTER)) { n.off = next.on; return; }
      const reach = end + 0.1 * rate, grid = reach - n.on < 480 ? Math.max(shortest, 240) : 480;
      const choices = [Math.floor(reach / grid) * grid, Math.ceil(reach / grid) * grid].filter(t => t > n.on);
      const price = t => Math.abs(t - reach) + (t % QUARTER ? 130 : 0);
      n.off = choices.length ? choices.reduce((a, b) => price(b) < price(a) ? b : a) : n.on + grid;
      if (next) n.off = Math.min(n.off, next.on);
    });
    return { notes, late, octaves };
  }

  return { write, names, tuning };
})();
if (typeof module !== "undefined") module.exports = Rhythm;
