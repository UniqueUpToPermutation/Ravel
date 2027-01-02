// Notes sung to a click: made-up sound through pitch.js, and made-up timing through rhythm.js.
const fs = require("fs"), path = require("path"), web = path.join(__dirname, "../web/");
const Pitch = require(web + "pitch.js"), WEIGHTS = require(web + "pitch-weights.js"), Rhythm = require(web + "rhythm.js");
let bad = 0, seed = 7;
const check = (name, ok, more = "") => { if (!ok) bad++; console.log((ok ? "yes " : "NO  ") + name + (more && " " + more)); };
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const normal = () => Math.sqrt(-2 * Math.log(random() + 1e-9)) * Math.cos(2 * Math.PI * random());
// [pitch, beats]; null is a rest
const TUNE = [[62, 1], [66, 1], [69, 1.5], [67, .5], [66, 1], [64, 1], [62, 2], [null, 1], [69, .5], [69, .5], [71, 1], [69, 1], [66, 2], [64, 1], [62, 3]];
const laid = tune => { let t = 0; return tune.flatMap(([p, d]) => { const on = t * 960; t += d; return p === null ? [] : [{ on, off: t * 960, pitch: p }]; }); };
const text = list => list.map(n => `${n.on / 960}-${n.off / 960}:${n.pitch}`).join(" ");

// A voice: harmonics, vibrato, a soft start and breath between the notes.
function sing(notes, bpm, rate, { late = 0, off = 0 } = {}) {
  const beat = 60 / bpm, end = notes[notes.length - 1].off / 960 * beat + 1, out = new Float32Array(Math.ceil(end * rate));
  for (const n of notes) {
    const a = n.on / 960 * beat + late, long = (n.off - n.on) / 960 * beat - 0.06;
    let phase = 0;
    for (let i = 0; i < long * rate; i++) {
      const t = i / rate, hz = 440 * 2 ** ((n.pitch + off + 0.25 * Math.sin(2 * Math.PI * 5.5 * t) * Math.min(1, t * 3) - 69) / 12);
      phase += 2 * Math.PI * hz / rate;
      let v = 0;
      for (let h = 1; h < 9; h++) v += Math.sin(h * phase) / h ** 1.3;
      out[Math.floor(a * rate) + i] += 0.12 * v * Math.min(1, t / 0.03, (long - t) / 0.05);
    }
  }
  for (let i = 0; i < out.length; i++) out[i] += 0.0008 * normal();
  return out;
}
function hear(sound, rate, piece) {
  const to16 = Pitch.resampler(rate), ear = Pitch.listener(WEIGHTS), frames = [];
  for (let i = 0; i < sound.length; i += piece) { const last = i + piece >= sound.length; frames.push(...ear.push(to16(sound.subarray(i, i + piece), last), last)); }
  return Pitch.notes(frames);
}

const tune = laid(TUNE), options = { bpm: 96, key: 2, shortest: 240 };
for (const [rate, piece] of [[48000, 4096], [44100, 128]]) {
  const heard = hear(sing(tune, 96, rate, { late: 0.11, off: -0.3 }), rate, piece), r = Rhythm.write(heard, options);
  check(`a tune at ${rate}, 0.11 s late and flat`, text(r.notes) === text(tune), text(r.notes) === text(tune) ? `late ${r.late.toFixed(2)}` : "\n  " + text(r.notes) + "\n  " + text(tune));
}
check("silence", hear(new Float32Array(48000), 48000, 4096).length === 0 && Rhythm.write([], options).notes.length === 0);
check("an octave for a higher part", Rhythm.write(hear(sing(laid([[50, 1], [52, 1], [54, 1], [55, 1]]), 96, 48000), 48000, 4096), { ...options, middle: 74 }).notes.map(n => n.pitch).join() === "74,76,78,79");

