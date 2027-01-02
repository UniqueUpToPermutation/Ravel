// Hears which notes are sung. Sound goes in a little at a time; notes come out with their
// start and end in seconds, as { start, end, pitch, sure }. The pitch is a MIDI number with
// a fraction, as people rarely sing exactly in tune. Nothing here knows about beats: see rhythm.js.
//
// The page runs this file as a worker, so that the score stays quick. It also loads in Node.
// The network is SwiftF0 (MIT, see pitch-LICENSE.md), run one column of 16 ms at a time.
const Pitch = (() => {
  const RATE = 16000, HOP = 256, FRAME = HOP / RATE, ROWS = 128, KEPT = 96, BINS = 95;
  const SILENCE = 1e-3; // quieter than this is nothing

  // ---- From the microphone's rate to 16 kHz ----

  function resampler(rate, to = RATE) {
    if (rate === to) return input => input;
    const ratio = rate / to, cut = 0.92 * Math.min(1, 1 / ratio), half = Math.ceil(14 / cut), PHASES = 256, width = 2 * half;
    const table = new Float32Array((PHASES + 1) * width);
    for (let p = 0; p <= PHASES; p++) {
      let sum = 0;
      for (let k = 0; k < width; k++) {
        const x = k - half + 1 - p / PHASES, w = 0.5 + 0.5 * Math.cos(Math.PI * Math.max(-1, Math.min(1, x / half)));
        sum += table[p * width + k] = w * (x ? Math.sin(Math.PI * cut * x) / (Math.PI * x) : cut);
      }
      for (let k = 0; k < width; k++) table[p * width + k] /= sum;
    }
    let held = new Float32Array(half - 1), from = -(half - 1), made = 0; // "from" is where "held" begins
    return (input, last) => {
      const all = new Float32Array(held.length + input.length + (last ? half + 1 : 0));
      all.set(held); all.set(input, held.length);
      const out = [];
      for (;; made++) {
        const at = made * ratio, whole = Math.floor(at), first = whole - half + 1 - from, row = Math.round((at - whole) * PHASES) * width;
        if (first + width > all.length) break;
        let sum = 0;
        for (let k = 0; k < width; k++) sum += all[first + k] * table[row + k];
        out.push(sum);
      }
      const keep = Math.max(0, Math.floor(made * ratio) - half + 1 - from);
      held = all.slice(keep); from += keep;
      return Float32Array.from(out);
    };
  }

  // ---- The network ----

  function unpack(text) {
    const raw = atob(text), bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    const all = new Float32Array(bytes.buffer);
    let at = 0;
    return n => all.subarray(at, at += n);
  }

  // The power spectrum of a window of sound, by size.
  function spectrum(size) {
    const cos = new Float64Array(size / 2), sin = new Float64Array(size / 2), hann = new Float64Array(size), order = new Uint32Array(size);
    for (let i = 0; i < size / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / size); sin[i] = -Math.sin(2 * Math.PI * i / size); }
    for (let i = 0, bits = Math.log2(size); i < size; i++) {
      hann[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / size);
      for (let b = 0; b < bits; b++) if (i >> b & 1) order[i] |= 1 << bits - 1 - b;
    }
    const re = new Float64Array(size), im = new Float64Array(size), out = new Float64Array(size / 2 + 1);
    return (sound, at) => {
      for (let i = 0; i < size; i++) { re[order[i]] = sound[at + i] * hann[i]; im[i] = 0; }
      for (let half = 1; half < size; half *= 2) for (let a = 0, by = size / 2 / half; a < size; a += 2 * half) for (let k = 0; k < half; k++) {
        const c = cos[k * by], s = sin[k * by], i = a + k, j = i + half, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c;
        re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y;
      }
      for (let i = 0; i < out.length; i++) out[i] = Math.sqrt(re[i] * re[i] + im[i] * im[i]);
      return out;
    };
  }

  // One layer over columns of "rows" values per channel. "tall" and "wide" are the kernel's size in pitch and time.
  function layer(take, into, from, tall, wide, { apart = 1, before = (tall - 1) / 2 * apart, after = before, rows = ROWS } = {}) {
    const weights = take(into * from * tall * wide), bias = take(into), high = rows + before + after - (tall - 1) * apart;
    const pad = new Float32Array(rows + before + after);
    return columns => { // as many columns as the layer is wide; null is silence beyond the ends
      const out = new Float32Array(into * high);
      for (let o = 0; o < into; o++) out.fill(bias[o], o * high, (o + 1) * high);
      for (let t = 0; t < wide; t++) if (columns[t]) for (let i = 0; i < from; i++) {
        pad.set(columns[t].subarray(i * rows, (i + 1) * rows), before);
        for (let o = 0; o < into; o++) {
          const base = o * high, w = (o * from + i) * tall * wide + t;
          let f = 0;
          for (; f + 1 < tall; f += 2) {
            const a = weights[w + f * wide], b = weights[w + (f + 1) * wide], x = f * apart, y = x + apart;
            for (let r = 0; r < high; r++) out[base + r] += a * pad[x + r] + b * pad[y + r];
          }
          if (f < tall) { const a = weights[w + f * wide], x = f * apart; for (let r = 0; r < high; r++) out[base + r] += a * pad[x + r]; }
        }
      }
      return out;
    };
  }

  const relu = a => { for (let i = 0; i < a.length; i++) if (!(a[i] > 0)) a[i] = 0; return a; };
  const plus = (a, b) => { for (let i = 0; i < a.length; i++) a[i] += b[i]; return a; };

  // Turns a function of one column, or of a column and its neighbors, into one that takes columns
  // as they come. A null column ends the stream.
  const each = make => (column, next) => column ? next(make(column)) : next(null);
  const among = make => {
    let old = null, now = null;
    return (column, next) => {
      if (now) next(make([old, now, column]));
      old = now; now = column;
      if (!column) { old = null; next(null); }
    };
  };

  // Takes sound at 16 kHz with push(sound), and the rest with push(sound, true). Returns the
  // frames that are certain by now: { pitch, sure, level }, one for every 16 ms.
  function listener(text) {
    const take = unpack(text);
    const banks = [[1024, 1032], [2048, 2036], [512, 539]].map(([size, count]) => ({ size, places: take(count), values: take(count), of: spectrum(size) }));
    const stages = [], add = s => stages.push(s);
    const first = layer(take, 12, 3, 3, 3);
    add(among(c => { const out = relu(first(c.map(x => x && x.sound))); return { ...c[1], out }; }));
    const block = (tall, wide, apart) => {
      const a = layer(take, 12, 12, tall, wide, { apart }), b = layer(take, 12, 12, tall, wide, { apart }), by = wide === 3 ? among : each;
      const all = (run, c, key) => wide === 3 ? run(c.map(x => x && x[key])) : run([c[key]]), mid = c => wide === 3 ? c[1] : c;
      add(by(c => ({ ...mid(c), side: relu(all(a, c, "out")) })));
      add(by(c => ({ ...mid(c), out: relu(plus(all(b, c, "side"), mid(c).out)) })));
    };
    block(7, 3, 1); block(7, 1, 17); block(5, 1, 27); block(3, 1, 40); block(3, 1, 48); block(7, 3, 2);
    const narrow = layer(take, 4, 12, 3, 3, { before: 1, after: 0, rows: KEPT });
    const voicing = layer(take, 4, 4, 5, 1, { rows: BINS });
    const scores = layer(take, 1, 4, 1, 1, { rows: BINS });
    const gather = layer(take, 16, 5, 1, 3, { rows: 1 }), judge = layer(take, 1, 16, 1, 1, { rows: 1 });
    const kept = c => { const out = new Float32Array(12 * KEPT); for (let i = 0; i < 12; i++) out.set(c.subarray(i * ROWS, i * ROWS + KEPT), i * KEPT); return out; };
    add(among(c => {
      const x = relu(narrow(c.map(x => x && kept(x.out)))), v = voicing([x]), s = scores([x]), five = new Float32Array(5);
      for (let i = 0; i < 4; i++) { five[i] = -Infinity; for (let k = 0; k < BINS; k++) five[i] = Math.max(five[i], v[i * BINS + k]); }
      five[4] = c[1].mean;
      let top = 0;
      for (let k = 1; k < BINS; k++) if (s[k] > s[top]) top = k;
      let sum = 0, log = 0;
      for (const k of [top - 1, top, top + 1]) if (k >= 0 && k < BINS) { const e = Math.exp(s[k] - s[top]); sum += e; log += e * k; }
      return { five, level: c[1].level, loud: c[1].loud, pitch: 69 + 12 * (Math.log2(46.875 / 440) + log / sum * Math.log2(2093.75 / 46.875) / (BINS - 1)) };
    }));
    add(among(c => {
      const g = judge([relu(gather(c.map(x => x && x.five)))])[0];
      return { pitch: c[1].pitch, level: c[1].level, sure: c[1].loud ? 1 / (1 + Math.exp(-g)) : 0 };
    }));
    let out = [];
    const run = (column, k) => k === stages.length ? column && out.push(column) : stages[k](column, c => run(c, k + 1));

    let sound = new Float32Array(1024), lastPower = 0; // the widest window reaches 1024 back and ahead
    function column() {
      const planes = new Float32Array(3 * ROWS);
      banks.forEach(({ size, places, values, of }, p) => {
        const power = of(sound, 1024 - size / 2);
        for (let i = 0; i < places.length; i++) planes[p * ROWS + places[i] % ROWS] += power[places[i] / ROWS | 0] * values[i];
      });
      let mean = 0, peak = 0, power = 0;
      for (let i = 0; i < planes.length; i++) mean += planes[i] = Math.log(planes[i] + 1e-8);
      for (let i = 1024; i < 1024 + HOP; i++) { peak = Math.max(peak, Math.abs(sound[i])); power += sound[i] * sound[i]; }
      const level = 20 * Math.log10(Math.max(Math.sqrt((lastPower + power) / 512), 1e-7));
      lastPower = power;
      return { sound: planes, mean: mean / planes.length, loud: peak >= SILENCE, level };
    }
    return {
      push(more, last) {
        const whole = last ? Math.floor((sound.length - 1024 + more.length) / HOP) * HOP + 1024 : Infinity; // no frame for the last scrap
        const all = new Float32Array(sound.length + more.length + (last ? 1024 : 0));
        all.set(sound); all.set(more, sound.length); sound = all;
        let used = 0;
        for (const held = sound; used + 2048 <= held.length && (!last || used + 1024 + HOP <= whole); used += HOP) { sound = held.subarray(used, used + 2048); run(column(), 0); sound = held; }
        sound = sound.slice(used);
        if (last) run(null, 0);
        const done = out; out = [];
        return done;
      }
    };
  }

  // ---- From frames to notes ----

  // Cuts the frames into notes and gaps with the smallest total cost. A note costs HOLD, and
  // each of its frames how far it is from the note's pitch, how unsure and how quiet it is.
  function notes(frames, hold = 5) {
    const n = frames.length, cents = [...new Set(frames.filter(f => f.sure > 0).map(f => Math.round(f.pitch * 100)))].sort((a, b) => a - b);
    if (!cents.length) return [];
    const m = cents.length, mu = Float64Array.from(cents, c => c / 100), cost = new Float64Array(m).fill(Infinity), start = new Int32Array(m);
    const back = new Int32Array(n + 1), kind = new Int32Array(n + 1).fill(-1), level = k => frames[k < 0 ? -k - 1 : k >= n ? 2 * n - k - 1 : k]?.level ?? -140;
    let best = 0;
    for (let t = 0; t < n; t++) {
      const { pitch, sure } = frames[t], c = Math.max(0.01, Math.min(0.99, sure)), enter = best + hold;
      let left = -Infinity, right = -Infinity, low = 0;
      for (let j = 0; j < 5; j++) { left = Math.max(left, level(t - j)); right = Math.max(right, level(t + j)); }
      const extra = -Math.log(c / (1 - c)) + Math.max(0, Math.min(left, right) - level(t) - 3.0103);
      for (let j = 0; j < m; j++) {
        if (enter < cost[j]) { cost[j] = enter; start[j] = t; }
        cost[j] += extra + sure * Math.min(2, Math.abs(mu[j] - pitch));
        if (cost[j] < cost[low]) low = j;
      }
      if (cost[low] < best) { best = cost[low]; back[t + 1] = start[low]; kind[t + 1] = low; } else back[t + 1] = t;
    }
    const out = [];
    for (let b = n; b > 0; b = back[b]) if (kind[b] >= 0) {
      const own = frames.slice(back[b], b), a = back[b];
      // How far the voice sinks where the note begins, in decibels: a new syllable does that, a slide doesn't.
      let before = -200, after = -200, dip = 200;
      for (let j = 1; j <= 8; j++) { before = Math.max(before, level(a - 1 - j)); after = Math.max(after, level(a + j)); }
      for (let j = -4; j <= 5; j++) dip = Math.min(dip, level(a + j));
      out.push({ dip: Math.max(0, Math.min(before, after) - dip), start: back[b] * FRAME, end: b * FRAME, pitch: mu[kind[b]], sure: own.reduce((s, f) => s + f.sure, 0) / own.length });
    }
    return out.reverse().filter(o => o.end - o.start > 0.06);
  }

  // A take as it comes in: { rate } starts one, { sound } adds to it and { end: true } ends it.
  // Answers with { frames, until, notes } on the way and { done, notes, sound, rate } at the end.
  function session(weights, answer) {
    let to16, ear, frames, sound, looked;
    return data => {
      if (data.rate) { to16 = resampler(data.rate); ear = listener(weights); frames = []; sound = []; looked = 0; return; }
      const part = to16(data.sound || new Float32Array(0), data.end), fresh = ear.push(part, data.end);
      frames.push(...fresh); sound.push(part);
      if (data.end) {
        const all = new Float32Array(sound.reduce((n, s) => n + s.length, 0));
        sound.reduce((at, s) => (all.set(s, at), at + s.length), 0);
        return answer({ done: true, frames, notes: notes(frames), sound: all, rate: RATE });
      }
      if (!fresh.length) return;
      const look = frames.length - looked > 25 + frames.length / 500; // notes are worth another look every 0.4 seconds, in long takes less often
      if (look) looked = frames.length;
      answer({ frames: fresh, until: frames.length * FRAME, ...(look ? { notes: notes(frames) } : {}) });
    };
  }

  // For the piano, which the app listens to (piano/). This only prepares the sound: 44.1 kHz
  // for the app, about a second at a time as text, and a smaller copy to play back.
  const PIANO = 44100, COPY = 22050, TEXT = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  function packer(answer) {
    let toPiano, toCopy, held = [], count = 0, copy = [];
    const whole = part => Int16Array.from(part, x => Math.round(Math.max(-1, Math.min(1, x)) * 32767));
    const text = parts => {
      const bytes = parts.flatMap(p => [new Uint8Array(p.buffer)]), all = new Uint8Array(bytes.reduce((n, b) => n + b.length, 0));
      bytes.reduce((at, b) => (all.set(b, at), at + b.length), 0);
      let out = "";
      for (let i = 0; i < all.length; i += 3) {
        const v = all[i] << 16 | (all[i + 1] || 0) << 8 | (all[i + 2] || 0), left = all.length - i;
        out += TEXT[v >> 18] + TEXT[v >> 12 & 63] + (left > 1 ? TEXT[v >> 6 & 63] : "=") + (left > 2 ? TEXT[v & 63] : "=");
      }
      return out;
    };
    return data => {
      if (data.rate) { toPiano = resampler(data.rate, PIANO); toCopy = resampler(data.rate, COPY); return; }
      const sound = data.sound || new Float32Array(0), part = whole(toPiano(sound, data.end));
      held.push(part); count += part.length; copy.push(whole(toCopy(sound, data.end)));
      if (count < PIANO && !data.end) return;
      const message = { piano: text(held) };
      held = []; count = 0;
      if (data.end) {
        const all = new Float32Array(copy.reduce((n, c) => n + c.length, 0));
        let at = 0;
        for (const c of copy) for (const x of c) all[at++] = x / 32767;
        copy = []; Object.assign(message, { end: true, sound: all, rate: COPY });
      }
      answer(message);
    };
  }

  return { RATE, FRAME, resampler, listener, notes, session, packer };
})();

if (typeof importScripts === "function") {
  const answer = m => postMessage(m, m.sound ? [m.sound.buffer] : []);
  let take = null;
  onmessage = e => {
    if (e.data.piano) take = Pitch.packer(answer);
    else if (!take) { importScripts("pitch-weights.js"); take = Pitch.session(PITCH_WEIGHTS, answer); }
    take(e.data);
  };
}
if (typeof module !== "undefined") module.exports = Pitch;
