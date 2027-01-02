// A double bass is written an octave above its sound: what is clicked, typed, dragged or drawn as a bar sounds an octave below where it stands.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1]);
  await sleep(300);
  const S = Editor._state, check = (name, ok) => log((ok ? "yes " : "NO  ") + name), o = () => $("stage").getBoundingClientRect();
  const mouse = (type, x, y) => $("stage").dispatchEvent(new MouseEvent(type, { clientX: o().left + x, clientY: o().top + y, bubbles: true, cancelable: true }));
  const click = (x, y) => ["mousedown", "mouseup", "click"].forEach(type => mouse(type, x, y));
  const undo = async () => { key("z", { metaKey: true }); await settle(); }, music = () => tracks[2].map(n => n[0] + "/" + n[2]).join(" ");
  const at = (k, t) => Editor._layout().find(e => e.voice === k && e.a <= t && t < e.b), bass = () => view.voices.findIndex(v => v.tracks.includes(2));
  // Places on the page, in steps above the bottom line, measured in the drawing.
  const yAt = (up, t, k = bass()) => { const s = at(k, t).staff; return s.bottom - up * (s.bottom - s.top) / 8; };
  const upOf = (r, t, k = bass()) => { const s = at(k, t).staff; return Math.round((s.bottom - ((r.top + r.bottom) / 2 - o().top)) / (s.bottom - s.top) * 80) / 10; };
  const head = e => upOf(e.svg.querySelector(".abcjs-notehead").getBoundingClientRect(), e.a, e.voice);
  const ghost = () => { const r = [...document.querySelectorAll("#overlay .ghost path")].map(p => p.getBoundingClientRect()).find(r => Math.abs(r.width / r.height - 1.4) < 0.45 && r.width > 5); return r && upOf(r, 0); };
  const near = (a, b) => Math.abs(a - b) < 0.35;

  key("i"); document.querySelector('#instruments [aria-label="Add Double Bass"]').click();
  await settle(); await until(() => tracks[2] && view.voices.length === 3, 4000); $("instruments").close(); await sleep(100);
  log(view.voices.map(v => v.name + " " + v.clef + " " + v.octave).join(", "));
  if (!Editor.on) $("b-edit").click(); await sleep(150); key("n");
  mouse("mousemove", Editor.place(0).x, yAt(4, 0)); check("shown on the middle line", near(ghost(), 4));
  click(Editor.place(0).x, yAt(4, 0)); await settle();
  log("middle line: " + music()); check("drawn where it was shown", near(head(at(bass(), 0)), 4));
  key("c"); await settle(); log("typed c: " + music()); check("one step lower", near(head(at(bass(), 960)), 3));
  key("Escape"); key("Escape");

  let e = at(bass(), 0), x = (e.left + e.right) / 2;
  mouse("mousedown", x, yAt(4, 0)); mouse("mousemove", x, yAt(7, 0)); check("dragged three steps up", near(ghost(), 7));
  ["mouseup", "click"].forEach(type => mouse(type, x, yAt(7, 0))); await settle(); await sleep(50);
  log("dragged: " + music()); check("drawn there", near(head(at(bass(), 0)), 7)); await undo();

  key("Escape"); key("r"); mouse("mousemove", Editor.place(2880).x, yAt(6, 0));
  click(Editor.place(2880).x, yAt(6, 0)); await settle(); log("piano roll: " + music());
  mouse("mousemove", Editor.place(2880).x, yAt(0, 0)); await sleep(50);
  const bars = [...document.querySelectorAll("#overlay .roll .long")].map(p => upOf(p.getBoundingClientRect(), 0)); check("its bars stand on the notes", [4, 3, 6].every(up => bars.some(b => near(b, up))));
  key("Escape"); key("Escape");

  // Other clefs are an octave up too, and a grand staff is divided at middle C as written.
  Settings.changeClef([2], "tenor"); await settle(); check("tenor clef", near(head(at(bass(), 0)), 0));
  Settings.changeClef([2], "grand"); await settle(); log("grand staff: " + view.voices.filter(v => v.tracks.includes(2)).map(v => v.clef + " " + v.notes.map(n => n.p)).join(", "));
  key("n"); click(Editor.place(7680).x, yAt(0, 7680)); await settle(); log("upper staff: " + music());
  check("on the upper staff", near(head(at(bass(), 7680)), 0));
  post({ do: "quit" });
});
