// Breaking a tied note, and tying notes of the same pitch.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1]);
  await sleep(300);
  const S = Editor._state, check = (name, ok) => log((ok ? "yes " : "NO  ") + name);
  const music = () => tracks[0].map(n => n[0] + "-" + n[1] + "/" + n[2] + (n[4].length ? " " + n[4].join("+") : "") + (n[6] === null ? "" : " " + n[6]) + (n[7] ? " [" + n[7] + "]" : "")).join(", ");
  const show = name => log(name + ": " + music() + " selected=" + S.sel.map(n => n[0]) + " msg=" + msg());
  const undo = async () => { key("z", { metaKey: true }); await settle(); };
  const press = async k => { key(k); await settle(); await sleep(20); };
  // Presses the note drawn at this time, which may be the later part of a held one.
  const at = (t, p) => { Editor.lines(); const e = Editor._layout().find(e => e.a === t && e.notes.some(n => n.p === p)), n = e.notes.find(n => n.p === p), s = Score.spell(p, view.key, n.raw[8]), r = $("stage").getBoundingClientRect();
    return { clientX: r.left + (e.left + e.right) / 2, clientY: r.top + e.staff.bottom - (s.octave * 7 + "CDEFGAB".indexOf(s.letter) - 30) * (e.staff.bottom - e.staff.top) / 8 }; };
  const mouse = (type, where, more) => $("stage").dispatchEvent(new MouseEvent(type, { ...where, bubbles: true, cancelable: true, ...more }));
  const click = (t, p, more) => { const w = at(t, p); ["mousedown", "mouseup", "click"].forEach(type => mouse(type, w, more)); };
  const right = (t, p) => { const w = at(t, p); mouse("mousedown", w, { button: 2, buttons: 2 }); mouse("mouseup", w, { button: 2 }); };
  const put = async notes => { Editor.save([...tracks[0].map(n => ({ k: "del", i: 0, from: n })), ...notes.map(to => ({ k: "add", i: 0, to }))]); await sleep(300); await settle(); render(); await sleep(100); };
  const note = (on, off, p, arts = [], dyn = null, shape = null) => [on, off, p, "", arts, -1, dyn, shape, null, null];

  // Held over two barlines, with something for the start, the end and all of it.
  await put([note(0, 1920, 72, ["slur"], .5), note(1920, 9600, 71, ["accent", "slur", "tremolo"], .5, [-12, 0, -12]), note(9600, 10560, 74, [], .5)]);
  const start = music(); log("start: " + start);
  click(7680, 71); check("the button shows a tie", $("b-tie").getAttribute("aria-pressed") === "true");
  await press("l"); show("at the part clicked");
  const parts = tracks[0].filter(n => n[2] === 71);
  check("as long as before", parts[0][0] === 1920 && parts[0][1] === parts[1][0] && parts[1][1] === 9600);
  await undo(); check("undone in one step", music() === start);
  key("z", { metaKey: true, shiftKey: true }); await settle(); show("again"); await undo();
  click(1920, 71); await press("l"); show("at the first tie"); await undo();
  click(1920, 71); click(9600, 74, { shiftKey: true }); await press("l"); show("every tie of several notes"); await undo();
  key("Escape"); await press("l"); show("nothing selected");

  // The same key ties them again.
  click(3840, 71); await press("l"); await undo();
  await put([note(0, 960, 67, ["accent"], .5), note(960, 1920, 67, ["slur"], .5), note(1920, 2880, 67, [], .5), note(3840, 4800, 67, [], .5), note(4800, 5760, 69, [], .5)]);
  const apart = music();
  check("no tie here", $("b-tie").getAttribute("aria-pressed") === "false");
  click(0, 67); await press("l"); show("tied to the next"); await undo(); check("undone", music() === apart);
  click(1920, 67); await press("l"); show("tied to the one before"); await undo();
  click(4800, 69); await press("l"); show("nothing to tie to");
  click(0, 67); click(4800, 69, { shiftKey: true }); await press("l"); show("several"); await undo(); check("undone", music() === apart);

  // A chord, one note of it and all of it.
  const chord = [note(0, 5760, 60, [], .5), note(0, 5760, 64, [], .5)];
  await put(chord); const whole = music();
  click(3840, 64); await press("l"); show("one note of a chord"); await undo();
  click(3840, 64); click(3840, 60, { metaKey: true }); await press("l"); show("the chord"); 
  await press("l"); show("and back"); check("as it was", music() === whole);

  // The menu is about the note under the pointer.
  key("Escape"); right(3840, 60); check("the menu offers it", !$("tiehere").hidden); log($("tiehere").textContent);
  $("tiehere").click(); await settle(); await sleep(20); show("from the menu");
  right(0, 60); log($("tiehere").textContent); $("tiehere").click(); await settle(); await sleep(20); check("and ties it again", music() === whole);
  // Ties are signs of their own, also within a slur, in a chord and over a line break.
  const spot = m => { const b = m.part.getPointAtLength(m.part.getTotalLength() / 4).matrixTransform(m.part.getScreenCTM()); return { clientX: b.x, clientY: b.y }; };
  const on = m => { const w = spot(m); ["mousedown", "mouseup", "click"].forEach(type => mouse(type, w)); };
  const signs = kind => { Editor.lines(); return Editor._marks().filter(m => m.sign.kind === kind); };
  key("Escape");
  await put([note(0, 1920, 72, ["slur"], .5), note(1920, 5760, 71, ["slur"], .5), note(1920, 5760, 67, ["slur"], .5), note(5760, 7680, 74, [], .5)]);
  const slurred = music(); log("slurred: " + slurred);
  for (const p of [71, 67]) {
    on(signs("tie").find(m => m.sign.label === String(p)));
    check("the tie of " + p + " is selected", S.mark === "0,tie,3840," + p && !S.sel.length && document.querySelectorAll("#paper .picked").length === 1);
    await press("Delete"); show("deleted"); await press("Delete"); check("nothing more to delete", tracks[0].length === 5);
    await undo(); check("undone", music() === slurred);
  }
  on(signs("tie")[0]); await press("l"); show("with L"); await undo();
  mouse("mousedown", spot(signs("tie")[0]), { button: 2, buttons: 2 }); mouse("mouseup", spot(signs("tie")[0]), { button: 2 }); log($("tiehere").textContent);
  $("tiehere").click(); await settle(); await sleep(20); show("from the menu"); await undo();
  const slur = signs("slur")[0]; on(slur); check("the slur is its own", S.mark === slur.id); await press("Delete"); show("slur deleted"); await undo();
  await put([...Array(12)].map((_, i) => note(i * 3840 + 1920, i * 3840 + 5760, 65 + i % 7, [], .5)));
  $("pages").click(); await sleep(300); const lines = new Set(Editor._layout().map(e => e.system)).size;
  const ids = [...new Set(signs("tie").map(m => m.id))], halves = signs("tie").filter(m => signs("tie").some(o => o !== m && o.id === m.id));
  log("pages: ties=" + ids.length + " in two halves=" + (lines > 1 && halves.length === 2 * (lines - 1)));
  for (const m of halves.length ? [0, 1] : []) { on(signs("tie").find(x => x.id === halves[m].id && x.box.left === halves[m].box.left)); await press("Delete"); check("half " + (m + 1) + " breaks it", tracks[0].length === 13); await undo(); }
  $("panorama").click(); await sleep(300);

  // Signs that stay say why. Words that are sung can go.
  await put([0, 320, 640].map(t => note(t, t + 320, 72)));
  const center = m => ({ clientX: $("stage").getBoundingClientRect().left + (m.box.left + m.box.right) / 2, clientY: $("stage").getBoundingClientRect().top + (m.box.top + m.box.bottom) / 2 });
  for (const m of signs("fixed").filter(m => m.voice === 0)) { ["mousedown", "mouseup", "click"].forEach(type => mouse(type, center(m))); const picked = S.mark === m.id; await press("Delete"); log(m.sign.label + " selected=" + picked + ": " + msg()); }
  check("and the notes stay", tracks[0].length === 3);
  tracks[0][1][3] = "la"; $("lyrics").click(); await sleep(200);
  const word = signs("lyric")[0]; ["mousedown", "mouseup", "click"].forEach(type => mouse(type, center(word))); check("the word is selected", S.mark === word.id);
  post({ do: "quit" });
});
