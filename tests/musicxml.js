// MusicXML files: known passages, and random scores, whose bars must be exactly full and whose notes must all be there.
// With a file name, writes a sample there, to open in another program: node tests/musicxml.js sample.musicxml
const { Score } = require("../web/score.js"), { MusicXML } = require("../web/musicxml.js"), Q = 960;
let bad = 0;
const check = (name, got, want) => { if (got !== want) { bad++; if (bad < 8) console.log("BAD " + name + "\n  got  " + got + "\n  want " + want); } };
const note = (at, long, p, more = {}) => [at * Q, (at + long) * Q, p, more.lyric || "", more.arts || [], 0, more.level === undefined ? null : more.level, more.shape || null, more.sign === undefined ? null : more.sign, more.voice || null];
const write = (parts, opts = {}) => MusicXML.write(parts.map(p => ({ clef: "auto", ...p })), { meters: [[0, 4, 4]], bpm: 120, grid: 240, triplets: true, key: 0, dynamics: true, title: "Test", ...opts });

// A small reader, which also checks that every tag is closed.
function read(xml) {
  const top = { name: "", kids: [], text: "" }, open = [top];
  for (const [, tag, text] of xml.replace(/^<\?.*\?>\n<!DOCTYPE[^>]*>/, "").matchAll(/<([^>]+)>|([^<]+)/g)) {
    const here = open[open.length - 1];
    if (text) { here.text += text; continue; }
    if (tag[0] === "/") { if (here.name !== tag.slice(1)) throw Error(`</${tag.slice(1)}> closes <${here.name}>`); open.pop(); continue; }
    const e = { name: /^[\w-]+/.exec(tag)[0], at: Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]])), kids: [], text: "" };
    here.kids.push(e); if (!tag.endsWith("/")) open.push(e);
  }
  if (open.length > 1) throw Error("not closed: " + open[open.length - 1].name);
  return top.kids[0];
}
const all = (e, name) => e.kids.filter(k => k.name === name), one = (e, ...path) => path.reduce((x, name) => x && x.kids.find(k => k.name === name), e), say = (e, ...path) => (one(e, ...path) || { text: "" }).text;
const TONE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

// Every note of a part as it sounds, with tied ones joined: "start/length/pitch". Finds bars that aren't full.
function played(part, lengths) {
  const out = [], held = new Map(), up = +say(part.kids[0], "attributes", "transpose", "octave-change") * 12;
  let start = 0;
  part.kids.forEach((m, k) => {
    let t = 0, last = 0, far = 0;
    for (const e of m.kids) {
      const long = +say(e, "duration");
      if (e.name === "backup") { if (long === lengths[k]) check(`bar ${k + 1} of ${part.at.id} is full`, t, long); t -= long; }
      if (e.name === "forward") t += long;
      if (e.name !== "note") continue;
      if (!one(e, "chord")) { last = t; t += long; }
      const pitch = one(e, "pitch"), type = say(e, "type"), full = one(e, "rest") && one(e, "rest").at.measure;
      if (!full) { // the written value must be as long as the duration
        const value = { breve: 8, whole: 4, half: 2, quarter: 1, eighth: .5, "16th": .25, "32nd": .125, "64th": .0625 }[type] * (2 - 0.5 ** all(e, "dot").length) * Q * (one(e, "time-modification") ? 2 / 3 : 1);
        if (Math.abs(value - long) > 0.5) check("value of a note", type + " " + value, long);
      }
      if (!pitch) continue;
      const p = TONE[say(pitch, "step")] + +say(pitch, "alter") + 12 * (+say(pitch, "octave") + 1) + up, ties = all(e, "tie").map(x => x.at.type), id = say(e, "voice") + "/" + p;
      let n = held.get(id);
      if (ties.includes("stop")) { if (!n || n[1] !== start + last) { check("a tie has a beginning", id, ""); continue; } n[1] += long; }
      else out.push(n = [start + last, start + last + long, p]);
      if (ties.includes("start")) held.set(id, n); else held.delete(id);
      far = Math.max(far, t);
    }
    if (t !== lengths[k]) check(`bar ${k + 1} of ${part.at.id} is full`, t, lengths[k]);
    start += lengths[k];
  });
  check("no tie is left open", held.size, 0);
  return out.map(n => n.join("/")).sort().join(" ");
}

