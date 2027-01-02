// Dragging notes up and down: what is shown on the way is what is there afterwards, in one step to undo.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1]);
  await sleep(300);
  const S = Editor._state, check = (name, ok) => log((ok ? "yes " : "NO  ") + name), o = () => $("stage").getBoundingClientRect();
  const mouse = (type, x, y, more) => $("stage").dispatchEvent(new MouseEvent(type, { clientX: o().left + x, clientY: o().top + y, bubbles: true, cancelable: true, ...more }));
  const undo = async () => { key("z", { metaKey: true }); await settle(); };
  const music = (i = 0) => tracks[i].map(n => n[0] + "/" + n[2]).join(" ");
  // Where a note is drawn, and how far apart two steps are.
  const spot = (t, p) => { const e = Editor._layout().find(e => e.a === t && e.notes.some(n => n.p === p)), s = e.staff, w = Score.spell(p, view.key, e.notes.find(n => n.p === p).raw[8]);
    const unit = (s.bottom - s.top) / 8; return { e, unit, x: (e.left + e.right) / 2, y: s.bottom - (w.octave * 7 + "CDEFGAB".indexOf(w.letter) - 30) * unit }; };
  // The middle of each notehead that is shown while dragging. Other parts are thinner or come first.
  const heads = () => [...document.querySelectorAll("#overlay .moved")].map(g => [...g.querySelectorAll("path")].map(p => p.getBoundingClientRect())
    .find(r => Math.abs(r.width / r.height - 1.4) < 0.45 && r.width > 5)).map(r => r && (r.top + r.bottom) / 2 - o().top);
  const grab = (t, p, more) => { const s = spot(t, p); mouse("mousedown", s.x, s.y, more); return s; };
  const pull = (s, steps, aside = 0) => mouse("mousemove", s.x + aside, s.y - steps * s.unit);
  const drop = async (s, steps) => { ["mouseup", "click"].forEach(type => mouse(type, s.x, s.y - steps * s.unit)); await settle(); await sleep(20); };
  const near = (a, b, unit) => Math.abs(a - b) < unit / 2;

  const start = music(); log("start: " + start);
  let s = grab(1920, 71);
  check("the first press turns editing on", Editor.on);
  s = { ...spot(1920, 71), y: s.y, x: s.x };
  pull(s, 3); check("one note is shown", heads().length === 1 && near(heads()[0], spot(1920, 71).y - 3 * s.unit, s.unit));
  check("nothing is changed yet", music() === start);
  pull(s, 2, 30); await drop(s, 2); log("up two steps: " + music() + " selected=" + S.sel.map(n => n[2]));
  check("nothing is left over", !document.querySelector("#overlay .moved") && !$("stage").classList.contains("moving"));
  await undo(); check("undone in one step", music() === start);

  s = grab(960, 69); pull(s, -9); await drop(s, -9); log("down nine: " + music()); await undo();
  s = grab(960, 69); pull(s, 4); pull(s, 0); await drop(s, 0); check("back where it was changes nothing", music() === start && $("b-undo").disabled);
  s = grab(960, 69); pull(s, 4); key("Delete"); key("Escape"); check("Esc puts it back", !heads().length); pull(s, 5); await drop(s, 5); check("and the rest of the drag does nothing", music() === start);

  // Moving less than a few pixels is still a click, so these go further and come back.
  // A selected note takes the others along; another one goes alone.
  key("a", { metaKey: true }); s = grab(0, 67); pull(s, 2); pull(s, 1); check("all selected notes are shown", heads().length === tracks[0].length); await drop(s, 1);
  log("all up one: " + music() + " selected=" + S.sel.length); await undo();
  pick(0); s = grab(960, 69); pull(s, 2); pull(s, 1); await drop(s, 1); log("another one: " + music()); await undo();

  // A box still starts anywhere else, and next to Shift on a note too.
  key("Escape"); s = grab(960, 69, { shiftKey: true }); pull(s, 3, 60); check("Shift draws a box", !heads().length && !!document.querySelector("#overlay .box")); await drop(s, 3); check("which changes nothing", music() === start);

  // One note of a chord, and note input.
  tracks[1] = [[0, 960, 60, "", [], 1, null, null, null], [0, 960, 64, "", [], 1, null, null, null], [960, 1920, 67, "", [], 1, null, null, null]];
  render(); s = grab(0, 64); pull(s, 2); check("only one note of a chord is shown", heads().length === 1); Editor.draw(); check("and stays when the page is drawn again", heads().length === 1);
  key("Escape"); await drop(s, 2);
  key("Escape"); key("n"); s = grab(1920, 71); pull(s, -2); check("in note input too", heads().length === 1); await drop(s, -2); log("note input: " + music() + " msg=" + msg());
  post({ do: "quit" });
});
