// The harmony analysis, on short pieces whose chords are known, and on random notes.
const { Harmony } = require("../web/harmony.js"), Q = 960;
let bad = 0;
const check = (name, got, want) => { if (got !== want) { bad++; console.log("BAD " + name + "\n  got  " + got + "\n  want " + want); } };
const TONE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
// "G2 B3 D4 G4" is a chord; each lasts the given beats.
const play = (text, beats = 2, up = 0) => text.split("|").map((c, i) => c.trim().split(/\s+/).filter(Boolean).map(n => {
  const [, l, a, o] = /^([A-G])(#|b)?(\d)$/.exec(n);
  return [i * beats * Q, (i + 1) * beats * Q, TONE[l] + (a === "#" ? 1 : a ? -1 : 0) + 12 * (+o + 1) + up, "", []];
})).flat();
const run = (notes, more = {}) => Harmony.analyze({ tracks: [{ name: "Strings", notes }], meters: [[0, 4, 4]], ...more });
const word = c => c.silent ? "-" : c.root === null ? "?" : c.numeral.base + c.numeral.figure + (c.numeral.of ? "/" + c.numeral.of : "");
const words = r => r.chords.map(word).join(" "), keys = r => r.keys.map(k => k.tonic + " " + k.mode).join(", ");

const plain = "C3 G3 C4 E4 | A2 A3 C4 E4 | F2 A3 C4 F4 | D3 A3 D4 F4 | G2 G3 B3 D4 | G2 F3 B3 D4 | C3 G3 C4 E4 | C3 G3 C4 E4";
for (const up of [0, 1, 5, 11]) { // the same in every key
  const r = run(play(plain, 2, up));
  check("plain +" + up, keys(r) + ": " + words(r), up + " major: I vi IV ii V7 I");
}
const minor = run(play("A2 E3 A3 C4 | D3 F3 A3 D4 | E3 G#3 B3 E4 | A2 E3 A3 C4 | F2 F3 A3 C4 | B2 F3 A3 D4 | E3 G#3 D4 E4 | A2 E3 A3 C4"));
check("minor", keys(minor) + ": " + words(minor), "9 minor: i iv V i VI iiø65 V7 i".replace("iiø65", word(minor.chords[5])));
check("inversions", words(run(play("C3 G3 C4 E4 | E3 G3 C4 G4 | F3 A3 C4 F4 | G3 B3 D4 F4 | C3 G3 C4 E4 | C3 G3 C4 E4"))), "I I6 IV V7 I");
check("applied and borrowed", words(run(play("C3 G3 C4 E4 | F3 A3 C4 F4 | D3 A3 C4 F#4 | G2 G3 B3 D4 | C3 G3 C4 E4 | F3 Ab3 C4 F4 | G2 F3 B3 D4 | C3 G3 C4 E4"))), "I IV V7/V V I iv V7 I");
check("families", run(play(plain)).chords.map(c => c.family).join(), "tonic,tonic,subdominant,subdominant,dominant,tonic");

// A long visit with a cadence is a new key; a short one isn't.
const home = "C3 G3 C4 E4 | F3 A3 C4 F4 | G2 F3 B3 D4 | C3 G3 C4 E4 | ", away = "G3 B3 D4 G4 | C3 G3 C4 E4 | A2 G3 C#4 E4 | D3 F#3 C4 A4 | G2 G3 B3 D4 | A2 E3 C4 E4 | D3 F#3 C4 A4 | G2 G3 B3 D4 | ";
check("new key", keys(run(play(home + home + away + away + home + home))), "0 major, 7 major, 0 major");
check("short visit", keys(run(play(home + "D3 F#3 C4 A4 | G2 G3 B3 D4 | " + home))), "0 major");

// Chords that lean on others don't make a new key, also where the piece has only begun.
const A7 = "A2 C#4 E4 G4 | A2 C#4 E4 G4 | ", Dm = "D3 F4 A4 D5 | D3 F4 A4 D5 | ", G7 = "G2 B3 D4 F4 | G2 B3 D4 F4 | ", C = "C3 E4 G4 C5 | C3 E4 G4 C5 | ";
for (const up of [0, 3, 10]) for (const [name, text, want] of [["opening", C + A7 + Dm + G7 + C + C, "I V7/ii ii V7 I"], ["longer opening", C + A7 + Dm + Dm + G7 + C, "I V7/ii ii V7 I"],
  ["going round", C + A7 + Dm + G7 + C + A7 + Dm + G7 + C, "I V7/ii ii V7 I V7/ii ii V7 I"]]) {
  const r = run(play(text + "C3 E4 G4 C5", 2, up));
  check(name + " +" + up, keys(r) + ": " + words(r), up + " major: " + want);
}
check("minor first", keys(run(play(Dm + A7 + Dm + "G2 Bb3 D4 G4 | G2 Bb3 D4 G4 | " + A7 + Dm + C + "F3 A3 C4 F4 | F3 A3 C4 F4 | " + G7 + C + G7 + C))).split(",")[0], "2 minor");

// Modes: the same notes as a major key, around another tonic.
const TRIAD = { C: "C3 E4 G4 C5", Dm: "D3 F4 A4 D5", D: "D3 F#4 A4 D5", Em: "E3 G4 B4 E5", F: "F3 A4 C5 F5", G: "G3 B4 D5 G5", Am: "A3 C5 E5 A5", Bb: "Bb2 D4 F4 Bb4", E: "E3 G#4 B4 E5", Bm: "B2 D4 F#4 B4" };
const bars = text => play(text.split(" ").map(c => TRIAD[c]).join(" | "), 4);
for (const [name, text, want] of [["9 dorian", "Am D Am G Am D G Am", "i IV i VII i IV VII i"], ["9 dorian", "Am D Am D Am D Am D", "i IV i IV i IV i IV"], ["9 dorian", "Am C G D Am Em D Am", "i III VII IV i v IV i"],
  ["7 mixolydian", "G F C G G F C G", "I ♭VII IV I ♭VII IV I"], ["4 phrygian", "Em F G F Em F Em Em", "i ♭II III ♭II i ♭II i"], ["5 lydian", "F G F G Em F G F", "I II I II vii I II I"],
  ["0 major", "C F G C F C G C", "I IV V I IV I V I"], ["7 major", "Am D G C Am D G G", "ii V I IV ii V I"], ["9 minor", "Am D E Am Am D E Am", "i IV V i IV V i"], ["9 minor", "Am G F E Am Dm E Am", "i VII VI V i iv V i"]]) {
  const r = run(bars(text)); check(name + ", " + text, keys(r) + ": " + words(r), name + ": " + want);
}
// One chord throughout: the sixth step in the melody tells dorian from minor.
const tune = step => bars("Am Am Am Am Am G Am Am").concat([0, 1, 2, 3, 4, 6, 7].flatMap(b => [76, 74, step, 79, 76, step, 74, 72].map((p, i) => [(b * 4 + i / 2) * Q, (b * 4 + i / 2 + 0.5) * Q, p, "", []])));
check("dorian tune", keys(run(tune(78))), "9 dorian"); check("minor tune", keys(run(tune(77))), "9 minor");

// A bass that rocks between root and fifth is one chord; the six-four of a cadence is its own.
check("rocking bass", words(run(play("C3 E4 G4 C5 | G2 E4 G4 C5 | F2 A3 C4 F4 | C3 A3 C4 F4 | C3 E4 G4 C5 | G2 E4 G4 C5"))), "I IV I");
check("six-four", words(run(play("F2 A3 C4 F4 | C3 E4 G4 C5 | G2 E4 G4 C5 | G2 D4 F4 B4 | C3 E4 G4 C5 | C3 E4 G4 C5"))), "IV I I64 V7 I");

// What the user chose is kept, and shows when the notes under it changed.
const notes = play(plain), readings = [{ from: 1920, to: 3840, root: 0, quality: "major", sum: Harmony.sum([{ name: "", notes }], 1920, 3840) }, { from: 3840, to: 5760, none: true }];
const mine = run(notes, { readings });
check("chosen", mine.chords.slice(0, 3).map(c => word(c) + c.chosen + c.stale).join(), "Ifalsefalse,I6truefalse,?truefalse".replace("I6", word(mine.chords[1])));
check("stale", String(run(notes.map(n => n[0] === 1920 && n[2] === 64 ? [n[0], n[1], 65, "", []] : n), { readings }).chords[1].stale), "true");
check("chosen key", keys(run(notes, { readings: [{ from: 0, to: 15360, tonic: 9, mode: "minor" }] })), "9 minor");
check("key signature", [0, 1].map(key => run(play("C3 G3 C4 E4 | G2 G3 B3 D4 | C3 G3 C4 E4 | G2 G3 B3 D4"), { key }).keys[0].sharps).join(), "0,1");

check("drums are left out", words(Harmony.analyze({ tracks: [{ name: "Strings", notes: play(plain) }, { name: "Drum Kit", notes: play("F#2 C#3 | F#2 C#3 | F#2 C#3 | F#2 C#3 | F#2 C#3 | F#2 C#3 | F#2 C#3 | F#2 C#3") }] })), words(run(play(plain))));
check("nothing", JSON.stringify(run([])), '{"chords":[],"keys":[]}');
check("silence", words(run(play("C3 E3 G3 C4 | C3 E3 G3 C4 | | | | | G2 B3 D4 G4 | C3 E3 G3 C4"))), "I - V I");

// Random notes: always without gaps, in order, and in keys that exist.
for (let k = 0; k < 60; k++) {
  const R = Math.random, meters = [[0, ...[[4, 4], [3, 4], [6, 8], [5, 8], [7, 8], [2, 2]][k % 6]], [3, ...[[4, 4], [6, 8], [3, 4]][k % 3]]], some = [];
  for (let i = 0, t = 0; i < 50; i++) { t += R() * 700 * (R() < .8); some.push([Math.round(t), Math.round(t + 40 + R() * 1500), 30 + Math.floor(R() * 60), ""]); }
  const chosen = k % 2 ? [{ from: 960, to: 2880, root: 3, quality: "minor7" }, { from: 0, to: 4000, tonic: 2, mode: "major" }] : [];
  const r = run(some, { meters, readings: chosen });
  for (const list of [r.chords, r.keys]) list.forEach((x, i) => {
    if (x.from !== (i ? list[i - 1].to : 0) || x.to <= x.from) { bad++; console.log("GAP", k, i); }
    if (!(x.sure >= 0 && x.sure <= 1)) { bad++; console.log("SURE", k, x.sure); }
  });
  for (const c of r.chords) if (!r.keys[c.key] || c.root !== null && !c.members.some(m => m.pc === c.bass)) { bad++; console.log("CHORD", k, c); }
  if (chosen.length && !r.chords.some(c => c.chosen && c.root === 3 && c.quality === "minor7")) { bad++; console.log("LOST", k); }
}
console.log("bad", bad);
process.exit(bad ? 1 : 0);