const first = xml => all(one(read(xml), "part"), "measure"), notes = m => all(m, "note");
const words = m => notes(m).map(n => (one(n, "rest") ? "rest" : say(n, "pitch", "step") + (say(n, "accidental") ? "(" + say(n, "accidental") + ")" : "") + say(n, "pitch", "octave")) + " " + say(n, "type") + "." .repeat(all(n, "dot").length)
  + (one(n, "chord") ? " chord" : "") + all(n, "beam").map(b => " " + b.text).join("") + all(n, "tie").map(t => " tie-" + t.at.type).join("")).join(", ");

let m = first(write([{ name: "Violin", notes: [note(0, .5, 66), note(.5, .5, 67), note(1, 1, 66), note(2, 1, 65), note(3, 2, 70)] }], { key: 1 }));
check("key", say(m[0], "attributes", "key", "fifths"), "1");
check("accidentals", words(m[0]), "F4 eighth begin, G4 eighth end, F4 quarter, F(natural)4 quarter, B(flat)4 quarter tie-start");
check("a tie over the bar", words(m[1]), "B4 quarter tie-stop, rest quarter, rest half");
check("a chosen sharp", words(first(write([{ name: "Violin", notes: [note(0, 4, 70, { sign: 1 })] }], { key: 1 }))[0]), "A(sharp)4 whole");
check("dotted", words(first(write([{ name: "Violin", notes: [note(0, .75, 60), note(.75, .25, 62), note(1, 3, 64)] }]))[0]), "C4 eighth. begin, D4 16th end backward hook, E4 half.");
check("a chord", words(first(write([{ name: "Piano", clef: "treble", notes: [note(0, 4, 60), note(0, 4, 64)] }]))[0]), "C4 whole, E4 whole chord");

m = first(write([{ name: "Violin", notes: [0, 1, 2].map(k => note(k / 3, 1 / 3, 60 + k)).concat([note(1, 3, 72)]) }]));
check("a triplet", notes(m[0]).map(n => say(n, "duration") + say(n, "type") + say(n, "time-modification", "actual-notes") + (one(n, "notations", "tuplet") || { at: { type: "" } }).at.type).join(" "), "320eighth3start 320eighth3 320eighth3stop 2880half");

// Written as one note; "played" checks that its ties still match.
played(one(read(write([{ name: "French Horn", notes: [1, 2, 2, 5, 6].map(long => note(0, long, 60, { voice: 2 })) }])), "part"), [3840, 3840]);

// A double bass sounds an octave below what is written.
const bass = write([{ name: "Double Bass", notes: [note(0, 4, 40)] }]);
check("the bass is written an octave up", words(first(bass)[0]), "E3 whole");
check("and sounds where it did", played(one(read(bass), "part"), [3840]), "0/3840/40");
check("its transposition", say(first(bass)[0], "attributes", "transpose", "octave-change") + say(first(bass)[0], "attributes", "clef", "sign"), "-1F");
check("a cello is written as it sounds", one(first(write([{ name: "Cello", notes: [note(0, 4, 40)] }]))[0], "attributes", "transpose"), undefined);

