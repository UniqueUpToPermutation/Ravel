onunhandledrejection = e => log("JSERR " + (e.reason.stack || e.reason));
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1]); await sleep(300);
  const S = Editor._state, n = (a, b, p, d = null, shape = null) => [a * 960, b * 960, p, "", [], 1, d, shape, null];
  const show = l => { log(l + ":"); view.abc.split("\n").filter(x => /^(%%score|\[V)/.test(x)).forEach(x => log("  " + x)); };
  const load = async (name, notes) => { meta.tracks[0].name = name; tracks[0] = notes; render(); await sleep(150); };
  const four = [n(0, 4, 67), n(0, 4, 60), n(0, 2, 55), n(2, 4, 53), n(0, 4, 48)];
  const line = [n(4, 5, 67), n(5, 6, 69), n(6, 8, 71), n(4, 8, 62), n(8, 9, 65), n(9, 12, 67)];
  const shared = [n(12, 14, 69), n(12, 13, 64), n(13, 14, 62), n(14, 16, 67), n(14, 16, 60)];
  // Instrument X keeps the chosen voice with the note.
  const kept = l => log(l + ": " + tracks[0].filter(n => n[9]).map(n => n[0] + "/" + n[2] + " voice " + n[9]).join(", ") + " of " + tracks[0].length + " msg=" + msg());
  $("b-edit").click(); await sleep(150); pick(5760); key("n"); $("b-voice2").click(); key("5", { code: "Digit5" }); key("e"); key("Escape"); await settle(); kept("saved in voice 2");
  $("b-voice1").click(); await settle(); kept("moved to voice 1"); key("z", { metaKey: true }); await settle(); kept("undone");
  key("Delete"); await settle(); kept("deleted"); key("z", { metaKey: true }); await settle(); kept("restored");
  key("z", { metaKey: true }); await settle(); kept("entry undone"); $("b-edit").click(); await sleep(150);

  await load("French Horn", [...four, ...line, ...shared]); show("four horns");
  await load("French Horn", [...line, ...shared]); show("two horns stay on one staff");
  await load("Violin", [n(0, 4, 67), n(0, 4, 60), n(4, 5.2, 67), n(5, 6.2, 69), n(6, 8, 71)]); show("chords and legato stay one voice");

  // Hairpins don't run through silence.
  const wedges = () => Editor._marks().filter(m => /hairpin|shape/.test(m.sign.kind)).length;
  await load("Violin", [n(0, 1, 67, .2), n(1, 2, 67, .4), n(2, 3, 67, .6), n(3, 4, 67, .8)]); log("hairpin over notes: " + wedges());
  await load("Violin", [n(0, 1, 67, .2), n(4, 5, 67, .4), n(8, 9, 67, .6), n(12, 13, 67, .8)]); log("over rests: " + wedges());
  await load("Violin", [n(0, 4, 67, .5, [-12, -6, 0]), n(8, 12, 67, .5)]);
  const w = Editor._marks().find(m => m.sign.kind === "shape"); log("stops at the barline: " + (w.box.right < Editor._layout()[0].staff.bars[0]));

  // Each voice can be picked and edited by itself.
  await load("Violin", line); $("b-edit").click(); await sleep(150);
  const click = (t, p) => { const e = Editor._layout().find(e => e.a === t && e.notes.some(n => n.p === p)), r = $("stage").getBoundingClientRect(), s = Score.spell(p, view.key);
    const bottom = { treble: 30, bass: 18 }[view.voices[e.voice].clef];
    $("stage").dispatchEvent(new MouseEvent("click", { clientX: r.left + (e.left + e.right) / 2, bubbles: true,
      clientY: r.top + e.staff.bottom - (s.octave * 7 + "CDEFGAB".indexOf(s.letter) - bottom) * (e.staff.bottom - e.staff.top) / 8 })); return S.sel.map(n => n[2]) + "/" + S.layer; };
  log("lower voice " + click(3840, 62) + ", upper voice " + click(3840, 67));

  Transport.edit = async () => ({ ok: true, errors: [], tracks: [] }); // these notes exist only here
  const notes = () => tracks[0].filter(n => n[0] < 8 * 960).map(n => n[0] + "-" + n[1] + "/" + n[2]).join(" ");
  const digit = k => key(k, { code: "Digit" + k });
  const again = async () => { await settle(); await load("Violin", line); };
  click(3840, 62); digit("6"); log("lower voice halved: " + notes()); await again();
  click(3840, 67); digit("6"); log("upper voice lengthened: " + notes()); await again();
  click(3840, 67); key("n"); digit("5"); key("a"); log("upper voice replaced: " + notes()); key("Escape"); await again();

  // Writing in voice 2 under a line that stays as it was.
  const voiced = () => view.abc.split("\n").filter(x => /^\[V:P0/.test(x)).map(x => x.split(" | ").slice(0, 2).join(" | ")).join("   ");
  const lit = () => "lit " + [1, 2].filter(k => $("b-voice" + k).getAttribute("aria-pressed") === "true");
  await load("Violin", [n(0, 4, 72), n(4, 8, 71)]);
  click(0, 72); key("n"); key("2", { altKey: true, code: "Digit2" }); digit("5"); for (const k of "efge") key(k);
  log("voice 2 written: " + voiced() + " " + lit() + " caret " + S.caret.t); digit("6"); key("g"); log("and on: " + voiced());
  key("1", { altKey: true, code: "Digit1" }); S.caret.t = 0; digit("6"); key("c"); key("b"); log("voice 1 rewritten: " + voiced()); key("Escape");
  key("Escape"); // no waiting: the simulator would put its own notes back
  const low = tracks[0].find(n => n[0] === 0 && n[9] === 2); click(0, low[2]); log("clicked voice 2: " + lit() + " green=" + document.querySelectorAll("#paper .abcjs-notehead.chosen.second").length);
  key("ArrowRight"); log("next in voice 2: " + S.sel.map(n => n[0] + "/" + n[2]));
  $("b-voice1").click(); log("moved to voice 1: " + voiced()); key("z", { metaKey: true }); log("undone: " + voiced());
  await settle(); await load("Violin", [n(0, 4, 72), n(0, 4, 64)]); click(0, 64); $("b-voice2").click(); log("chord split: " + voiced());
  await again();

  // The playhead with late and uneven reports, 120 beats a minute.
  $("b-edit").click(); await load("Violin", Array.from({ length: 64 }, (_, i) => n(i, i + 1, 60 + i % 12)));
  $("follow").checked = false;
  let time = performance.now(); const begin = time, own = performance.now;
  performance.now = () => time; // simulated, as macOS slows hidden windows down
  const x = () => new DOMMatrix(getComputedStyle($("playhead")).transform).e, ideal = () => (time - begin) * 1.92;
  let worst = 0, back = 0, jerk = 0, was = 0, wasX = 0, due = 0;
  for (let i = 0, k = 0; i < 500; i++, time += 16) {
    if (time >= due) {
      const late = [10, 90, 30, 120, 0][k++ % 5];
      pos = { t: "pos", m: 0, at: Math.max(0, ideal() - late * 1.92), bpm: 120, playing: true }; keepTime(pos); due = time + 150 + late;
    }
    const at = clockAt(time); showPosition();
    if (i > 60) { worst = Math.max(worst, Math.abs(at - ideal()) / 1.92); jerk = Math.max(jerk, Math.abs(at - was) / 1.92); if (at < was || x() < wasX) back++; }
    was = at; wasX = x();
  }
  performance.now = own; pos = { ...pos, playing: false }; showPosition();
  log("playhead: went back " + back + " times, at most " + Math.round(worst) + " ms off, largest step " + jerk.toFixed(1) + " ms of music in 16 ms");
  post({ do: "quit" });
});
