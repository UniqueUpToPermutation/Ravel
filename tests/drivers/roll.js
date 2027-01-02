// The piano roll: what is shown while dragging is what is there afterwards, in one step to undo.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1]);
  await sleep(300);
  const S = Editor._state, check = (name, ok) => log((ok ? "yes " : "NO  ") + name), o = () => $("stage").getBoundingClientRect();
  const mouse = (type, [x, y], more) => $("stage").dispatchEvent(new MouseEvent(type, { clientX: o().left + x, clientY: o().top + y, bubbles: true, cancelable: true, ...more }));
  const undo = async () => { key("z", { metaKey: true }); await settle(); };
  const music = (i = 0) => tracks[i].map(n => n.slice(0, 3).join("/")).join(" ");
  const near = (a, b, by = 2) => Math.abs(a - b) < by;
  // Where a time, in beats, and a step lie in the piano roll. The first bar begins after its clef and meter.
  const at = (beat, step, voice = 0) => {
    const bar = Math.min(view.measures.length - 1, Math.floor(beat / 4)), s = Editor._layout().find(e => e.voice === voice && e.measure === bar).staff, k = bar - s.first;
    const a = k ? s.bars[k - 1] : Math.max(...s.heads) + (s.bottom - s.top) * 0.25, b = s.bars[k];
    return [a + (b - a) * (beat / 4 - bar), s.bottom - (step - { treble: 30, bass: 18, alto: 24 }[view.voices[voice].clef]) * (s.bottom - s.top) / 8];
  };
  const boxes = cls => [...document.querySelectorAll(`#overlay .roll ${cls} .long`)].map(p => { const r = p.getBoundingClientRect(); return { left: r.left - o().left, right: r.right - o().left, y: (r.top + r.bottom) / 2 - o().top }; });
  const count = () => boxes("g").length, hidden = () => document.querySelectorAll("#paper .rolled").length, tag = () => !!document.querySelector("#overlay .size");
  const drag = async (from, to, more) => { mouse("mousemove", from); mouse("mousedown", from, more); mouse("mousemove", to); await 0; };
  const drop = async to => { ["mouseup", "click"].forEach(type => mouse(type, to)); await settle(); await sleep(20); };
  const where = () => JSON.stringify(Editor._layout().map(e => [e.left, e.right, e.staff.top].map(Math.round)));

  $("zoom").value = "1"; $("zoom").dispatchEvent(new Event("change")); await sleep(250);
  const start = music(); log("start: " + start);
  $("b-edit").click(); await sleep(150);
  const before = where();
  mouse("mousemove", at(1.5, 40)); check("nothing until it is turned on", !count() && !hidden());
  key("r"); check("the bar opens", count() === 5 && hidden() === 5); // its four notes and the one that a click would write; four notes and a slur are hidden
  check("its button is on, and note input's isn't", $("b-roll").getAttribute("aria-pressed") === "true" && $("b-input").getAttribute("aria-pressed") === "false");
  check("notes are as long as they sound", near(boxes("g")[1].left, at(1, 33)[0]) && near(boxes("g")[1].right, at(2, 33)[0]) && near(boxes("g")[1].y, at(1, 33)[1]));
  mouse("mousemove", at(4.1, 40)); check("another bar opens instead", hidden() === 5 && count() === 5);
  mouse("mousemove", at(9, 40, 1)); check("the other staff", hidden() === 1 && count() === 1);
  check("the score stays where it is", where() === before);

  // Drawing: a click writes the chosen length, a drag any other.
  let p = at(8.1, 34), q; mouse("mousemove", p);
  check("a click is shown first", near(boxes(".coming")[0].left, at(8, 34)[0]) && near(boxes(".coming")[0].right, at(9, 34)[0]));
  mouse("mousedown", p); await drop(p); log("click: " + music().slice(start.length + 1)); await undo(); check("undone", music() === start);
  p = at(9.05, 34); q = at(10.6, 37); await drag(p, q); const shown = boxes(".on")[0];
  check("nothing is written yet", music() === start); check("the length is shown as notes", tag());
  check("drawn to the end of the step", near(shown.left, at(9, 34)[0]) && near(shown.right, at(10.75, 34)[0]) && near(shown.y, at(9, 34)[1]));
  await drop(q); log("drag: " + music().slice(start.length + 1) + " selected=" + S.sel.length); await undo();
  await drag(at(10.1, 34), q = at(13.9, 34)); check("over a barline", boxes(".on").length === 2 && hidden() === 2); await drop(q); log("over a barline: " + music().slice(start.length + 1));
  mouse("mousemove", at(13, 40)); check("and its rest in the next bar", boxes(".on").length === 1 && near(boxes(".on")[0].left, at(12, 34)[0])); await undo();
  await drag(at(9.05, 34), at(10.6, 34)); key("Escape"); check("Esc drops it", !boxes(".on").length); await drop(at(10.6, 34)); check("and nothing is written", music() === start && $("b-roll").getAttribute("aria-pressed") === "true");
  key("t"); key("4", { code: "Digit4" }); await drag(at(8.4, 34), q = at(8.6, 34)); await drop(q); log("triplets: " + music().slice(start.length + 1)); await undo(); key("t"); key("5", { code: "Digit5" });
  key("+"); mouse("mousemove", at(8, 35)); check("a sharp has its sign", document.querySelector("#overlay .coming .sign").textContent === "♯"); key("+");

  // Changing notes by their ends and middles.
  const grab = async (from, to, name) => { await drag(from, to); await drop(to); log(name + ": " + music()); };
  await grab(at(2.96, 34), at(3.52, 34), "longer, over the next note"); check("still selected", S.sel.length === 1); await undo(); check("undone in one step", music() === start);
  await grab(at(2.96, 34), at(2.45, 34), "shorter"); await undo();
  await grab(at(2.03, 34), at(2.5, 34), "later start"); await undo();
  await grab(at(2.5, 34), at(3, 36), "moved"); await undo();
  await grab(at(6.5, 32), at(4.1, 35), "up and earlier"); await undo();
  await grab(at(0.5, 32), [-90, at(0, 32)[1]], "not before the beginning"); await undo();
  await grab(at(2.5, 34), [at(2.5, 34)[0], at(2.5, 31)[1]], "straight down"); await undo();
  await grab(at(2.96, 34), at(2, 34), "never shorter than a step"); await undo();
  // The same pitch never sounds twice at once.
  await grab(at(5.5, 34), at(2.5, 34), "onto the same pitch"); await undo();
  S.sel = []; // undoing selects what it brings back
  await grab(at(2.5, 34), at(5.25, 34), "B into the later B"); await undo(); check("all as it was", music() === start);

  p = at(0.5, 32); mouse("mousedown", p); await drop(p); q = at(1.5, 33); mouse("mousedown", q, { shiftKey: true }); await drop(q); check("Shift adds to the selection", S.sel.length === 2);
  await grab(at(1.96, 33), at(1.7, 33), "both shorter"); await undo();
  p = at(0.5, 32); mouse("mousedown", p); await drop(p); key("Delete"); await settle(); log("deleted: " + music()); await undo();

  // Typing still goes to the caret, and N goes over to ordinary input.
  key("Escape"); check("Esc leaves", !count() && !hidden() && !S.input);
  key("r"); key("n"); check("N is ordinary input", S.input && !count() && !hidden()); key("r"); check("and R goes back", hidden() > 0); key("r"); check("or off", !S.input && !hidden());

  // A grand staff opens both of its staves, and the pitch decides between them.
  $("b-edit").click();
  const hear = receive; receive = m => { if (m.t !== "track") hear(m); };
  const note = (a, b, p, v = null) => [a * 960, b * 960, p, "", [], 1, null, null, null, v];
  const sent = Transport.edit; Transport.edit = async ops => ({ ok: true, errors: [], tracks: [...new Set(ops.map(o => o.i).filter(i => i >= 0))].map(i => ({ i, notes: tracks[i] })) });
  const put = (name, notes) => { meta.tracks[1].name = name; tracks[1] = notes; render(); $("b-edit").click(); key("r"); };
  put("Keys", [note(0, 1, 72), note(1, 2, 76), note(0, 1, 48)]);
  mouse("mousemove", at(0.5, 20, 2)); check("both staves of a grand staff", hidden() >= 4 && document.querySelectorAll("#overlay .ground").length === 2);
  mouse("mousemove", p = at(8.1, 30, 2)); check("a high note goes to the upper one", near(boxes(".coming")[0].y, at(8, 30, 1)[1]));
  mouse("mousedown", p); await drop(p); log("grand staff: " + music(1)); $("b-edit").click();

  // A note over others goes to another voice; the same rhythm makes a chord. A player of horns has one note at a time.
  const voices = () => view.voices.filter(v => v.tracks.includes(1)).flatMap(v => v.notes).map(n => n.raw.slice(0, 3).join("/") + " v" + (n.layer + 1)).join(", ");
  put("Viola", [note(0, 1, 72, 1), note(1, 2, 74, 1)]);
  await drag(at(0.1, 32, 1), q = at(1.9, 32, 1)); check("shown in the color of the second voice", document.querySelector("#overlay .roll .on").classList.contains("second")); await drop(q); log("across two notes: " + voices());
  mouse("mousedown", p = at(1.1, 34, 1)); await drop(p); log("with one: " + voices()); $("b-edit").click();
  put("Horn", [note(0, 2, 65, 1)]); mouse("mousedown", p = at(0.1, 32)); await drop(p); check("a step beside a note is free", tracks[1].length === 2); log("horns: " + voices()); $("b-edit").click();

  // On pages, and after zooming.
  put("Line", []); $("pages").click(); await sleep(200);
  mouse("mousemove", at(29.1, 34)); check("on a page", near(boxes(".coming")[0].left, at(29, 34)[0])); $("panorama").click(); await sleep(200);
  $("zoom").value = "2"; $("zoom").dispatchEvent(new Event("change")); await sleep(250); mouse("mousemove", at(1.1, 40)); check("zoomed in", count() === 5 && near(boxes("g")[1].left, at(1, 33)[0]));
  Transport.edit = sent; receive = hear;
  post({ do: "quit" });
});
