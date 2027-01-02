// Which accidentals are written, and where a reminder (a courtesy accidental) is added to them.
const { Score } = require("../web/score.js"), { MusicXML } = require("../web/musicxml.js"), Q = 960;
let bad = 0;
const check = (name, got, want) => { if (got !== want) { bad++; console.log("BAD " + name + "\n  got  " + got + "\n  want " + want); } };
// Notes as [beat, length, pitch, voice, spelling].
const raw = ([at, long, p, voice, sign]) => [at * Q, (at + long) * Q, p, "", [], 0, null, null, sign === undefined ? null : sign, voice || null];
const view = (notes, key = 0, name = "Violin") => Score.toABC([{ name, clef: "treble", notes: notes.map(raw) }], { meters: [[0, 4, 4]], grid: 240, key, panorama: true });
// The heads of each voice: a sign that is needed stands bare, a reminder in parentheses.
const say = v => v.voices[0].data.layers.map(l => l.map(m => m.marks.filter(p => p.heads.length).map(p => p.heads.map(h => {
  const s = { "-2": "bb", "-1": "b", 0: "n", 1: "#", 2: "##" }[h.alter];
  return (h.sign === "needed" ? s : h.sign ? "(" + s + ")" : "") + h.letter + h.octave + (h.tied ? "~" : "");
}).join("+")).join(" ")).join(" | ")).join(" / ");
const signs = (name, notes, want, key) => check(name, say(view(notes, key)), want);

signs("the bar after", [[0, 4, 66], [4, 2, 65], [6, 2, 65]], "#F4 | (n)F4 F4");
signs("not two bars after", [[0, 4, 66], [4, 4, 67], [8, 4, 65]], "#F4 | G4 | F4");
signs("not once it was taken back", [[0, 2, 66], [2, 2, 65], [4, 4, 65]], "#F4 nF4 | F4");
signs("another octave", [[0, 1, 66], [1, 1, 77], [2, 2, 77], [4, 4, 65]], "#F4 (n)F5 F5 | (n)F4");
signs("another octave in the bar after", [[0, 4, 66], [4, 4, 77]], "#F4 | (n)F5");
signs("back to the key", [[0, 4, 65], [4, 4, 66]], "nF4 | (#)F4", 1);
signs("the same again is no reminder", [[0, 4, 66], [4, 4, 66]], "#F4 | #F4");
signs("after a tie over the barline", [[0, 5, 66], [5, 1, 65], [6, 2, 65]], "#F4 | F4~ (n)F4 F4");
signs("a tied note needs its sign again", [[0, 5, 66], [5, 3, 66]], "#F4 | F4~ #F4");
signs("the bar after a tie", [[0, 8, 66], [8, 4, 65]], "#F4 | F4~ | (n)F4");
signs("in one chord", [[0, 4, 65], [0, 4, 78]], "(n)F4+#F5");
signs("another voice", [[0, 1, 78, 1], [1, 3, 79, 1], [0, 1, 64, 2], [1, 3, 65, 2]], "#F5 G5 / E4 (n)F4");
signs("another voice on the same line", [[0, 1, 66, 1], [1, 1, 67, 1], [2, 2, 66, 1], [0, 1, 60, 2], [1, 3, 65, 2]], "#F4 G4 #F4 / C4 nF4");
signs("other names of a pitch", [[0, 4, 66, 0, -1], [4, 4, 67]], "bG4 | (n)G4");
signs("nothing to remind of", [[0, 1, 60], [1, 1, 62], [2, 2, 64], [4, 4, 65]], "C4 D4 E4 | F4");

const v = view([[0, 4, 66], [4, 4, 67], [8, 4, 67]]), note = (beat, letter, alter, octave = 4) => Score.signOf(v.voices[0], v.measures, v.key, { t: beat * Q, layer: 0, letter, octave, alter });
check("a coming note", [note(5, "F", 0), note(5, "F", 1), note(5, "G", 0), note(2, "F", 0), note(9, "F", 0)].join(), "courtesy,needed,,needed,");
check("on the page", v.abc.trim().split("\n").pop(), "[V:P0S0] ^F8 | G8 | G8 |]");
const xml = MusicXML.write([{ name: "Violin", clef: "auto", notes: [[0, 4, 66], [4, 4, 65]].map(raw) }], { meters: [[0, 4, 4]], bpm: 120, grid: 240, key: 0, title: "" });
check("in MusicXML", (xml.match(/<accidental.*?<\/accidental>/g) || []).join(), '<accidental>sharp</accidental>,<accidental cautionary="yes">natural</accidental>');

console.log(bad ? bad + " wrong" : "all good");
process.exit(bad ? 1 : 0);