const marked = write([{ name: "Violin", notes: [note(0, 1, 60, { arts: ["slur", "pizzicato"], level: .3 }), note(1, 1, 62, { arts: ["pizzicato", "staccato", "trill"], level: .5 }), note(2, 1, 64, { level: .625 }), note(3, 1, 65, { arts: ["fall"], level: .775, shape: [-12, 0, -12] })] }]);
m = first(marked)[0];
const order = m.kids.flatMap(e => e.name === "note" ? [say(e, "pitch", "step")] : /backup|forward/.test(e.name) ? [(e.name === "backup" ? "-" : "+") + say(e, "duration")] : e.name !== "direction" || one(e, "direction-type", "metronome") ? [] : e.kids[0].kids.map(k => k.name === "wedge" ? k.at.type : k.name === "words" ? k.text : k.kids[0].name)).join(" ");
check("signs", order, "pizz. p crescendo C D arco E stop ff crescendo F -480 stop diminuendo +480 stop");
check("on notes", notes(m).map(n => (one(n, "notations") || { kids: [] }).kids.map(k => k.name + (k.at.type ? "-" + k.at.type : "") + k.kids.map(x => "-" + x.name).join("")).join("+")).join(" "), "slur-start slur-stop+ornaments-trill-mark+articulations-staccato  articulations-falloff");
check("none if they are hidden", /<(dynamics|wedge)/.test(write([{ name: "Violin", notes: [note(0, 4, 60, { level: .3, shape: [-12, 0, -12] })] }], { dynamics: false })), false);

// A last note that is held a little past the last bar, but not long enough for another one.
const held = write([{ name: "Violin", notes: [note(0, 2, 60, { arts: ["slur"] }), note(2, 2.125, 62, { shape: [-12, -6, 0] })] }]), count = what => held.split(what).length - 1;
check("signs end with the last bar", [first(held).length, count("<slur type=\"start"), count("<slur type=\"stop"), count("crescendo"), count("<wedge type=\"stop"), count("<tie ")].join(), "1,1,1,1,1,0");

const song = [{ name: 'A <b> & "c"', notes: [note(0, 4, 60, { lyric: "r&b" })] }];
check("names are escaped", say(read(write(song, { lyrics: true })), "part-list", "score-part", "part-name"), "A &lt;b&gt; &amp; &quot;c&quot;");
check("words", say(notes(first(write(song, { lyrics: true }))[0])[0], "lyric", "text") + say(notes(first(write(song))[0])[0], "lyric", "text"), "r&amp;b");

const score = read(write([{ name: "Piano", clef: "grand", notes: [note(0, 4, 72), note(0, 4, 48)] }, { name: "Flute", notes: [] }, { name: "Violin I", notes: [note(4, 4, 72)] }, { name: "Violin I.2", notes: [note(4, 4, 69)] }], { meters: [[0, 4, 4], [1, 3, 4]] }));
check("a part for every track, silent ones too", all(one(score, "part-list"), "score-part").map(p => say(p, "part-name")).join(", "), "Piano, Flute, Violin I, Violin I.2");
check("equally long", all(score, "part").map(p => p.kids.length).join(), "3,3,3,3");
check("two staves", notes(all(score, "part")[0].kids[0]).map(n => say(n, "pitch", "octave") + "/" + say(n, "staff") + "/" + say(n, "voice")).join(" "), "5/1/1 3/2/2");
check("a new meter", say(all(score, "part")[1].kids[1], "attributes", "time", "beats"), "3");
check("nothing at all", first(write([{ name: "Flute", notes: [] }])).length, 1);