// Timing and pitch as uneven as people's, without the sound.
const RHYTHMS = [[1, 1, 1, 1], [1.5, .5, 2], [.5, .5, 1, .5, .5, 1], [2, 1, 1], [3, 1], [.75, .25, 1, 2], [1, .5, .25, .25, 2], [1 / 3, 1 / 3, 1 / 3, 1, 2], [4]];
function trial(bpm, blur, cents, options = {}) {
  let right = 0, place = 0, name = 0, doubt = 0, sure = 0, all = 0;
  for (let k = 0; k < 150; k++) {
    let p = 62 + Math.floor(random() * 10);
    const scale = [0, 2, 4, 5, 7, 9, 11], off = (random() - 0.5) * 0.7, late = random() * 0.12;
    const steps = [...Array(4)].flatMap(() => RHYTHMS[Math.floor(random() * RHYTHMS.length)]).map(d => {
      do p += Math.floor(random() * 9) - 4; while (!scale.includes((p % 12 + 12) % 12) || p < 55 || p > 79);
      return [p, d];
    });
    const notes = laid(steps).map(n => ({ ...n, on: Math.round(n.on), off: Math.round(n.off) })), s = t => t / 960 * 60 / bpm + late;
    const heard = notes.map(n => ({ start: s(n.on) + normal() * blur, end: s(n.off) - 0.04 - random() * 0.08, pitch: n.pitch + off + normal() * cents / 100, sure: 0.9 }));
    const got = Rhythm.write(heard, { bpm, key: 0, ...options }).notes;
    notes.forEach((n, i) => {
      const g = got.find(g => g.heard === heard[i]); all++;
      if (!g) return;
      const okay = g.on === n.on, named = g.pitch === n.pitch; place += okay; name += named; right += okay && g.off === n.off && named;
      if (g.other !== null) doubt++; else if (!named) sure++;
    });
  }
  const share = x => Math.round(x / all * 100);
  return { right: share(right), place: share(place), name: share(name), doubt: share(doubt), wrong: share(sure) };
}
// Sung off the cuff: joined notes that slide in from below and sag at the end, a little flat, in another key than the piece says.
{
  const tune = [[59, 2], [63, 1], [66, 1], [71, 2], [70, 1.5], [68, .5], [66, .5], [68, .5], [66, 1], [63, 1], [61, .5], [63, .5], [61, .5], [59, .5], [null, 1], [59, 2], [63, 1], [64, .5], [63, .5], [61, 1], [59, 3]];
  const notes = laid(tune), at = t => t / 960 / 2, heard = notes.flatMap((n, k) => {
    const a = at(n.on) + 0.02 * Math.sin(k * 7), b = at(n.off) + (notes[k + 1] && notes[k + 1].on === n.off ? 0.02 * Math.sin(k * 7 + 7) : -0.1), pitch = n.pitch - 0.25 + 0.12 * Math.sin(k * 5);
    const first = !k || notes[k - 1].off < n.on, last = b - a > 0.3 && (!notes[k + 1] || notes[k + 1].on > n.off), sing = (start, end, pitch, dip) => ({ start, end, pitch, dip, sure: 0.9 });
    return [...(first ? [sing(a, a + 0.13, pitch - 1, 30), sing(a + 0.13, b - (last ? 0.1 : 0), pitch, 1)] : [sing(a, b - (last ? 0.1 : 0), pitch, k % 3 ? 2 : 12)]), ...(last ? [sing(b - 0.1, b, pitch + 0.8, 2)] : [])];
  });
  const got = Rhythm.write(heard, { bpm: 120, key: 0, shortest: 120 }).notes, want = notes.map(n => n.on / 960 + ":" + n.pitch).join(" "), is = got.map(n => n.on / 960 + ":" + n.pitch).join(" ");
  check("slides aren't notes, and what was sung says the key", is === want, is === want ? "" : is + " for " + want);
  const late = Rhythm.write(heard.map(n => ({ ...n, start: n.start + 0.3, end: n.end + 0.3 })), { bpm: 120, key: 0, shortest: 120, fresh: true });
  check("a microphone never used before may be a third of a second late", Math.abs(late.late - 0.3) < 0.04 && late.notes[0].on === 0, late.late);
}
for (const [what, least, ...more] of [["steady singer", 90, 80, 0.025, 12], ["less steady", 75, 80, 0.045, 20], ["fast", 75, 126, 0.03, 15]]) {
  const r = trial(...more);
  check(`${what}: most notes right`, r.right >= least, JSON.stringify(r));
}
// The same from the curve of the voice, frame by frame: it slides from note to note, swings beyond each one, and starts from below after a rest.
function voice(notes, bpm, { key = 0, late = 0, blur = 0, off = 0, rough = 0.12 } = {}) {
  const on = notes.map(n => n.on / 960 * 60 / bpm + late + normal() * blur), frames = [];
  let p = notes[0].pitch - 2, v = 0, k = -1, flat = 0, wave = 0;
  for (let t = 0; t < notes[notes.length - 1].off / 960 * 60 / bpm + late + 0.5; t += 0.016) {
    while (k + 1 < notes.length && t >= on[k + 1]) { k++; flat = normal() * 0.12; if (k && notes[k].on > notes[k - 1].off) { p = notes[k].pitch - 1.5; v = 0; } }
    const n = notes[Math.max(0, k)], end = k < 0 ? 0 : n.off / 960 * 60 / bpm + late, rest = k < 0 || t > end - 0.03 && (!notes[k + 1] || notes[k + 1].on > n.off), since = k < 0 ? 1 : t - on[k];
    for (let j = 0; j < 4; j++) { v += (900 * (n.pitch + off + flat - p) - 36 * v) * 0.004; p += v * 0.004; }
    wave += normal() * rough * 0.4 - wave * 0.15;
    const next = notes[k + 1] && on[k + 1] - t < since ? notes[k + 1] : n, near = Math.min(since, notes[k + 1] ? on[k + 1] - t : 1), sink = next.soft ? 0 : Math.max(0, 14 - near * 250);
    frames.push(rest ? { pitch: 45 + random() * 20, sure: 0.02, level: -75 } : { pitch: p + wave, sure: 0.96, level: -28 - sink + normal() * 0.5 });
  }
  return frames;
}
function sung(bpm, blur, { times = 60, old = false, rhythms = RHYTHMS } = {}) {
  let right = 0, all = 0, more = 0;
  for (let k = 0; k < times; k++) {
    const key = Math.floor(random() * 12) - 5, scale = [0, 2, 4, 5, 7, 9, 11].map(x => (x + key * 7 + 84) % 12), late = random() * 0.1;
    let p = 60 + Math.floor(random() * 8);
    while (!scale.includes(p % 12)) p++;
    const notes = laid([...Array(5)].flatMap(() => rhythms[Math.floor(random() * rhythms.length)]).map(d => {
      let q; do q = p + Math.floor(random() * 11) - 5; while (!scale.includes(q % 12) || q < 53 || q > 76);
      p = q; return [p, d];
    })).map(n => ({ ...n, on: Math.round(n.on), off: Math.round(n.off), soft: random() < 0.5 }));
    notes.forEach((n, i) => { if (i && notes[i - 1].pitch === n.pitch) n.soft = false; });
    const frames = voice(notes, bpm, { late, blur, off: (random() - 0.5) * 0.6 });
    const got = Rhythm.write(Pitch.notes(frames), { bpm, key: 0, shortest: 240, ...(old ? {} : { frames }) }).notes;
    right += notes.filter(n => got.some(g => g.on === n.on && g.pitch === n.pitch)).length; all += notes.length; more += Math.max(0, got.length - notes.length);
  }
  return { right: Math.round(right / all * 100), more: Math.round(more / all * 100) };
}
for (const [what, least, ...how] of [["steady", 93, 90, 0.02], ["less steady", 88, 90, 0.04], ["fast", 83, 126, 0.03]]) {
  const r = sung(...how), before = process.env.SLOW ? " before " + JSON.stringify(sung(...how, { old: true })) : "";
  check(`a ${what} voice with slides, in any key`, r.right >= least, JSON.stringify(r) + before);
}
{ // swinging a semitone beyond a note, on the way up to it, makes no note of its own
  const notes = laid([[59, 2], [64, 2], [68, 1.5], [71, .5], [70, 1], [68, 1], [66, 2]]), frames = voice(notes, 120, { rough: 0.05 }), at = Math.round(2 / 0.016);
  for (let i = 0; i < 14; i++) frames[at + i].pitch = Math.max(frames[at + i].pitch, 68.5 + 0.6 * Math.sin(Math.PI * i / 13) - 0.2);
  const got = Rhythm.write(Pitch.notes(frames), { bpm: 120, key: 0, shortest: 240, frames }).notes;
  check("no note for a swing beyond the next one", text(got.map(n => ({ ...n, off: n.on }))) === text(notes.map(n => ({ ...n, off: n.on }))), text(got));
  const r = Rhythm.write(Pitch.notes(frames), { bpm: 120, key: 0, frames, offset: 0 }), list = r.notes.map(n => ({ on: n.on, off: n.off, name: n.pitch - 12 * r.octaves, start: n.heard.start, end: n.heard.end }));
  const joined = [{ ...list[0], off: list[1].off, end: list[1].end }, ...list.slice(2)], other = r.others(joined, 0)[0];
  check("two notes written as one: the likeliest other reading is the two", other.kind === "split" && String(other.notes.map(n => [n.on, n.name])) === String(list.slice(0, 2).map(n => [n.on, n.name])), JSON.stringify(other));
  const wrong = list.map((n, k) => k === 2 ? { ...n, name: n.name + 1 } : n), better = r.others(wrong, 2)[0];
  check("a wrong name: the likeliest other reading is the right one", better.kind === "name" && better.notes[0].name === list[2].name && better.cost < 0, JSON.stringify(better));
  const while_ = Array.from({ length: 12 }, () => frames).flat(), began = Date.now(), all = Rhythm.write(Pitch.notes(while_.concat(while_, while_, while_, while_, while_, while_, while_)), { bpm: 120, key: 0, frames: while_.concat(while_, while_, while_, while_, while_, while_, while_) });
  check("a long take in reasonable time", all.notes.length > 300 && Date.now() - began < 9000, process.env.SLOW ? `${Math.round(while_.length * 8 * 0.016 / 60)} minutes in ${Date.now() - began} ms` : "");
}
// Beats that come and go, as when no click was used.
const free = { ticks: [0, 960, 1920, 2880, 3840], seconds: [0.5, 1.1, 1.9, 2.4, 3.2] };
check("beats of uneven length", Rhythm.write([[0.5, 1.1, 60], [1.1, 1.5, 62], [1.5, 1.9, 64], [1.9, 3.2, 65]].map(([start, end, pitch]) => ({ start, end, pitch, sure: 1 })), { beats: free, exact: true, key: 0 }).notes.map(n => n.on).join() === "0,960,1440,1920");

