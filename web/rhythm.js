// Puts notes that were heard on the beat and on the keyboard. It takes { start, end, pitch, sure }
// in seconds, from pitch.js, piano.rs or anything else that hears or reports notes, and returns
// { notes: [{ on, off, pitch, other, heard }], late, octaves } in ticks. Pure, so it can be
// done again with other choices, and it also loads in Node.
const Rhythm = (() => {
  const QUARTER = 960, SHARP = [0, 2, 4, 5, 7, 9, 11], foreign = step => SHARP.includes(step) ? 0 : step === 8 ? 0.5 : 1;

  // Seconds of a take to ticks, from the time of each beat. A steady click is "steady";
  // beats that come and go are { ticks: [...], seconds: [...] }.
  const steady = (bpm, from) => ({ tick: s => from + s * bpm / 60 * QUARTER, perSecond: () => bpm / 60 * QUARTER });
  function beats({ ticks, seconds }) {
    const at = s => { let a = 1, b = seconds.length - 1; while (a < b) { const k = a + b >> 1; if (seconds[k] <= s) a = k + 1; else b = k; } return a; };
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

  // joins, if given, says for each note how likely it only goes on with the one before, as from "slides". Such a note gets "joined"
  // in place of a tick where that explains the take better than one more beginning does.
  function onsets(list, time, options, joins = null) {
    let before = null;
    const rows = [];
    list.forEach((n, k) => {
      const row = places(time.tick(n.start), time.perSecond(n.start), options), sure = joins ? joins[k] : Infinity;
      if (sure < Infinity) for (const p of row) p.cost += Math.log(1 + Math.exp(-sure));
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
      if (before && sure < Infinity) {
        const least = before.reduce((m, q) => Math.min(m, q.total), Infinity) + 6; // what costs more than that never comes back
        for (const q of before) if (q.total < least) row.push({ t: q.t, plain: q.plain, third: q.third, fine: q.fine, back: q, joined: true, total: q.total + Math.log(1 + Math.exp(sure)) + JOINED });
      }
      const open = row.filter(p => p.total < Infinity);
      if (!open.length) return void rows.push(null); // no room left: the note is too short for the grid
      rows.push(open); before = open;
    });
    const out = new Array(list.length).fill(null);
    let p = before && before.reduce((a, b) => b.total < a.total ? b : a);
    const cost = p ? p.total : 0;
    for (let k = rows.length - 1; k >= 0; k--) if (rows[k]) { out[k] = p.joined ? "joined" : p.t; p = p.back; }
    return { out, cost };
  }

  // The same, with the unevenness of the singer that explains the take best.
  const JOINED = 2, FINER = 2, THIRDS = 4;
  const BLURS = [0.02, 0.03, 0.045, 0.065, 0.09];
  function settle(list, make, limits, usual, exact, joins) {
    return BLURS.map(blur => {
      const options = { ...limits, blur }, late = exact ? usual : lateness(list, make, options, usual), { out, cost } = onsets(list, make(late), options, joins);
      return { out, late, cost: cost + list.length * Math.log(blur) + Math.log(blur / 0.045) ** 2 * 2 };
    }).reduce((a, b) => b.cost < a.cost ? b : a);
  }

  const grids = limits => [480, 240, 120].filter((g, k) => g >= limits.shortest || !k).flatMap((shortest, k) => (limits.triplets ? [false, true] : [false]).map(triplets => ({ shortest: Math.max(shortest, limits.shortest), triplets, price: FINER * k + THIRDS * triplets })));
  // A voice keeps to simple rhythms. Shorter notes and triplets have to explain the take better by so much, all in all.
  function simplest(list, make, limits, usual, exact, joins) {
    if (limits.quick) return settle(list, make, limits, usual, exact, joins);
    const ways = grids(limits);
    return ways.map(w => { const r = settle(list, make, { ...limits, ...w }, usual, exact, joins); return { ...r, grid: w.shortest, cost: r.cost + w.price }; }).reduce((a, b) => b.cost < a.cost ? b : a);
  }

  // How likely each note is a beginning of its own, and not a slide into the next one or the voice settling, as the logarithm of
  // the odds. Fitted to 40 songs whose notes were written down by two listeners. Only what was sung, which has "dip", is judged.
  function slides(list) {
    return list.map((n, k) => {
      const a = list[k - 1], c = list[k + 1], far = a ? Math.abs(n.pitch - a.pitch) : 0;
      if (!a || n.dip === undefined || n.start - a.end > 0.1) return Infinity;
      const long = a.end - a.start, scoop = long < 0.2 && far < 1.6 && (k === 1 || a.start - list[k - 2].end > 0.1), tail = n.end - n.start < 0.2 && far < 1.6 && (!c || c.start - n.end > 0.1);
      return -1.2 + 0.65 * Math.min(2.5, far) + 0.28 * Math.min(15, n.dip) + 2.7 * Math.min(0.5, long) - (scoop ? 0.4 : 0) - (tail ? n.end - n.start < 0.13 ? 2 : 0.5 : 0) - (far < 0.6 && n.dip < 4 ? 3 : 0);
    });
  }

  // How much later than the click everything came, which depends on the microphone, the
  // headphones and the singer. "usual" is what it was before.
  function lateness(list, make, options, usual) {
    if (list.length < 4) return usual;
    if (list.length > 300) list = list.filter((n, k) => k % Math.ceil(list.length / 300) === 0); // enough to tell
    let best = usual, least = Infinity;
    for (let k = -15; k <= (options.fresh ? 35 : 15); k++) { // wireless headphones can be a third of a second late
      const late = usual + k / 100, time = make(late);
      const cost = list.reduce((s, n) => s + Math.min(...places(time.tick(n.start), time.perSecond(n.start), { ...options, from: -Infinity }).map(p => p.cost)), 0) + (options.fresh && k > 0 ? k / 20 : (k / 8) ** 2 / 2);
      if (cost < least) { least = cost; best = late; }
    }
    return best;
  }

  // ---- Chords and hands ----

  // Notes struck together, which never fall on quite the same moment.
  function chords(list, shortest, perSecond) {
    const out = [];
    for (const n of [...list].sort((a, b) => a.start - b.start)) {
      const c = out[out.length - 1], near = Math.min(0.07, 0.45 * shortest / perSecond(n.start));
      if (c && n.start - c.notes[0].start <= near && !c.notes.some(m => m.pitch === n.pitch)) c.notes.push(n);
      else out.push({ notes: [n] });
    }
    for (const c of out) { c.start = c.notes.reduce((s, n) => s + n.start, 0) / c.notes.length; c.end = Math.max(...c.notes.map(n => n.end)); }
    return out;
  }

  // Shares each chord out between two hands, as the cheapest way through the whole take: a hand
  // reaches about a tenth, moves as little as it can, and the right one plays above the left.
  // Returns how many of a chord's notes, from the lowest, are for the left hand.
  function hands(list) {
    const rows = [], mean = a => a.reduce((s, n) => s + n.pitch, 0) / a.length, wide = a => Math.max(0, a[a.length - 1].pitch - a[0].pitch - 15);
    let before = [{ cost: 0, left: 48, right: 72, leftAt: -9, rightAt: -9, leftEnd: -9, rightEnd: -9 }];
    for (const c of list) {
      const notes = [...c.notes].sort((a, b) => a.pitch - b.pitch), row = [];
      for (let k = 0; k <= notes.length; k++) {
        const own = [notes.slice(0, k), notes.slice(k)];
        let best = null;
        for (const q of before) {
          const p = { k, back: q, cost: q.cost, left: q.left, right: q.right, leftAt: q.leftAt, rightAt: q.rightAt, leftEnd: q.leftEnd, rightEnd: q.rightEnd };
          for (const [side, a] of [["left", own[0]], ["right", own[1]]]) if (a.length) {
            const at = mean(a), since = Math.min(1, (c.start - q[side + "At"]) / 2);
            p.cost += Math.max(0, Math.abs(at - q[side]) - 4) / 5 * (1 - 0.6 * since) + wide(a) * 2 + Math.max(0, a.length - 5) * 9
              + (side === "left" ? Math.max(0, at - 62) : Math.max(0, 58 - at)) / 5;
            // A hand that still holds something is less free to play.
            p.cost += 2.5 * Math.min(1, Math.max(0, q[side + "End"] - c.start - 0.1) / 0.4);
            if (Math.abs(q[side + "End"] - c.start) < 0.15) p.cost -= 0.9; // it likely goes on
            p[side] = at; p[side + "At"] = c.start; p[side + "End"] = a[a.length >> 1].end;
          }
          // Hands don't cross without need.
          p.cost += Math.max(0, p.left - p.right + 9) / 4;
          if (!best || p.cost < best.cost) best = p;
        }
        row.push(best);
      }
      rows.push(row); before = row;
    }
    const out = new Array(list.length).fill(0);
    let p = before.reduce((a, b) => b.cost < a.cost ? b : a);
    for (let k = rows.length - 1; k >= 0; k--) { out[k] = p.k; p = p.back; }
    return out;
  }

  // ---- Tapped beats ----

  // Finds the beats from taps along with a take. People tap a little early or late, all in all
  // and each time, so a beat goes to the notes played there, if there are any.
  function tapped(taps, starts) {
    if (taps.length < 2) return null;
    const near = s => { let a = 0, b = starts.length; while (a < b) { const k = a + b >> 1; if (starts[k] < s) a = k + 1; else b = k; } return [starts[a - 1], starts[a]].filter(x => x !== undefined).sort((x, y) => Math.abs(x - s) - Math.abs(y - s))[0]; };
    const off = taps.map(t => t - (near(t) ?? Infinity)).filter(d => Math.abs(d) < 0.16).sort((a, b) => a - b), usual = off.length > 3 ? off[off.length >> 1] : 0;
    const out = [];
    taps.forEach((t, k) => {
      const at = t - usual, beat = k ? t - taps[k - 1] : taps[1] - t, note = near(at), fit = note !== undefined && Math.abs(note - at) < Math.min(0.09, beat / 5) ? note : at;
      if (!out.length || fit > out[out.length - 1] + 0.1) out.push(fit);
    });
    return out.length > 1 ? out : null;
  }

  // ---- Finding the beats ----

  // What makes one way to hear the beat likelier than another: a note between the beats costs a little,
  // by where it falls, as do a beat without a note, a beat at an unusual speed and a change of speed.
  const BEAT = { step: 0.02, shortest: 15, longest: 75, blur: 0.036, most: 3.2, half: 0.83, third: 2.1, quarter: 1.7, silent: 1.4, usual: 0.7, range: 0.7, pace: 1.65, change: 0.11,
    chord: 0.06, bass: 0.23, pause: 0.38, long: 0.65 };

  // How much a beginning sounds like a beat: chords, bass notes and what is followed by a pause do.
  function accents(struck, C) {
    const low = struck.map(c => Math.min(...c.notes.map(n => n.pitch))), gaps = struck.map((c, k) => k + 1 < struck.length ? struck[k + 1].start - c.start : 1);
    const held = struck.map(c => Math.max(...c.notes.map(n => n.end - n.start)));
    return struck.map((c, k) => {
      const near = (list, by) => list.slice(Math.max(0, k - by), k + by + 1).sort((a, b) => a - b), lows = near(low, 8), pauses = near(gaps, 8), helds = near(held, 8);
      return 0.6 + C.chord * Math.min(4, c.notes.length - 1) + (low[k] <= lows[lows.length >> 2] ? C.bass : 0) + C.pause * Math.min(1.5, Math.max(0, gaps[k] / pauses[pauses.length >> 1] - 1)) + C.long * Math.min(3, Math.max(0, held[k] / helds[helds.length >> 1] - 1));
    });
  }

  // Finds the beats of notes played freely, as the best path through every speed at every moment.
  // thirds: a beat has three parts, as in 6/8. bar: how many beats a bar has. Returns the seconds of
  // the beats, from the first of a bar on, and the usual tempo in beats a minute, or null.
  function find(list, { thirds = false, bar = 4, costs = BEAT } = {}) {
    const C = costs, struck = chords(list, 240, () => 1920);
    if (struck.length < 6) return null;
    const loud = accents(struck, C), zero = struck[0].start - C.longest * C.step, count = Math.ceil((struck[struck.length - 1].start - zero) / C.step) + 3;
    const at = struck.map(c => Math.round((c.start - zero) / C.step)), reach = Math.round(0.06 / C.step), on = new Uint8Array(count + C.longest);
    for (const b of at) on.fill(1, Math.max(0, b - reach), b + reach + 1);
    const first = new Int32Array(count + 1); // the first beginning at a moment or later
    for (let b = 0, k = 0; b <= count; b++) { while (k < at.length && at[k] < b) k++; first[b] = k; }
    const wide = C.longest - C.shortest + 1, size = C.longest + 1;
    // What a note costs in a beat of each length, at each place: what depends on its accent, and what doesn't.
    const parts = thirds ? [[0, 0], [1, 0], [1 / 3, C.half], [2 / 3, C.half], [1 / 6, C.quarter], [1 / 2, C.quarter], [5 / 6, C.quarter]]
      : [[0, 0], [1, 0], [1 / 2, C.half], [1 / 3, C.third], [2 / 3, C.third], [1 / 4, C.quarter], [3 / 4, C.quarter]];
    const LEVELS = 12, level = loud.map(a => Math.min(LEVELS - 1, Math.round((a - 0.6) / 0.3))), table = new Float32Array(wide * size * LEVELS), speed = new Float32Array(wide);
    for (let p = 0; p < wide; p++) {
      const long = p + C.shortest;
      speed[p] = C.pace * (Math.log2(long * C.step / C.usual) / C.range) ** 2 / 2;
      for (let x = 0; x <= long; x++) for (let a = 0; a < LEVELS; a++)
        table[(p * size + x) * LEVELS + a] = Math.min(C.most, ...parts.map(([f, price]) => price * (0.6 + 0.3 * a) + ((x - f * long) * C.step / C.blur) ** 2 / 2));
    }
    const change = new Float32Array(wide * wide), near = new Int32Array(wide * 2);
    for (let p = 0; p < wide; p++) {
      const long = p + C.shortest;
      near[2 * p] = Math.max(0, Math.floor(long * 0.8) - C.shortest); near[2 * p + 1] = Math.min(wide - 1, Math.ceil(long * 1.25) - C.shortest);
      for (let q = 0; q < wide; q++) change[p * wide + q] = (Math.log2(long / (q + C.shortest)) / C.change) ** 2 / 2;
    }
    const total = new Float32Array(count * wide).fill(Infinity), back = new Uint8Array(count * wide);
    for (let b = 0; b < count; b++) for (let p = 0; p < wide; p++) {
      const from = b - p - C.shortest;
      let best = Infinity, by = 0;
      if (from < 0) { if (b <= C.longest + reach) best = 0; else continue; } // the first beat
      else {
        const row = from * wide;
        for (let q = near[2 * p]; q <= near[2 * p + 1]; q++) { const t = total[row + q] + change[p * wide + q]; if (t < best) { best = t; by = q; } }
        if (best === Infinity) continue;
        for (let k = first[from]; k < at.length && at[k] < b; k++) best += table[(p * size + at[k] - from) * LEVELS + level[k]];
      }
      total[b * wide + p] = best + speed[p] + (on[b] ? 0 : C.silent); back[b * wide + p] = from < 0 ? 255 : by;
    }
    let b = count - 1, p = 0, least = Infinity;
    const last = at[at.length - 1];
    for (let t = Math.max(0, last - reach); t < count; t++) for (let q = 0; q < wide; q++) if (total[t * wide + q] < least) { least = total[t * wide + q]; b = t; p = q; }
    if (least === Infinity) return null;
    const rough = [];
    for (;;) { rough.push(zero + b * C.step); const q = back[b * wide + p]; if (q === 255) break; b -= p + C.shortest; p = q; }
    rough.reverse();
    // Each beat goes to the notes played there.
    const seconds = rough.map(t => { const c = struck[nearest(struck, t)]; return Math.abs(c.start - t) < 0.07 ? c.start : t; });
    while (seconds.length && seconds[0] < struck[0].start - 0.06) seconds.shift();
    if (seconds.length < 3) return null;
    const steps = seconds.slice(1).map((t, k) => t - seconds[k]).sort((a, b) => a - b);
    return { seconds: seconds.slice(opening(struck, seconds, bar)), bpm: 60 / steps[steps.length >> 1] };
  }
  // The same beats twice as fast, or half as fast, as a guess can land on the wrong one of these.
  function respeed(seconds, factor) {
    return factor > 1 ? seconds.flatMap((t, k) => k + 1 < seconds.length ? [t, (t + seconds[k + 1]) / 2] : [t]) : seconds.filter((t, k) => k % 2 === 0);
  }
  const nearest = (struck, t) => { let a = 0, b = struck.length - 1; while (a < b) { const k = a + b >> 1; if (struck[k].start < t) a = k + 1; else b = k; } return a && t - struck[a - 1].start < struck[a].start - t ? a - 1 : a; };
  // Which beat is the first of a bar: bars begin with long notes and new ones in the bass, and a take likely with a bar.
  function opening(struck, seconds, bar) {
    const sums = new Array(bar).fill(0), counts = new Array(bar).fill(0), beat = (seconds[seconds.length - 1] - seconds[0]) / (seconds.length - 1);
    let bass = null, before = new Set();
    seconds.forEach((t, k) => {
      const i = nearest(struck, t), c = struck[i], now = new Set();
      for (let n = i; n < struck.length && struck[n].start < t + beat / 2; n++) for (const m of struck[n].notes) now.add(m.pitch % 12);
      const fresh = [...now].filter(p => !before.has(p)).length / (now.size || 1);
      before = now; counts[k % bar]++; sums[k % bar] += 0.18 * fresh;
      if (Math.abs(c.start - t) > 0.05) return;
      const low = Math.min(...c.notes.map(n => n.pitch)) % 12;
      sums[k % bar] += 0.46 + (low !== bass ? 0.52 : 0) + Math.min(3, Math.max(...c.notes.map(n => n.end - n.start)) / beat); bass = low;
    });
    const score = k => counts[k] ? sums[k] / counts[k] + (k ? 0 : 0.4) : -1;
    return sums.map((s, k) => k).reduce((a, b) => score(b) > score(a) ? b : a);
  }

  // ---- The delay of the microphone ----

  // When claps began, in steps, from the loudest sample of each step of 5 ms.
  function claps(level) {
    const out = [], top = [...level].sort((a, b) => b - a)[Math.floor(level.length / 200)] || 0, most = (a, b) => { let m = 0; for (let i = Math.max(0, a); i < b; i++) m = Math.max(m, level[i]); return m; };
    for (let i = 1; i < level.length; i++)
      if (level[i] > Math.max(0.004, top * 0.2) && level[i] > 3 * most(i - 8, i - 1) && !(out.length && i - out[out.length - 1].at < 24)) out.push({ at: i, loud: most(i, i + 4) });
    return out;
  }
  // How long after the clicks somebody claps along with them, all in seconds. Null if that isn't clear.
  function delay(heard, clicks) {
    const late = clicks.flatMap(c => {
      const near = heard.filter(h => h.at - c > -0.15 && h.at - c < 0.55);
      return near.length ? [near.reduce((a, b) => b.loud > a.loud ? b : a).at - c] : [];
    }).sort((a, b) => a - b), mid = late[late.length >> 1], alike = late.filter(d => Math.abs(d - mid) < 0.06);
    return alike.length < 5 || alike.length < late.length * 0.7 ? null : alike.reduce((s, d) => s + d, 0) / alike.length;
  }

  // ---- Notes, pitch and rhythm at once ----

  // What was sung, frame by frame, as the cheapest path through a semi-Markov model. The hidden state is a note with the pitch it is sung at, its name
  // and its place in the bar. So a slide, a swing beyond the note or a wrong key can't become a note that neither the beat nor the key asks for.
  // START: a note more. NAMED: how far from the name people sing, in semitones. ABROAD: a name outside the key. SINK, FREE: a new syllable sinks in
  // loudness, and by how much that doesn't count. HANGING: a start between the halves of a beat with none before it in that beat. HEAVY: now and then
  // a note comes much too early or late, so that the odds fall off slower than a bell curve's. Tried on 40 annotated songs and three long takes.
  const SUNG = { START: 5, NAMED: 0.35, ABROAD: 3, SINK: 0.3, FREE: 5, HANGING: 3, HEAVY: 3, CAP: 2, STEP: 0.1 };
  const FRAME = 0.016, BRIEF = 20000; // frames; a longer take gets one look
  const naming = (x, p, key) => ((x - p) / SUNG.NAMED) ** 2 / 2 + (key === null ? 0 : foreign(((p - key * 7) % 12 + 12) % 12) * SUNG.ABROAD);
  // What the frames say by themselves: "every" is what frame t costs in any note, "sink" how much softer the voice gets around it, in decibels.
  function listening(frames) {
    const n = frames.length, level = k => frames[k < 0 ? 0 : k >= n ? n - 1 : k].level;
    return {
      every(t) {
        const c = Math.max(0.01, Math.min(0.99, frames[t].sure));
        let left = -200, right = -200;
        for (let j = 0; j < 5; j++) { left = Math.max(left, level(t - j)); right = Math.max(right, level(t + j)); }
        return -Math.log(c / (1 - c)) + Math.max(0, Math.min(left, right) - level(t) - 3.0103);
      },
      sink(t) {
        let before = -200, after = -200, least = 200;
        for (let j = 1; j <= 8; j++) { before = Math.max(before, level(t - 1 - j)); after = Math.max(after, level(t + j)); }
        for (let j = -4; j <= 5; j++) least = Math.min(least, level(t + j));
        return Math.max(0, Math.min(before, after) - least);
      }
    };
  }
  const sinking = d => SUNG.SINK * Math.max(0, Math.min(15, d) - SUNG.FREE);
  // What it costs to begin at a place "p" from "places", if the note before began at "on".
  function beginning(p, tick, rate, blur, on) {
    const C = SUNG, z = ((tick - p.t) / (blur * rate)) ** 2, part = (p.t % QUARTER + QUARTER) % QUARTER;
    // As in "onsets": a beat is divided in two or in three, and once it is, more of the same is no surprise.
    const mate = !p.plain && on > p.t - part && on < p.t, mixed = mate && (on % 320 === 0) !== p.third, alike = mate && !mixed && p.fine && on % 480 !== 0;
    return p.cost - z / 2 + (mixed ? 8 : alike ? -1.5 : 0) + (C.HEAVY + 1) / 2 * Math.log(1 + z / C.HEAVY) + (part && part !== 480 && !(on >= p.t - part && on < p.t) ? C.HANGING : 0);
  }
  // frames as from pitch.js, the first one at "offset" seconds. drift(seconds) is how far off the voice is. Returns { notes: [{ on, name, heard }], cost }.
  function decode(frames, offset, time, limits, key, drift) {
    const n = frames.length, voiced = Float64Array.from(frames.filter(f => f.sure > 0.5), f => f.pitch).sort(), C = SUNG;
    if (!voiced.length) return { notes: [], cost: 0 };
    const low = voiced[Math.floor(voiced.length * 0.01)] - 1, many = Math.ceil((voiced[Math.floor(voiced.length * 0.99)] + 1 - low) / C.STEP) + 1;
    const { every, sink } = listening(frames), pitches = Float64Array.from({ length: many }, (_, j) => low + j * C.STEP);
    const costs = new Float64Array(many).fill(Infinity), starts = new Int32Array(many), named = new Int16Array(many);
    const ticks = new Float64Array(n), names = new Int16Array(n + 1), sung = new Int32Array(n + 1), begun = new Int32Array(n + 1).fill(-1), last = new Int32Array(n); // last: where the best path before a start ends
    let best = 0, end = 0, on = -Infinity;
    for (let t = 0; t < n; t++) {
      const { pitch, sure } = frames[t], c = Math.max(0.01, Math.min(0.99, sure)), seconds = offset + t * FRAME, tick = time.tick(seconds), rate = time.perSecond(seconds);
      const all = every(t);
      let place = null, price = Infinity;
      if (c > 0.3) for (const p of places(tick, rate, limits)) if (p.t > on) {
        const cost = beginning(p, tick, rate, limits.blur, on);
        if (cost < price) { price = cost; place = p; }
      }
      const enter = place ? best + C.START + price - sinking(sink(t)) : Infinity, off = drift(seconds);
      if (place) ticks[t] = place.t;
      last[t] = end;
      let lowest = 0;
      for (let j = 0; j < many; j++) {
        if (enter < costs[j]) {
          const x = pitches[j] - off;
          let name = 0, far = Infinity;
          for (let p = Math.floor(x) - 1; p <= Math.floor(x) + 2; p++) { const cost = naming(x, p, key); if (cost < far) { far = cost; name = p; } }
          if (enter + far < costs[j]) { costs[j] = enter + far; starts[j] = t; named[j] = name; }
        }
        costs[j] += all + sure * Math.min(C.CAP, Math.abs(pitches[j] - pitch));
        if (costs[j] < costs[lowest]) lowest = j;
      }
      if (costs[lowest] < best) { best = costs[lowest]; end = t + 1; on = ticks[starts[lowest]]; begun[end] = starts[lowest]; names[end] = named[lowest]; sung[end] = lowest; }
    }
    const notes = [];
    for (let e = end; e > 0 && begun[e] >= 0; e = last[begun[e]]) {
      const a = begun[e], own = frames.slice(a, e);
      notes.push({ on: ticks[a], name: names[e], heard: { start: offset + a * FRAME, end: offset + e * FRAME, pitch: pitches[sung[e]], sure: own.reduce((s, f) => s + f.sure, 0) / own.length, dip: sink(a) } });
    }
    notes.reverse();
    // The same note sung a little higher or lower goes on, unless the voice began again.
    const out = [];
    for (const o of notes) {
      const a = out[out.length - 1];
      if (a && a.name === o.name && o.heard.dip < 4 && Math.abs(a.heard.pitch - o.heard.pitch) < 0.7 && o.heard.start - a.heard.end < 0.05) a.heard = { ...(a.heard.end - a.heard.start > o.heard.end - o.heard.start ? a.heard : o.heard), start: a.heard.start, end: o.heard.end };
      else out.push(o);
    }
    return { notes: out, cost: best };
  }
  // The same with the grid and the unevenness that explain the take best. How late all is, the key and the tuning come from the quicker way in "write".
  function sung(frames, offset, list, time, limits, { off, key, grid }) {
    const long = n => Math.min(0.6, n.end - n.start), wrong = list.map(n => n.pitch - off - names(n.pitch - off, key)[0].p), last = offset + frames.length * FRAME, TENTH = 10;
    // How far off the voice is, ten times a second, from the notes up to four seconds away.
    const drifts = Float64Array.from({ length: Math.ceil((last - offset) * TENTH) + 2 }, () => off);
    for (let k = 0, from = 0; k < drifts.length; k++) {
      const s = offset + k / TENTH;
      let sum = 0, all = 1;
      while (from < list.length && list[from].end < s - 4) from++;
      for (let i = from; i < list.length && list[i].start < s + 4; i++) { const w = long(list[i]) * Math.exp(-Math.max(0, list[i].start - s, s - list[i].end) / 1.5); sum += w * wrong[i]; all += w; }
      drifts[k] += 0.6 * sum / all;
    }
    const drift = s => drifts[Math.max(0, Math.min(drifts.length - 1, Math.round((s - offset) * TENTH)))], brief = frames.length < BRIEF;
    let best = null;
    for (const w of grids(limits)) if (brief || w.shortest === grid) for (const blur of brief ? [0.02, 0.03, 0.045, 0.065, 0.09] : [0.045]) {
      const r = decode(frames, offset, time, { ...limits, ...w, blur }, key, drift), cost = r.cost + w.price + r.notes.length * Math.log(blur);
      if (!best || cost < best.cost) best = { notes: r.notes, cost, grid: w.shortest, limits: { ...limits, ...w, blur } };
    }
    for (const n of best.notes) n.apart = n.heard.pitch - drift((n.heard.start + n.heard.end) / 2);
    return { ...best, drift };
  }

  // What else a note may have been, by the same prices. list has the notes as they are now, { on, off, name }, with "start" and "end" in seconds if
  // they are still as they were heard, and k is the one in question. Each answer replaces "count" notes of the list from "from" on by "notes":
  // another name ("name"), one note with its neighbor ("join"), two notes ("split") or another place in the bar ("place"). The likeliest come first;
  // "cost" is how much less likely than now, as the logarithm of the odds.
  function others(frames, offset, time, { limits, key, drift }, list, k) {
    const C = SUNG, { every, sink } = listening(frames), n = frames.length, seconds = f => offset + f * FRAME;
    const when = tick => { let a = offset - 5, b = offset + n * FRAME + 5; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (time.tick(m) < tick) a = m; else b = m; } return a; }; // ticks to seconds
    const frame = s => Math.max(0, Math.min(n, Math.round((s - offset) / FRAME)));
    const spans = list.slice(Math.max(0, k - 1), k + 2).map(o => ({ ...o, a: frame(o.start ?? when(o.on)), e: frame(o.end ?? when(o.off)) })), at = k ? 1 : 0, me = spans[at], before = k ? spans[0] : null, next = spans[at + 1] || null;
    if (!me || me.e - me.a < 2) return [];
    // The cheapest pitch for frames a to e, for one name or for the best one.
    const fit = (a, e, name = null) => {
      let least = null, base = 0;
      const own = frames.slice(a, e), off = drift(seconds((a + e) / 2)), heard = own.filter(f => f.sure > 0.3).map(f => f.pitch).sort((x, y) => x - y);
      for (let t = a; t < e; t++) base += every(t);
      if (!heard.length) return { cost: base + 5, name: name ?? me.name };
      for (let mu = heard[0]; mu <= heard[heard.length - 1] + C.STEP; mu += C.STEP) {
        let far = 0;
        for (const f of own) far += f.sure * Math.min(C.CAP, Math.abs(mu - f.pitch));
        for (let p = name ?? Math.floor(mu - off) - 1; p <= (name ?? Math.floor(mu - off) + 2); p++) { const cost = base + far + naming(mu - off, p, key); if (!least || cost < least.cost) least = { cost, name: p }; }
      }
      return least;
    };
    const place = (on, a, last) => { const tick = time.tick(seconds(a)), rate = time.perSecond(seconds(a)), p = places(tick, rate, { ...limits, from: -Infinity }).find(p => p.t === on) || { t: on, cost: ((tick - on) / (limits.blur * rate)) ** 2 / 2 + 3.5, plain: !(on % QUARTER), fine: on % 480 !== 0, third: false }; return beginning(p, tick, rate, limits.blur, last); };
    const last = before ? before.on : -Infinity, whole = (o, last, name = o.name) => C.START + place(o.on, o.a, last) - sinking(sink(o.a)) + fit(o.a, o.e, name).cost, now = whole(me, last), out = [];
    for (const name of [-2, -1, 1, 2].map(d => me.name + d)) out.push({ kind: "name", from: k, count: 1, notes: [{ on: me.on, off: me.off, name }], cost: whole(me, last, name) - now });
    const join = (x, y, from) => {
      if (y.a - x.e > 6 || y.on - x.off > 0) return; // a rest lies between
      const one = fit(x.a, y.e), prior = from ? list[from - 1].on : -Infinity;
      out.push({ kind: "join", from, count: 2, notes: [{ on: x.on, off: y.off, name: one.name }], cost: C.START + place(x.on, x.a, prior) - sinking(sink(x.a)) + one.cost - whole(x, prior) - whole(y, x.on) });
    };
    if (before) join(before, me, k - 1);
    if (next) join(me, next, k);
    let cut = null;
    for (let c = me.a + 5; c <= me.e - 5; c += me.e - me.a > 120 ? 2 : 1) {
      const tick = time.tick(seconds(c)), rate = time.perSecond(seconds(c)), spots = places(tick, rate, limits).filter(p => p.t > me.on && p.t < me.off);
      if (!spots.length) continue;
      const p = spots.reduce((a, b) => beginning(b, tick, rate, limits.blur, me.on) < beginning(a, tick, rate, limits.blur, me.on) ? b : a), x = fit(me.a, c), y = fit(c, me.e);
      if (x.name === y.name && sink(c) < 4) continue;
      const cost = C.START + place(me.on, me.a, last) - sinking(sink(me.a)) + x.cost + C.START + beginning(p, tick, rate, limits.blur, me.on) - sinking(sink(c)) + y.cost - now;
      if (!cut || cost < cut.cost) cut = { kind: "split", from: k, count: 1, notes: [{ on: me.on, off: p.t, name: x.name }, { on: p.t, off: me.off, name: y.name }], cost };
    }
    if (cut) out.push(cut);
    const held = before && before.off === me.on, step = limits.shortest < 480 && limits.shortest >= 120 ? [480, 240] : [480];
    for (const on of new Set(step.flatMap(d => [Math.ceil(me.on / d) * d - d, Math.floor(me.on / d) * d + d]))) {
      if (on < 0 || on >= me.off || before && on <= before.on || before && !held && on < before.off) continue;
      const moved = { on, off: me.off, name: me.name };
      out.push({ kind: "place", from: held ? k - 1 : k, count: held ? 2 : 1, notes: held ? [{ on: before.on, off: on, name: before.name }, moved] : [moved], cost: place(on, me.a, last) - place(me.on, me.a, last) });
    }
    return out.sort((a, b) => a.cost - b.cost);
  }

  // ---- Pitch ----

  // The nearest note names, where those of the key are nearer than others by "out". In minor its leading note is half as far.
  function names(pitch, key, out = 0.25) {
    const list = [];
    for (let p = Math.floor(pitch) - 1; p <= Math.floor(pitch) + 2; p++) list.push({ p, cost: Math.abs(pitch - p) + (key === null ? 0 : foreign(((p - key * 7) % 12 + 12) % 12) * out) });
    return list.sort((a, b) => a.cost - b.cost);
  }
  // How far the whole take is from concert pitch, in semitones, and its key, as sharps or -flats. What was sung decides, as
  // a new piece says C major until someone changes it. The key of the piece only has the edge where both fit.
  function tuning(list, key) {
    let best = null;
    const weight = n => Math.min(0.6, n.end - n.start) + 0.1, few = Math.ceil(list.length / 300);
    list = list.filter((n, k) => k % few === 0); // enough to tell
    const weights = list.map(weight), whole = weights.reduce((a, b) => a + b, 0) || 1;
    const far = Array.from({ length: 12 }, (_, own) => Array.from({ length: 12 }, (_, p) => names(p, own - 5).find(n => n.p === p).cost));
    for (let own = -5; own <= 6; own++) for (let k = -45; k <= 45; k += 3) {
      const same = key !== null && (own - key) % 12 === 0;
      let sum = 0;
      for (let i = 0; i < list.length; i++) {
        const x = list[i].pitch - k / 100, p = Math.floor(x);
        sum += weights[i] * Math.min(x - p + far[own + 5][p % 12], p + 1 - x + far[own + 5][(p + 1) % 12], x - p + 1 + far[own + 5][(p + 11) % 12], p + 2 - x + far[own + 5][(p + 2) % 12]);
      }
      const cost = sum / whole * list.length + Math.abs(k) / 100 * 0.3 + (same ? 0 : 0.3);
      if (!best || cost < best.cost - 1e-9) best = { cost, off: k / 100, key: own };
    }
    return best || { off: 0, key };
  }

  // options: from (the tick where the take begins), bpm or beats, shortest (ticks), triplets,
  // frames (as from pitch.js, the first at "offset" seconds; only with them are notes, key and rhythm found together),
  // hands (0 for one voice, as when singing, else 1 or 2 hands at a piano, whose pitches are certain),
  // key (sharps or -flats, or null), quick (a first look, while the take goes on), fresh (true if nobody knows yet how late this microphone is), middle (the pitch around which the part lies, or null), late (seconds).
  function write(heard, options) {
    const { bpm, from = 0, shortest = 240, triplets = true, key = null, middle = null, late: usual = 0, exact = false, quick = false, fresh = false, hands: played = 0, frames = null, offset = 0 } = options;
    const make = late => { const t = options.beats ? beats(options.beats) : steady(bpm, from); return { tick: s => t.tick(s - late), perSecond: s => t.perSecond(s - late) }; };
    const limits = { from, shortest, triplets, quick, fresh }, list = heard.filter(n => make(usual).tick(n.end) > from + 60 || played && make(usual).tick(n.start) > from - 120);
    if (played) return play(list, make, limits, usual, exact, played);
    const { out, late, grid } = exact ? settle(list, make, limits, usual, exact) : simplest(list, make, limits, usual, exact, slides(list)), time = make(late);
    const { off, key: own } = exact ? { off: 0, key } : tuning(list, key), notes = [];
    const sorted = list.map(n => n.pitch - off).sort((a, b) => a - b), mean = sorted[sorted.length >> 1];
    // People sing where their voice is. The part may lie some octaves away.
    const octaves = middle === null || !list.length || Math.abs(middle - mean) < 7 ? 0 : Math.round((middle - mean) / 12);
    if (frames && !exact && !quick && list.length) {
      const all = sung(frames, offset, list, time, limits, { off, key: own, grid });
      if (all.notes.length) {
        const found = all.notes.map(n => {
          const [a, b] = [-1, 0, 1].map(k => ({ p: n.name + k, cost: naming(n.apart, n.name + k, own) })).sort((a, b) => a.cost - b.cost);
          return { on: n.on, heard: n.heard, pitch: n.name + 12 * octaves, other: b.cost - a.cost < 1.5 || Math.abs(n.apart - n.name) > 0.55 ? (b.p === n.name ? a : b).p + 12 * octaves : null };
        });
        lengths(found, time, all.grid);
        const model = { limits: all.limits, key: own, drift: all.drift };
        return { notes: found, late, octaves, key: own, others: (now, k) => others(frames, offset, time, model, now, k) };
      }
    }
    list.forEach((n, k) => {
      if (out[k] === null) return;
      const last = notes[notes.length - 1];
      if (out[k] === "joined") { // the longest part says which note it is
        last.parts.push(n); last.heard = { ...n, start: last.heard.start };
        return;
      }
      notes.push({ on: out[k], parts: [n], heard: n });
    });
    for (const n of notes) n.main = n.parts.reduce((a, b) => b.end - b.start > a.end - a.start ? b : a);
    // Without a piano a voice drifts, so half of what the notes around are off by is taken to be the drift.
    const wrong = notes.map(n => n.main.pitch - off - names(n.main.pitch - off, own)[0].p), long = n => Math.min(0.6, n.main.end - n.main.start);
    const drift = notes.map((n, k) => {
      let sum = 0, all = 1;
      for (let j = Math.max(0, k - 4); j <= Math.min(notes.length - 1, k + 4); j++) if (j !== k) { sum += long(notes[j]) * wrong[j]; all += long(notes[j]); }
      return exact ? 0 : sum / all / 2;
    });
    for (const [k, n] of notes.entries()) {
      const [a, b] = names(n.main.pitch - off - drift[k], own), doubt = !exact && b.cost - a.cost < 0.3;
      Object.assign(n, { pitch: a.p + 12 * octaves, other: doubt ? b.p + 12 * octaves : null }); delete n.parts; delete n.main;
    }
    lengths(notes, time, grid || shortest);
    return { notes, late, octaves };
  }

  // How long notes last that follow one another, until the next one or a rest.
  function lengths(notes, time, shortest) {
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
  }

  // Each hand plays one thing after another, notes or chords. A note held under others is cut
  // where the next begins, which is easier to read than every finger for itself.
  function play(list, make, limits, usual, exact, both) {
    const struck = chords(list, limits.shortest, make(usual).perSecond), { out, late } = settle(struck, make, limits, usual, exact), time = make(late);
    const left = both === 2 && struck.length ? hands(struck) : struck.map(() => 0), notes = [];
    for (const side of [0, 1]) {
      const line = [];
      struck.forEach((c, k) => {
        const own = [...c.notes].sort((a, b) => a.pitch - b.pitch).slice(...(side ? [0, left[k]] : [left[k]]));
        if (!own.length) return;
        // What is too quick for the shortest note joins the chord before it.
        const on = out[k] ?? (line.length ? null : out.slice(k).find(t => t !== null) ?? null), last = line[line.length - 1]; // or the first one
        if (on === null || last && last.on === on) { if (last) last.own.push(...own.filter(n => !last.own.some(m => m.pitch === n.pitch))); return; }
        // The hand lets go of a chord together, or nearly.
        const ends = own.map(n => n.end).sort((a, b) => a - b);
        line.push({ on, own, heard: { end: ends[ends.length >> 1] } });
      });
      lengths(line, time, limits.shortest);
      for (const c of line) for (const n of c.own) notes.push({ on: c.on, off: c.off, pitch: n.pitch, other: null, heard: n, hand: side });
    }
    // The same key can't be in both hands at once.
    const seen = new Set();
    return { notes: notes.sort((a, b) => a.on - b.on || a.pitch - b.pitch).filter(n => !seen.has(n.on + "|" + n.pitch) && seen.add(n.on + "|" + n.pitch)), late, octaves: 0 };
  }

  return { write, tapped, find, respeed, BEAT, claps, delay, names, tuning };
})();
if (typeof module !== "undefined") module.exports = Rhythm;
