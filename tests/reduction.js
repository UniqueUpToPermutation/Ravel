// The harmony staves: how dissonances are named and resolved, on passages with known answers, and random notes.
const { Reduction } = require("../web/reduction.js"), { Harmony } = require("../web/harmony.js"), Q = 960;
let bad = 0;
const check = (name, got, want) => { if (got !== want) { bad++; console.log("BAD " + name + "\n  got  " + got + "\n  want " + want); } };
const TONE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const pitch = s => { const [, l, a, o] = /^([A-G])(#|b)?(\d)$/.exec(s); return TONE[l] + (a === "#" ? 1 : a ? -1 : 0) + 12 * (+o + 1); };
const named = p => ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"][p % 12] + (Math.floor(p / 12) - 1);
// "C5:1 D5:.5 -:1" is a line, "C4+E4:2" a chord in it.
const line = text => { let t = 0; return text.split(/[\s|]+/).filter(Boolean).flatMap(w => { const [n, b] = w.split(":"), on = t; t += b * Q; return n === "-" ? [] : n.split("+").map(x => [on, t, pitch(x), "", []]); }); };
const CHORD = { C: [0, "major"], F: [5, "major"], G: [7, "major"], G7: [7, "dominant7"], Am: [9, "minor"], Dm7: [2, "minor7"], "B°": [11, "diminished"], "B°7": [11, "diminished7"], "C+": [0, "augmented"], "?": [null] };
const spans = text => { let t = 0; return text.split(" ").map(w => { const [n, b] = w.split(":"), from = t, [root, quality] = CHORD[n]; t += b * Q;
  return { from, to: t, root, quality, members: root === null ? [] : Harmony.QUALITIES[quality].map((x, i) => ({ pc: (root + x) % 12, role: ["root", "third", "fifth", "seventh", "ninth"][i] })) }; }); };
const run = (chords, ...lines) => Reduction.reduce({ tracks: lines.map((l, id) => ({ id, name: "Violin " + id, notes: line(l) })), meters: [[0, 4, 4]], chords: spans(chords) });
const say = r => r.dissonances.map(d => named(d.p) + " " + d.kind + (d.resolved ? " to " + named(d.ways[0].p) + " at " + d.ways[0].t / Q + (d.ways[0].other !== null ? " in " + d.ways[0].other : "") : " stays")).join(", ");
const bass = "C3:4";

check("passing", say(run("C:4", "E5:1 F5:1 G5:2", bass)), "F5 passing to G5 at 2");
check("neighbor", say(run("C:4", "E5:1 F5:1 E5:2", bass)), "F5 neighbor to E5 at 2");
check("both neighbors", say(run("C:4", "C5:1 D5:.5 B4:.5 C5:2", bass)), "D5 neighbor to C5 at 2, B4 neighbor to C5 at 2");
check("suspension held", say(run("F:2 C:2", "F5:3 E5:1", "F3:2 C3:2")), "F5 suspension to E5 at 3");
check("suspension struck again", say(run("F:2 C:2", "F5:2 F5:1 E5:1", "F3:2 C3:2")), "F5 suspension to E5 at 3");
check("retardation", say(run("G:2 C:2", "B4:3 C5:1", "G3:2 C3:2")), "B4 retardation to C5 at 3");
check("appoggiatura", say(run("C:4", "G4:1 D5:1 C5:2", bass)), "D5 appoggiatura to C5 at 2");
check("anticipation", say(run("G:2 C:2", "D5:1 C5:1 C5:2", "G3:2 C3:2")), "C5 anticipation to C5 at 2");
check("escape tone", say(run("C:4", "E5:1 F5:1 C5:2", bass)), "F5 escape stays");
check("pedal", say(run("C:2 G:2 C:2", "C3:6", "E4:2 D4:2 E4:2")), "C3 pedal to C3 at 4");
check("seventh", say(run("G7:2 C:2", "F5:2 E5:2", "G3:2 C3:2")), "F5 seventh to E5 at 2");
check("seventh in an arpeggio", say(run("G7:2 C:2", "G4:.5 F5:.5 G4:.5 F5:.5 E5:2", "G3:2 C3:2")), "F5 seventh to E5 at 2");
check("seventh that leaps", say(run("G7:2 C:2", "F5:2 G5:2", "G3:2 C3:2")), "F5 seventh stays");
check("resolved elsewhere", say(run("G7:2 C:2", "F5:2 G5:2", "B4:2 E5:2", "G3:2 C3:2")), "B4 tritone stays, F5 seventh to E5 at 2 in 1");
check("a run", say(run("C:4", "G4:.5 A4:.5 B4:.5 C5:.5 -:2", bass)), "A4 passing to B4 at 1, B4 passing to C5 at 1.5");
check("a short rest", say(run("C:4", "E5:1 F5:.5 -:.5 G5:2", bass)), "F5 passing to G5 at 2");
check("tremolo", say(run("C:4", "E5:1 F5:.25 F5:.25 F5:.25 F5:.25 G5:2", bass)), "F5 passing to G5 at 2");
check("chords in one track", say(run("F:2 C:2", "A4+C5+F5:2 G4+C5+F5:1 G4+C5+E5:1", "F3:2 C3:2")), "F5 suspension to E5 at 3");
check("no clear chord", say(run("?:4", "C5:2 B4:2", "C4:4")), "B4 passing stays".replace("passing", "escape"));
check("drums", say(Reduction.reduce({ tracks: [{ id: 0, name: "Drum Kit", notes: line("F#2:4") }, { id: 1, name: "Flute", notes: line("C5:4") }], meters: [[0, 4, 4]], chords: spans("C:4") })), "");

// A pitch that repeats before it resolves has one arrow, from the last time.
const arrows = r => r.dissonances.map(d => named(d.p) + " at " + d.t / Q + ": " + d.arrows.map(w => named(w.p) + " at " + w.t / Q).join(" ")).join(", ");
check("one arrow", arrows(run("G7:4 C:4", "F4:1 G4:3 E4:4", "-:1 F4:1 G4:2 E4:4", "-:2 F4:1 D4:1 E4:4", "G2:4 C3:4")), "F4 at 0: , F4 at 1: , F4 at 2: E4 at 4");
check("an arrow each", arrows(run("C:4", "E4:.5 F4:.5 G4:1 E4:.5 F4:.5 G4:1", bass)), "F4 at 0.5: G4 at 1, F4 at 2.5: G4 at 3");
check("other pitches keep theirs", arrows(run("G7:2 C:2", "F5:2 E5:2", "B4:2 C5:2", "G3:2 C3:2")), "B4 at 0: C5 at 2, F5 at 0: E5 at 2");

// Inside chords: both notes of a tritone pull, and a bracket joins them.
const joined = r => r.clashes.map(c => named(c.low) + "-" + named(c.high) + " at " + c.t / Q).join(", ");
const v7 = run("G7:2 C:2", "F5:2 E5:2", "B4:2 C5:2", "G3:2 C3:2");
check("tritone", say(v7), "B4 tritone to C5 at 2, F5 seventh to E5 at 2");
check("its bracket", joined(v7), "B4-F5 at 0");
check("with the chord", v7.dissonances.every(d => d.inside && named(d.against) === (d.kind === "seventh" ? "B4" : "F5")), true);
const late = run("G:1 G7:1 C:2", "D5:1 F5:1 E5:2", "B4:2 C5:2", "G3:2 C3:2");
check("a seventh that joins later", say(late) + " | " + joined(late), "B4 tritone to C5 at 2, F5 seventh to E5 at 2 | B4-F5 at 1");
check("beside the chord then", late.dissonances.some(d => d.inside), false);
check("no seventh, no tritone", say(run("G:2 C:2", "D5:2 E5:2", "B4:2 C5:2", "G3:2 C3:2")), "");
check("minor seventh", say(run("Dm7:2 G:2", "C5:2 B4:2", "F4:2 D4:2", "D3:2 G3:2")), "C5 seventh to B4 at 2");
check("diminished", say(run("B°:2 C:2", "F5:2 E5:2", "B3:2 C4:2", "D4:2 E4:2")), "B3 tritone to C4 at 2, F5 tritone to E5 at 2");
const d7 = run("B°7:2 C:2", "Ab5:2 G5:2", "F5:2 E5:2", "D5:2 C5:2", "B4:2 C5:2");
check("two tritones", joined(d7), "B4-F5 at 0, D5-Ab5 at 0");
check("augmented", say(run("C+:2 F:2", "Ab4:2 A4:2", "C4:2 C4:2", "E4:2 F4:2")), "C4 augmented to C4 at 2, Ab4 augmented to A4 at 2");
check("doubled", joined(run("G7:2 C:2", "F5:2 E5:2", "B4:2 C5:2", "B2:2 C3:2")), "B4-F5 at 0");
check("leading tone that leaps", say(run("G7:2 C:2", "F5:2 E5:2", "B4:2 G4:2", "G3:2 C3:2")), "B4 tritone stays, F5 seventh to E5 at 2");

// Each chord is written once, with every pitch in it.
const r = run("C:4 G:4", "C5:1 E5:1 C5:1 E5:1 D5:4", "C3:4 G2:4", "C5:4 B4:4");
check("heads", r.chords.map(c => c.heads.map(h => named(h.p) + "x" + h.of.length).join(" ")).join(" | "), "C3x1 C5x3 E5x2 | G2x1 B4x1 D5x1");

// Random notes: every note is somewhere, and every way leads forward.
for (let k = 0; k < 60; k++) {
  const R = Math.random, tracks = [0, 1, 2].map(id => { const notes = []; for (let i = 0, t = 0; i < 40; i++) { t += R() * 700 * (R() < .8); notes.push([Math.round(t), Math.round(t + 40 + R() * 1500), 36 + Math.floor(R() * 50), "", []]); } return { id, name: "Viola", notes }; });
  const meters = [[0, ...[[4, 4], [3, 4], [6, 8], [7, 8]][k % 4]]], { chords } = Harmony.analyze({ tracks, meters }), r = Reduction.reduce({ tracks, meters, chords });
  const seen = new Set([...r.chords.flatMap(c => c.heads), ...r.dissonances, ...r.rest].flatMap(h => h.of.map(o => o.raw)));
  check("nothing lost " + k, tracks.flatMap(t => t.notes).filter(n => !seen.has(n)).length <= 6, true); // a few lie under others
  check("forward " + k, r.dissonances.every(d => d.ways.length && d.ways.every(w => w.t === null || w.t > d.t)), true);
}
console.log(bad ? bad + " wrong" : "all right");
process.exit(bad ? 1 : 0);
