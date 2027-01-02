// Works out the keys and chords of a piece from its notes. Pure, and also loads in Node.
// Times are in ticks, 960 per quarter; pitch classes are 0 to 11, from C.
//
//   Harmony.analyze({ tracks: [{ name, notes }], meters, grid, triplets, key, readings })
//     -> { chords, keys }, both in order and without gaps
//   chord  { from, to, root, quality, bass, inversion, members: [{ pc, role }], key: index into keys,
//            numeral: { base, figure, of }, family: tonic | subdominant | dominant, chromatic: applied | borrowed | other | null,
//            sure: 0..1, others: [{ root, quality }], chosen, stale, silent }
//   key    { from, to, tonic, mode: one of MODES, sharps, sure, chosen }
// root is null where nothing fits, and silent is set where nothing sounds.
//
// readings are what the user decided, kept with the piece's settings:
//   { from, to, root, quality } a chord, { from, to, none: true } no chord, or { from, to, tonic, mode } a key.
// A chord's may carry sum, from Harmony.sum, which tells whether the notes there are still the same.
(function(root) {
  const Score = typeof module === "object" ? require("./score.js").Score : root.Score;
  const Q = 960, mod = (a, b) => ((a % b) + b) % b;
  const QUALITIES = { major: [0, 4, 7], minor: [0, 3, 7], diminished: [0, 3, 6], augmented: [0, 4, 8], dominant7: [0, 4, 7, 10],
    major7: [0, 4, 7, 11], minor7: [0, 3, 7, 10], "half-diminished7": [0, 3, 6, 10], diminished7: [0, 3, 6, 9], dominant9: [0, 4, 7, 10, 2] };
  const NAMES = Object.keys(QUALITIES), ROLES = ["root", "third", "fifth", "seventh", "ninth"];
  const plain = q => q === "dominant9" ? "dominant7" : q; // a ninth chord stands where its seventh chord would
  const LOW = new Set(["minor", "diminished", "minor7", "half-diminished7", "diminished7"]);

  // How many sharps each has more than major on the same tonic.
  const MODES = { major: 0, minor: -3, dorian: -2, phrygian: -4, lydian: 1, mixolydian: -1 };
  const thirdOf = mode => mode === "major" || mode === "lydian" || mode === "mixolydian" ? "major" : "minor";
  const modal = mode => mode !== "major" && mode !== "minor";

  // The chords at home in a key, by semitones above its tonic.
  const HOME = {
    major: { 0: ["major", "major7"], 2: ["minor", "minor7"], 4: ["minor", "minor7"], 5: ["major", "major7"], 7: ["major", "dominant7"],
      9: ["minor", "minor7"], 11: ["diminished", "half-diminished7"] },
    minor: { 0: ["minor", "minor7"], 2: ["diminished", "half-diminished7"], 3: ["major", "major7"], 5: ["minor", "minor7"],
      7: ["major", "dominant7", "minor"], 8: ["major", "major7"], 10: ["major", "dominant7"], 11: ["diminished", "diminished7"] },
    dorian: { 0: ["minor", "minor7"], 2: ["minor", "minor7"], 3: ["major", "major7"], 5: ["major", "dominant7"], 7: ["minor", "minor7"],
      9: ["diminished", "half-diminished7"], 10: ["major", "major7"] },
    phrygian: { 0: ["minor", "minor7"], 1: ["major", "major7"], 3: ["major", "dominant7"], 5: ["minor", "minor7"], 7: ["diminished", "half-diminished7"],
      8: ["major", "major7"], 10: ["minor", "minor7"] },
    lydian: { 0: ["major", "major7"], 2: ["major", "dominant7"], 4: ["minor", "minor7"], 6: ["diminished", "half-diminished7"], 7: ["major", "major7"],
      9: ["minor", "minor7"], 11: ["minor", "minor7"] },
    mixolydian: { 0: ["major", "dominant7"], 2: ["minor", "minor7"], 4: ["diminished", "half-diminished7"], 5: ["major", "major7"], 7: ["minor", "minor7"],
      9: ["minor", "minor7"], 10: ["major", "major7"] } };
  // And those it often borrows.
  const BORROWED = {
    major: { 0: ["minor"], 1: ["major"], 2: ["diminished", "half-diminished7"], 3: ["major"], 5: ["minor", "minor7"], 8: ["major"], 10: ["major"], 11: ["diminished7"] },
    minor: { 0: ["major"], 1: ["major"], 2: ["minor", "minor7"], 5: ["major", "dominant7"] },
    dorian: { 0: ["major"], 5: ["minor", "minor7"], 7: ["major", "dominant7"], 8: ["major"], 11: ["diminished", "diminished7"] },
    phrygian: { 0: ["major"], 7: ["minor", "major", "dominant7"], 10: ["major"] },
    lydian: { 5: ["major", "major7"], 7: ["dominant7"] },
    mixolydian: { 3: ["major"], 5: ["minor"], 7: ["major", "dominant7"], 11: ["diminished"] } };
  // What leads to the tonic besides the dominant, which modes mostly do without.
  const LEADS = { dorian: { 5: /^(major|dominant)/, 7: /^minor/, 10: /^major/ }, phrygian: { 1: /^major/, 10: /^minor/ }, lydian: { 2: /^(major|dominant)/, 11: /^minor/ }, mixolydian: { 10: /^major/ } }; // not its v, as v and I going round are i and IV in dorian

  // How much evidence things need. Tuned on Bach chorales that experts had analyzed.
  const COST = { chord: 0.42, weak: 0.35, key: 1, applied: 0.38, borrowed: 0.5, other: 1.3, outside: 1.5, scale: 1, mode: 1, seventh: 0.07, ninth: 0.2 };
  const GAIN = { cadence: 0.7, modal: 0.4, tonic: 0.15, home: 0.6, end: 0.3, signature: 3 };
  const BARS = 3; // a visit to another key is a new key from this length

  // What an applied chord leans on, in semitones above the tonic, or null.
  function target(mode, degree, quality) {
    const q = plain(quality), to = q === "major" || q === "dominant7" ? mod(degree + 5, 12)
      : q === "diminished" || q === "diminished7" || q === "half-diminished7" ? mod(degree + 1, 12) : 0;
    return to && (HOME[mode][to] || []).some(x => x === "major" || x === "minor") ? to : null;
  }
  function relation(mode, degree, quality) {
    const has = list => (list[degree] || []).includes(plain(quality));
    return has(HOME[mode]) ? null : has(BORROWED[mode]) ? "borrowed" : target(mode, degree, quality) ? "applied" : "other";
  }

  const KEYS = [], CHORDS = [];
  for (let t = 0; t < 12; t++) for (const mode in MODES) KEYS.push({ tonic: t, mode });
  for (let r = 0; r < 12; r++) for (const quality of NAMES) CHORDS.push({ root: r, quality, pcs: QUALITIES[quality].map(i => (r + i) % 12) });
  const K = KEYS.length, C = CHORDS.length, N = K * C;
  const FIT = new Float64Array(N), TONIC = new Uint8Array(N), DOMINANT = new Uint8Array(N);
  KEYS.forEach((key, k) => CHORDS.forEach((c, j) => {
    const d = mod(c.root - key.tonic, 12), how = relation(key.mode, d, c.quality), at = k * C + j;
    TONIC[at] = d === 0 && c.quality === thirdOf(key.mode) ? 1 : 0;
    DOMINANT[at] = d === 7 && /^(major|dominant.)$/.test(c.quality) || d === 11 && /^(half-)?diminished7?$/.test(c.quality) || LEADS[key.mode] && LEADS[key.mode][d] && LEADS[key.mode][d].test(c.quality) ? 1 : 0;
    FIT[at] = (how ? -COST[how] : 0) + (TONIC[at] ? GAIN.tonic : 0);
  }));
  const CADENCE = KEYS.map(k => modal(k.mode) ? GAIN.modal : GAIN.cadence), ENTER = KEYS.map(k => modal(k.mode) ? COST.mode : 0);
  // What a note outside the scale costs in each key. Minor may raise its seventh step; a raised sixth speaks for dorian.
  const STRANGE = KEYS.map(({ tonic, mode }) => {
    const out = new Float64Array(12).fill(COST.scale), from = mod(MODES[mode] * 7, 12); // the major scale with the same notes
    for (const i of [0, 2, 4, 5, 7, 9, 11]) out[mod(tonic + from + i, 12)] = 0;
    if (mode === "minor") out[(tonic + 11) % 12] = 0;
    return out;
  });
  const strange = (beat, k) => { let v = 0; for (let p = 0; p < 12; p++) v += beat.w[p] * STRANGE[k][p]; return v; };

  const pitched = t => !/\b(?:drums?|drum ?kit|percussion|snare|cymbals?|hi-?hat|kick|toms?|claps?|shaker|tambourine)\b/i.test(t.name || "");

  // The notes of each beat: how much of every pitch class sounds, and the bass.
  function beatsOf(tracks, ms, grid, triplets) {
    const notes = tracks.filter(pitched).flatMap(t => Score.quantize(t.notes, ms, grid, triplets).notes).sort((a, b) => a.on - b.on);
    const end = notes.reduce((m, n) => Math.max(m, n.off), 0), out = [];
    let first = 0, open = [];
    ms.forEach((m, bar) => {
      const size = m.compound ? m.beat : Math.min(m.beat, Q), half = m.num % 2 ? 0 : (m.end - m.start) / 2;
      for (let a = m.start; a < m.end && a < end; a += size) {
        const b = Math.min(a + size, m.end), w = new Float64Array(12);
        while (first < notes.length && notes[first].on < b) open.push(notes[first++]);
        open = open.filter(n => n.off > a);
        let total = 0, low = 999, lowest = 999;
        for (const n of open) {
          const part = (Math.min(n.off, b) - Math.max(n.on, a)) / (b - a), x = part * (n.on <= a ? 1.25 : 0.8);
          w[n.p % 12] += x; total += x;
          if (n.p < lowest) lowest = n.p;
          if (part >= 0.45 && n.p < low) low = n.p;
        }
        if (total) for (let p = 0; p < 12; p++) w[p] /= total;
        const sounds = total ? (low < 999 ? low : lowest) % 12 : null;
        out.push({ a, b, w, bass: sounds, bar, strong: a === m.start || !!half && a === m.start + half });
      }
    });
    return out;
  }

  // How well each chord explains a beat.
  function explain(beat) {
    const out = new Float64Array(C), { w, bass } = beat;
    if (bass === null) return out;
    for (let j = 0; j < C; j++) {
      const { pcs, quality } = CHORDS[j], has = i => w[pcs[i]] >= 0.04;
      let inside = 0;
      for (const p of pcs) inside += w[p];
      let v = inside - COST.outside * (1 - inside);
      if (!has(0)) v -= 0.35;
      if (!has(1)) v -= 0.28;
      if (!has(2)) v -= quality === "diminished" || quality === "augmented" ? 0.3 : 0.05;
      if (pcs.length > 3) v -= COST.seventh + (has(3) ? 0 : 0.35);
      if (pcs.length > 4) v -= COST.ninth + (has(4) ? 0 : 0.35);
      out[j] = v + (bass === pcs[0] ? 0.15 : pcs.includes(bass) ? 0 : -0.2);
    }
    return out;
  }

  // Finds the keys and chords that together explain the whole piece best, and how
  // far behind the next best ones are. Goes over the beats in both directions.
  function* search(beats, allowed) {
    const fits = beats.map(explain), n = beats.length, sums = [[], []], from = [];
    const best = new Float64Array(K), bestAt = new Int32Array(K), lean = new Float64Array(K), leanAt = new Int32Array(K);
    for (const back of [0, 1]) for (let s = 0; s < n; s++) {
      const i = back ? n - 1 - s : s, before = s ? sums[back][back ? i + 1 : i - 1] : null, now = new Float64Array(N), steps = back ? null : new Int32Array(N);
      const [A, B] = back ? [TONIC, DOMINANT] : [DOMINANT, TONIC]; // a dominant, then its tonic
      let all = -Infinity, allAt = 0;
      if (before) for (let k = 0; k < K; k++) {
        best[k] = lean[k] = -Infinity;
        for (let at = k * C; at < k * C + C; at++) {
          if (before[at] > best[k]) { best[k] = before[at]; bestAt[k] = at; }
          if (A[at] && before[at] > lean[k]) { lean[k] = before[at]; leanAt[k] = at; }
        }
        const x = best[k] - (back ? ENTER[k] : 0);
        if (x > all) { all = x; allAt = bestAt[k]; }
      }
      const change = COST.chord + ((back ? beats[i + 1] || beats[i] : beats[i]).strong ? 0 : COST.weak), silent = beats[i].bass === null;
      for (let k = 0; k < K; k++) for (let j = 0, enter = back ? 0 : ENTER[k], gain = CADENCE[k], odd = silent ? 0 : strange(beats[i], k); j < C; j++) {
        const at = k * C + j;
        let v = 0, step = at;
        if (before) {
          v = before[at];
          if (best[k] - change > v) { v = best[k] - change; step = bestAt[k]; }
          if (B[at] && lean[k] - change + gain > v) { v = lean[k] - change + gain; step = leanAt[k]; }
          if (all - change - COST.key - enter > v) { v = all - change - COST.key - enter; step = allAt; }
        } else v = (TONIC[at] ? back ? GAIN.end : GAIN.home : 0) - enter; // pieces mostly begin and end at home
        now[at] = v + (silent ? 0 : fits[i][j] + FIT[at] - odd) + allowed(i, k, j);
        if (steps) steps[at] = step;
      }
      sums[back][i] = now; if (steps) from[i] = steps;
      if (s % 3 === 2) yield;
    }
    let at = 0;
    const ending = x => sums[0][n - 1][x] + TONIC[x] * GAIN.end;
    for (let x = 0; x < N; x++) if (ending(x) > ending(at)) at = x;
    const path = [];
    for (let i = n - 1; i >= 0; i--) { path[i] = at; at = from[i][at]; }
    for (let i = 0; i < n; i++) {
      // The best score of any reading with each root here, and with each key.
      const roots = new Float64Array(12).fill(-Infinity), which = new Int32Array(12), keys = new Float64Array(K).fill(-Infinity), silent = beats[i].bass === null;
      for (let k = 0; k < K; k++) for (let j = 0, odd = silent ? 0 : strange(beats[i], k); j < C; j++) {
        const x = k * C + j, v = sums[0][i][x] + sums[1][i][x] - (silent ? 0 : fits[i][j] + FIT[x] - odd) - allowed(i, k, j), r = CHORDS[j].root;
        if (v > roots[r]) { roots[r] = v; which[r] = j; }
        if (v > keys[k]) keys[k] = v;
      }
      Object.assign(beats[i], { key: Math.floor(path[i] / C), chord: path[i] % C, roots, which, fits: fits[i] });
      beats[i].keySure = keys[beats[i].key] - Math.max(...keys.filter((_, k) => k !== beats[i].key));
      sums[0][i] = sums[1][i] = from[i] = null;
      if (i % 6 === 5) yield;
    }
  }

  // The best chords for some beats when their key is settled.
  function within(beats, k, allowed) {
    let before = null;
    const from = [];
    for (const beat of beats) {
      const now = new Float64Array(C), steps = new Int32Array(C);
      let top = 0, lean = -1;
      if (before) for (let j = 0; j < C; j++) {
        if (before[j] > before[top]) top = j;
        if (DOMINANT[k * C + j] && (lean < 0 || before[j] > before[lean])) lean = j;
      }
      const change = COST.chord + (beat.strong ? 0 : COST.weak), odd = beat.bass === null ? 0 : strange(beat, k);
      for (let j = 0; j < C; j++) {
        let v = before ? before[j] : 0;
        steps[j] = j;
        if (before && before[top] - change > v) { v = before[top] - change; steps[j] = top; }
        if (before && TONIC[k * C + j] && before[lean] - change + CADENCE[k] > v) { v = before[lean] - change + CADENCE[k]; steps[j] = lean; }
        now[j] = v + (beat.bass === null ? 0 : beat.fits[j] + FIT[k * C + j] - odd) + allowed(beat.i, k, j);
      }
      from.push(steps); before = now;
    }
    let j = before.indexOf(Math.max(...before));
    const score = before[j], path = [];
    for (let i = beats.length - 1; i >= 0; i--) { path[i] = j; j = from[i][j]; }
    return { score, path, k };
  }

  const runs = (list, same) => list.reduce((out, x) => {
    const last = out[out.length - 1];
    if (last && same(last[last.length - 1], x)) last.push(x); else out.push([x]);
    return out;
  }, []);

  // A visit to another key that is short, or never confirmed by a dominant and its
  // tonic, is heard in the key around it instead. Keys the user chose stay.
  function settle(beats, ms, allowed) {
    for (;;) {
      const parts = runs(beats, (x, y) => x.key === y.key);
      if (parts.length < 2) return;
      // Chords that lead into a visit and are at home in the key before it, or after it at
      // the start of a piece, don't count: C, A7, Dm in C major is no visit to D minor yet.
      const length = (p, i) => {
        const { key } = (parts[i - 1] || parts[i + 1])[0], own = x => x.bass !== null && (TONIC[x.key * C + x.chord]
          || relation(KEYS[key].mode, mod(CHORDS[x.chord].root - KEYS[key].tonic, 12), CHORDS[x.chord].quality));
        return p[p.length - 1].b - (p.find(own) || p[0]).a;
      };
      // A piece that begins on the tonic of its second key is in that key, unless the first one lasts.
      const enough = i => !i && TONIC[parts[1][0].key * C + parts[0][0].chord] ? 2 * BARS : BARS, bar = p => ms[p[0].bar].end - ms[p[0].bar].start;
      const confirmed = p => p.some((x, i) => i && DOMINANT[p[i - 1].key * C + p[i - 1].chord] && TONIC[x.key * C + x.chord]);
      const weak = parts.map((p, i) => ({ p, i })).filter(({ p, i }) => !p.some(x => x.keyChosen) && (length(p, i) < enough(i) * bar(p) || !confirmed(p)))
        .sort((x, y) => length(x.p, x.i) / enough(x.i) - length(y.p, y.i) / enough(y.i))[0];
      if (!weak) return;
      const { p, i } = weak, near = [parts[i - 1], parts[i + 1]].filter(Boolean).map(q => within(p, q[0].key, allowed));
      const won = near.reduce((a, b) => b.score > a.score ? b : a);
      p.forEach((beat, x) => { beat.key = won.k; beat.chord = won.path[x]; });
    }
  }

  const sharpsOf = (key, home) => {
    const n = mod(key.tonic * 7 + MODES[key.mode] + 5, 12) - 5; // -5 to 6
    return n === 6 && home < 0 ? -6 : n === -5 && home > 3 ? 7 : n;
  };

  const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII"];
  // Degrees by semitones above the tonic: [step, sign before it].
  const STEPS = {
    major: [[1, ""], [2, "♭"], [2, ""], [3, "♭"], [3, ""], [4, ""], [4, "♯"], [5, ""], [6, "♭"], [6, ""], [7, "♭"], [7, ""]],
    minor: [[1, ""], [2, "♭"], [2, ""], [3, ""], [3, "♯"], [4, ""], [4, "♯"], [5, ""], [6, ""], [6, "♯"], [7, ""], [7, ""]] };
  STEPS.lydian = STEPS.mixolydian = STEPS.major; STEPS.phrygian = STEPS.minor;
  STEPS.dorian = STEPS.minor.map((x, i) => i === 8 ? [6, "♭"] : i === 9 ? [6, ""] : x);
  const SIGNS = { diminished: "°", diminished7: "°", "half-diminished7": "ø", augmented: "+" };
  const FIGURES = { 3: ["", "6", "64"], 4: ["7", "65", "43", "42"], 5: ["9", "65", "43", "42", "9"] };
  const FAMILY = [null, "tonic", "subdominant", "tonic", "subdominant", "dominant", "tonic", "dominant"];

  function numeral(key, chord, inversion) {
    const degree = mod(chord.root - key.tonic, 12), chromatic = relation(key.mode, degree, chord.quality), low = LOW.has(chord.quality);
    const sign = SIGNS[chord.quality] || "", figure = chord.quality === "major7" && !inversion ? "M7" : FIGURES[QUALITIES[chord.quality].length][inversion];
    if (chromatic === "applied") {
      const to = target(key.mode, degree, chord.quality), goal = HOME[key.mode][to].find(x => x === "major" || x === "minor");
      const of = numeral(key, { root: key.tonic + to, quality: goal }, 0).numeral.base;
      return { numeral: { base: (low ? "vii" : "V") + sign, figure, of }, family: "dominant", chromatic };
    }
    const [step, before] = STEPS[key.mode][degree], name = ROMAN[step - 1];
    // Chords on lowered steps lead away, except the one that stands in for the tonic.
    const family = key.mode === "major" && before === "♭" && step > 3 ? "subdominant" : FAMILY[step];
    return { numeral: { base: before + (low ? name.toLowerCase() : name) + sign, figure, of: null }, family, chromatic };
  }

  // A number that changes when the pitches in a stretch do, without telling what they are.
  function sum(tracks, from, to) {
    let h = 7;
    for (const t of tracks.filter(pitched)) for (const n of t.notes) if (n[0] < to - 60 && n[1] > from + 60)
      h = h + Math.imul(n[2] * 131 + Math.round(Math.max(n[0], from) / 120) * 7919 + 1, 0x9E3779B1) | 0;
    return h >>> 0;
  }

  function* steps({ tracks, meters, grid = Q / 4, triplets = true, key = null, readings = [] }) {
    const end = tracks.filter(pitched).reduce((m, t) => t.notes.reduce((x, n) => Math.max(x, n[1]), m), 0);
    if (!end) return { chords: [], keys: [] };
    const ms = Score.buildMeasures(meters, Math.max(end - grid / 2, 1)), beats = beatsOf(tracks, ms, grid, triplets);
    beats.forEach((beat, i) => {
      beat.i = i;
      for (const r of readings) if (beat.a >= r.from && beat.a < r.to) {
        if (r.mode) beat.keyChosen = r; else beat.chosen = r;
      }
    });
    const allowed = (i, k, j) => {
      const { keyChosen: key1, chosen } = beats[i];
      let v = 0;
      if (key1 && (KEYS[k].tonic !== key1.tonic || KEYS[k].mode !== key1.mode)) v -= 1000;
      if (chosen && !chosen.none && (CHORDS[j].root !== chosen.root || CHORDS[j].quality !== chosen.quality)) v -= 1000;
      if (i === 0 && key !== null && sharpsOf(KEYS[k], key) !== key && mod(sharpsOf(KEYS[k], key) - key, 12)) v -= GAIN.signature;
      return v;
    };
    yield* search(beats, allowed);
    settle(beats, ms, allowed);

    const home = key !== null ? key : sharpsOf(KEYS[beats[0].key], 0);
    const last = ms[ms.length - 1].end;
    const keys = runs(beats, (x, y) => x.key === y.key && x.keyChosen === y.keyChosen).map(p => ({ from: p[0].a, to: p[p.length - 1].b, ...KEYS[p[0].key],
      sharps: sharpsOf(KEYS[p[0].key], home), sure: Math.max(0, Math.min(1, Math.max(...p.map(x => x.keySure)) / 2)), chosen: !!p[0].keyChosen }));
    keys[0].from = 0; keys[keys.length - 1].to = last;

    // A whole bar or more without notes is silence; shorter rests belong to the chord before.
    for (const p of runs(beats, (x, y) => (x.bass === null) === (y.bass === null)))
      if (p[0].bass === null && p[p.length - 1].b - p[0].a >= ms[p[0].bar].end - ms[p[0].bar].start) p.forEach(x => x.silent = true);

    const triad = j => QUALITIES[CHORDS[j].quality].slice(0, 3).join(), chords = [];
    const keyAt = t => keys.findIndex(k => t < k.to);
    const same = (x, y) => !!x.silent === !!y.silent && x.chosen === y.chosen && (x.silent || x.chosen && x.chosen.none
      || keyAt(x.a) === keyAt(y.a) && CHORDS[x.chord].root === CHORDS[y.chord].root && triad(x.chord) === triad(y.chord));
    for (const run of runs(beats, same)) {
      // A bass that stays for two beats makes an inversion of its own; a moving one doesn't.
      const inside = x => x.bass !== null && CHORDS[x.chord].pcs.includes(x.bass), parts = [];
      for (const p of runs(run, (x, y) => x.bass === y.bass || !inside(y))) {
        if (parts.length && (p.length < 2 || run[0].silent || run[0].chosen && run[0].chosen.none)) parts[parts.length - 1].push(...p); else parts.push(p);
      }
      // Nor does one that rocks between the root and the fifth, unless it is the six-four of a cadence.
      for (let i = 1; i < parts.length; i++) {
        const fifth = p => CHORDS[p[0].chord].pcs[2] === p[0].bass, next = beats[run[run.length - 1].i + 1];
        const cadence = i === parts.length - 1 && parts[i][0].strong && next && next.bass === parts[i][0].bass && DOMINANT[next.key * C + next.chord];
        if (fifth(parts[i]) && !cadence && parts[i - 1].some(x => x.bass === CHORDS[x.chord].root)) parts[i - 1].push(...parts.splice(i--, 1)[0]);
      }
      for (const p of parts) {
        const { chosen, silent } = p[0], span = { from: p[0].a, to: p[p.length - 1].b, key: keyAt(p[0].a), chosen: !!chosen,
          stale: !!(chosen && chosen.sum !== undefined && chosen.sum !== sum(tracks, chosen.from, chosen.to)) };
        // The fullest chord heard counts, so V then V7 is V7.
        const j = p.reduce((a, x) => CHORDS[x.chord].pcs.length > CHORDS[a].pcs.length ? x.chord : a, p[0].chord), { root, quality, pcs } = CHORDS[j];
        const heard = p.filter(x => x.bass !== null), cover = heard.reduce((t, x) => t + pcs.reduce((u, pc) => u + x.w[pc], 0), 0) / (heard.length || 1);
        const totals = Array.from({ length: 12 }, (_, r) => p.reduce((t, x) => t + x.roots[r], 0));
        const ranked = totals.map((v, r) => r).filter(r => r !== root).sort((a, b) => totals[b] - totals[a]);
        const ahead = Math.max(...p.map(x => x.roots[root] - Math.max(...x.roots.filter((_, r) => r !== root))));
        const others = ranked.slice(0, 3).map(r => { const c = CHORDS[p[0].which[r]]; return { root: r, quality: c.quality }; });
        const nothing = silent || (chosen ? chosen.none : cover < 0.5);
        if (nothing) {
          chords.push({ ...span, root: null, quality: null, bass: p[0].bass, inversion: 0, members: [], numeral: null, family: null, chromatic: null,
            sure: silent || chosen ? 1 : 0, others: silent ? [] : chosen ? others : [{ root, quality }, ...others].slice(0, 3), silent: !!silent });
          continue;
        }
        const bass = (p.find(inside) || p[0]).bass, inversion = Math.max(0, pcs.indexOf(bass));
        const how = relation(keys[span.key].mode, mod(root - keys[span.key].tonic, 12), quality);
        chords.push({ ...span, root, quality, bass: pcs.includes(bass) ? bass : root, inversion, members: pcs.map((pc, i) => ({ pc, role: ROLES[i] })),
          ...numeral(keys[span.key], { root, quality }, inversion),
          sure: chosen ? 1 : Math.max(0, Math.min(1, ahead / 0.6 * (how === "other" ? 0.5 : 1), (cover - 0.5) / 0.4)), others, silent: false });
      }
    }
    chords[chords.length - 1].to = last;
    return { chords, keys };
  }

  function analyze(options) {
    const work = steps(options);
    for (;;) { const r = work.next(); if (r.done) return r.value; }
  }

  // steps does the same as analyze a little at a time, for a page that must stay quick.
  root.Harmony = { analyze, steps, sum, numeral, pitched, MODES, QUALITIES, relation };
})(typeof module === "object" ? module.exports : window);
