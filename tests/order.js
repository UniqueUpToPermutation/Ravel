// The order of the staves, and which tracks share one, from the names of the tracks alone.
const { Score } = require("../web/score.js");
let bad = 0;
const check = (name, got, want) => { if (got !== want) { bad++; console.log("BAD " + name + "\n  got  " + got + "\n  want " + want); } };
const order = names => Score.scoreOrder(names).map(i => names[i]).join(", ");
const staves = (...names) => Score.group(names.map(name => ({ name, notes: [], clef: "auto" }))).map(l => Score.groupName(l.map(i => names[i])) + (l.length > 1 ? " x" + l.length : "")).join("; ");
const parse = name => { const n = Score.parseName(name); return [n.base, n.part, n.voice].join("/"); };

check("strings", order(["Cello", "Viola", "Violin", "Unnamed Track"]), "Violin, Viola, Cello, Unnamed Track");
check("violins", order(["Double Bass", "Violin II", "Violin I.2", "Viola", "Violin I", "Violoncello"]), "Violin I, Violin I.2, Violin II, Viola, Violoncello, Double Bass");
check("orchestra", order(["Violin", "Timpani", "Tuba", "Bass Trombone", "Trombone", "Trumpet", "French Horn", "Contrabassoon", "Bassoon", "Alto Saxophone", "Bass Clarinet", "Clarinet", "English Horn", "Oboe", "Flute", "Piccolo", "Harp", "Piano"]),
  "Piccolo, Flute, Oboe, English Horn, Clarinet, Bass Clarinet, Alto Saxophone, Bassoon, Contrabassoon, French Horn, Trumpet, Trombone, Bass Trombone, Tuba, Timpani, Harp, Piano, Violin");
check("numbers past nine", order(["Horn 10", "Horn 2", "Horn 1"]), "Horn 1, Horn 2, Horn 10");
check("unknown ones stay as they are", order(["Zither 2", "Track 3", "Ukulele", "Track 1", "Viola"]), "Viola, Zither 2, Track 3, Ukulele, Track 1");
check("nothing", order([]), "");

for (const [name, want] of Object.entries({ "Violin": "Violin/0/0", "Violin 2": "Violin/2/0", "Violin II": "Violin/2/0", "Violin IV": "Violin/4/0", "Violin I.2": "Violin/1/2", "Violin 1.2": "Violin/1/2",
  "Violin II (2)": "Violin/2/2", "Violin 1b": "Violin/1/2", "Violin Ib": "Violin/1/2", "Violin 12": "Violin/12/0", "2nd Violin": "Violin/2/0", "First Violins 2": "Violins/1/2", "Violin 2 copy": "Violin/2/0",
  "Viola": "Viola/0/0", "Horn (3)": "Horn/3/0", "Track 1": "Track/1/0", "": "/0/0" })) check(name, parse(name), want);

check("violins have a staff each", staves("Violin I", "Violin II", "Viola"), "Violin I; Violin II; Viola");
check("also when the first has no number", staves("Violin", "Violin 2"), "Violin; Violin 2");
check("voices share", staves("Violin I", "Violin I.2", "Violin II", "Violin II.2"), "Violin I x2; Violin II x2");
check("a voice of a violin without a number", staves("Violin", "Violin I.2", "Violin II"), "Violin x2; Violin II");
check("a solo violin beside the first", staves("Violin", "Violin I", "Violin I.2"), "Violin; Violin I x2");
check("only voices", staves("Violin I.1", "Violin I.2"), "Violin I x2");
check("the same name twice", staves("Violin 2", "Violin 2"), "Violin 2 x2");
check("ordinals", staves("1st Violin", "1st Violin 2", "2nd Violin"), "1st Violin x2; 2nd Violin");
check("winds share", staves("Flute 1", "Flute 2", "Horn 1", "Horn 2", "Horn 3", "Horn 4", "Horn 5"), "Flute 1, 2 x2; Horn 1–4 x4; Horn 5");
check("with Roman numbers", staves("Horn I", "Horn II", "Flute I", "Flute II", "Flute III"), "Horn I, II x2; Flute I–III x3");
check("no names, no sharing", staves("Track 1", "Track 1"), "Track 1; Track 1");
const up = names => names.map(Score.writtenUp).join("");
check("written an octave up", up(["Double Bass", "Double Basses 2", "Contrabass", "Contrabassi", "Kontrabass", "String Bass", "Bass", "Basses II", "Solo Bass"]), "111111111");
check("written as they sound", up(["Bass Clarinet", "Contrabass Clarinet", "Contrabassoon", "Double Bassoon", "Bass Trombone", "Contrabass Tuba", "Bass Flute", "Bass Drum", "Bass Guitar", "Synth Bass", "Cello", "Basso Continuo", "Track 1", ""]), "00000000000000");
console.log(bad ? bad + " bad" : "all good"); process.exit(bad ? 1 : 0);