// Random scores. Each has a seed of its own, which is printed if it goes wrong: SEED=123 node tests/musicxml.js tries that one alone.
const SEED = +process.env.SEED || 0, ROUNDS = SEED ? 1 : +process.env.ROUNDS || 500, FIRST = SEED || 1 + Math.floor(Math.random() * 1e9);
let state = 0;
const R = () => { state = state + 0x6d2b79f5 | 0; let t = Math.imul(state ^ state >>> 15, 1 | state); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 2 ** 32; };
const METERS = [[4, 4], [3, 4], [6, 8], [2, 4], [5, 8], [7, 8], [2, 2], [12, 8], [4, 2]], ARTS = ["slur", "staccato", "accent", "pizzicato", "trill", "scoop", "breath", "con-sordino"];
for (let k = FIRST; k < FIRST + ROUNDS; k++) {
  state = k; const before = bad;
  const meters = [[0, ...METERS[k % 9]], [2, ...METERS[k % 4]]], grid = [480, 240, 120][k % 3], clef = ["auto", "grand", "alto"][k % 3];
  const parts = ["Violin", "French Horn", "Double Bass", "Piano"].map(name => {
    const list = []; let t = 0;
    for (let i = 0; i < 25; i++) { t += R() * 900 * (R() < .8); list.push([Math.round(t), Math.round(t + 40 + R() * 1800), 40 + Math.floor(R() * 40), "a", ARTS.filter(() => R() < .2), 0, R() < .8 ? R() : null, R() < .1 ? [-12 * R(), -12 * R(), -12 * R()] : null, null, name !== "French Horn" && R() < .1 ? 2 : null]); }
    return { name, notes: list, clef: name === "Piano" ? clef : "auto" };
  });
  const opts = { meters, grid, triplets: k % 2 === 0, key: k % 15 - 7, dynamics: true, lyrics: true, bpm: 90 }, tree = read(write(parts, opts)), view = Score.toABC(parts, { ...opts, panorama: true });
  const lengths = view.measures.map(m => m.end - m.start);
  all(tree, "part").forEach((part, i) => {
    // What the page shows: notes of one voice that were written as one are one here, too.
    const want = new Set(view.voices.filter(v => v.part === i).flatMap(v => v.data.layers.flatMap(l => l.flat ? l : []).flatMap(o => o.marks).flatMap(p => p.notes.filter(n => n.on === p.a)).map(n => [n.on, Math.min(n.off, view.measures[view.measures.length - 1].end), n.p].join("/"))));
    const got = played(part, lengths).split(" ");
    check("notes of " + parts[i].name, [...new Set(got)].sort().join(" "), [...want].sort().join(" "));
    const slurs = part.kids.flatMap(m => all(m, "note")).flatMap(n => all(one(n, "notations") || { kids: [] }, "slur")), wedges = part.kids.flatMap(m => all(m, "direction")).flatMap(d => all(one(d, "direction-type"), "wedge"));
    for (const [name, list, begins] of [["slurs", slurs, ["start"]], ["hairpins", wedges, ["crescendo", "diminuendo"]]]) {
      const open = new Set();
      for (const { at } of list) { const starts = begins.includes(at.type); if (starts === open.has(at.number)) check(name + " begin and end", at.type + " " + at.number, ""); if (starts) open.add(at.number); else open.delete(at.number); }
      check(name + " all end", open.size, 0);
    }
  });
  if (bad > before) console.log("SEED=" + k);
}

if (process.argv[2]) {
  const tune = (list, more) => { let t = 0; return list.map(([p, long, own]) => { const n = p && note(t, long, p, { ...more, ...own }); t += long; return n; }).filter(Boolean); };
  require("fs").writeFileSync(process.argv[2], write([
    { name: "Violin I", notes: tune([[69, 1, { arts: ["slur"], level: .3 }], [71, .5, { arts: ["slur"], level: .35 }], [72, .5, { level: .4 }], [74, 1, { level: .5 }], [76, 1, { arts: ["accent"], level: .625 }], [78, 1 / 3], [76, 1 / 3], [74, 1 / 3], [72, 1, { arts: ["staccato"] }], [71, 2], [69, 4, { shape: [-12, 0, -12] }]]) },
    { name: "Horn", notes: [...tune([[64, 4], [62, 4], [64, 4]]), ...tune([[57, 2], [60, 2], [55, 4], [57, 4]])] },
    { name: "Piano", clef: "grand", notes: [...tune([[69, 2], [67, 2], [66, 4], [64, 4]]), ...tune([[72, 1], [76, 1], [71, 2], [69, 4], [72, 4]]), ...tune([[45, 4], [43, 4], [45, 4]])] },
    { name: "Double Bass", notes: tune([[33, 1, { arts: ["pizzicato"], level: .3 }], [0, 1], [40, 1, { arts: ["pizzicato"] }], [0, 1], [31, 2], [38, 2], [33, 4]]) }], { key: 1, title: "A dorian sample" }));
}
console.log(bad ? bad + " bad" : "all good"); process.exit(bad ? 1 : 0);