// A piano: two hands, chords that aren't struck quite together, and pedal that holds notes too long.
const piece = (() => {
  const out = [], add = (on, d, hand, ...pitches) => pitches.forEach(pitch => out.push({ on: on * 960, off: (on + d) * 960, pitch, hand }));
  [[48, 55, 60], [45, 52, 60], [41, 48, 57], [43, 50, 59]].forEach(([a, b, c], bar) => { // broken chords that reach above middle C
    for (const beat of [0, 2]) { add(bar * 4 + beat, .5, 1, a); add(bar * 4 + beat + .5, .5, 1, b); add(bar * 4 + beat + 1, 1, 1, c); }
  });
  [[[76, 79, 84], 2], [[74], 1], [[72], 1], [[72, 76], 1.5], [[74], .5], [[76], 2], [[69, 72, 77], 2], [[76], 1], [[74], 1], [[71, 74, 79], 4]].reduce((t, [p, d]) => { add(t, d, 0, ...p); return t + d; }, 0);
  return out.sort((a, b) => a.on - b.on || a.pitch - b.pitch);
})();
const plain = list => list.map(n => `${n.on / 960}-${n.off / 960}:${n.pitch}${n.hand ? "L" : ""}`).join(" ");
function play(times, time) {
  let same = 0;
  for (let k = 0; k < times; k++) {
    const late = random() * 0.1, heard = piece.map(n => ({ start: time(n.on) + late + normal() * 0.012, end: time(n.off) + late + random() * 0.1 - 0.03, pitch: n.pitch, sure: 1 }));
    same += plain(Rhythm.write(heard, { ...(play.beats ? { beats: play.beats } : { bpm: 100 }), key: 0, hands: 2 }).notes) === plain(piece);
  }
  return Math.round(same / times * 100);
}
const clicked = play(60, t => t / 960 * 0.6);
check("two hands at a piano, every note right", clicked >= 90, clicked + "% of times");
check("a bass note just before the first beat stays", plain(Rhythm.write([{ start: 0, end: 0.5, pitch: 40 }, { start: 0.09, end: 0.6, pitch: 72 }, { start: 0.6, end: 1.2, pitch: 74 }, { start: 1.2, end: 1.8, pitch: 76 }, { start: 1.8, end: 2.4, pitch: 77 }], { bpm: 100, hands: 2, key: 0, exact: true }).notes).startsWith("0-"));
// The same played freely, between 75 and 130 a minute, with taps as uneven as people's.
const moments = [0.8];
for (let k = 1; k <= 16; k++) moments.push(moments[k - 1] + 0.62 + 0.16 * Math.sin(k / 2));
const freely = t => { const k = Math.min(15, Math.floor(t / 960)); return moments[k] + (t / 960 - k) * (moments[k + 1] - moments[k]); };
let fits = 0;
for (let k = 0; k < 60; k++) {
  const taps = moments.slice(0, 16).map(m => m - 0.04 + normal() * 0.025), starts = piece.map(n => freely(n.on) + normal() * 0.012).sort((a, b) => a - b), seconds = Rhythm.tapped(taps, starts);
  play.beats = { seconds, ticks: seconds.map((_, i) => i * 960) };
  fits += seconds.length === 16 && play(1, freely) === 100;
}
check("played freely, with the beats tapped", fits >= 45, Math.round(fits / 60 * 100) + "% of times");
check("no beats in one tap", Rhythm.tapped([1], [1]) === null);
// The same without taps: the beats are found in what was played.
let learned = 0;
for (let k = 0; k < 20; k++) {
  const found = Rhythm.find(piece.map(n => ({ start: freely(n.on) + normal() * 0.012, end: freely(n.off), pitch: n.pitch, sure: 1 })), { bar: 4 });
  learned += !!found && found.seconds.length >= 15 && found.seconds.slice(0, 15).every((t, i) => Math.abs(t - moments[i]) < 0.06);
}
check("the beats found by themselves, from the first of a bar", learned >= 17, learned + " of 20");
check("half and twice as fast", Rhythm.respeed([1, 2, 3], 2).join() === "1,1.5,2,2.5,3" && Rhythm.respeed([1, 2, 3, 4], 0.5).join() === "1,3");
check("no tempo in three notes", Rhythm.find([1, 2, 3].map(t => ({ start: t, end: t + 1, pitch: 60 }))) === null);
// Half an hour must not take long.
const long = Array.from({ length: 12000 }, (_, k) => ({ start: k * 0.15 + normal() * 0.01, end: k * 0.15 + 0.3, pitch: 40 + Math.floor(random() * 45), sure: 1 })), began = Date.now();
check("12,000 notes", Rhythm.write(long, { bpm: 100, hands: 2, key: 0 }).notes.length > 11000 && Date.now() - began < 5000);
const then = Date.now();
check("and their beats", Rhythm.find(long).seconds.length > 1000 && Date.now() - then < 8000, process.env.SLOW ? Date.now() - then + " ms" : "");
// Clapping along with a click, to measure the delay. The click itself may be heard too, softly.
function clapped(late, blur, { bleed = 0, noise = 0.001, skip = 0 } = {}) {
  const clicks = Array.from({ length: 8 }, (_, k) => 2 + k * 0.75), level = Array.from({ length: 1900 }, () => Math.abs(normal()) * noise);
  const strike = (t, loud) => { for (let i = 0; i < 16; i++) { const at = Math.round(t * 200) + i; level[at] = Math.max(level[at], loud * Math.exp(-i / 4)); } };
  clicks.forEach((t, k) => { if (bleed) strike(t + 0.02, bleed); if (k >= skip) strike(t + late + normal() * blur, 0.3 + random() * 0.3); });
  return Rhythm.delay(Rhythm.claps(level).map(c => ({ at: c.at / 200, loud: c.loud })), clicks);
}
for (const late of [-0.02, 0.06, 0.24, 0.42]) {
  const all = Array.from({ length: 40 }, () => clapped(late, 0.02, { skip: 1 }));
  check(`a delay of ${late} s`, all.filter(d => d !== null && Math.abs(d - late) < 0.025).length >= 38);
}
check("with the click from a speaker", Math.abs(clapped(0.25, 0.015, { bleed: 0.05 }) - 0.25) < 0.025);
check("no claps, no delay", clapped(0, 0, { skip: 8 }) === null && clapped(0.2, 0.2) === null);
process.exit(bad ? 1 : 0);
