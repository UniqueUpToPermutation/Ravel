// The faint note shown before it is written: what it shows is what a click writes.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1]);
  await sleep(300);
  const S = Editor._state, check = (name, ok) => log((ok ? "yes " : "NO  ") + name), o = () => $("stage").getBoundingClientRect();
  const ghost = () => document.querySelector("#overlay .ghost"), tag = () => document.querySelector("#overlay .next");
  const staffOf = (voice, t) => Editor._layout().find(e => e.voice === voice && e.a <= t && t < e.b).staff;
  const yAt = (voice, step, t = 0) => { const s = staffOf(voice, t); return s.bottom - (step - ({ treble: 30, bass: 18 })[view.voices[voice].clef]) * (s.bottom - s.top) / 8; };
  const stepOf = (voice, y, t) => { const s = staffOf(voice, t); return Math.round((s.bottom - y) / (s.bottom - s.top) * 80) / 10; }; // above the bottom line
  const mouse = (type, x, y) => $("stage").dispatchEvent(new MouseEvent(type, { clientX: o().left + x, clientY: o().top + y, bubbles: true, cancelable: true }));
  const point = (x, y) => mouse("mousemove", x, y), click = (x, y) => ["mousedown", "mouseup", "click"].forEach(type => mouse(type, x, y));
  // The middle of the faint notehead. Every part but the head is thinner or comes first.
  const head = () => { const r = [...ghost().querySelectorAll("path")].map(p => p.getBoundingClientRect()).find(r => Math.abs(r.width / r.height - 1.4) < 0.45 && r.width > 5); return r && { x: (r.left + r.right) / 2 - o().left, y: (r.top + r.bottom) / 2 - o().top }; };
  // Points, looks, clicks, and compares. Returns the new note.
  const write = async (name, voice, t, step, dx = 0) => {
    const y = yAt(voice, step, t); point(Editor.place(t).x + dx, y);
    const seen = ghost() && stepOf(voice, head().y, t);
    if (!ghost()) return check(name + ": shown", false);
    click(Editor.place(t).x + dx, y); await settle();
    const [n] = S.sel, v = view.voices.find(v => v.tracks.includes(S.track) && v.notes.some(q => q.raw[0] === n[0] && q.raw[2] === n[2]));
    const s = Score.spell(n[2], view.key, n[8]), at = view.voices.indexOf(v), now = stepOf(at, yAt(at, s.octave * 7 + "CDEFGAB".indexOf(s.letter), n[0]), n[0]);
    check(name + ": drawn where it was shown", Math.abs(now - seen) < 0.3 && n[0] === t);
    log("  " + n.slice(0, 3).join("/") + " voice " + (S.layer + 1));
    return n;
  };
  const undo = async () => { key("z", { metaKey: true }); await settle(); };

  $("b-edit").click(); await sleep(150);
  point(Editor.place(7680).x, yAt(0, 34)); check("nothing outside note input", !ghost() && !tag());
  const cursor = () => getComputedStyle($("stage")).cursor;
  check("mouse pointer as usual outside note input", cursor() !== "none");
  key("n"); check("shown as note input starts", !!ghost() && !tag()); check("mouse pointer hidden behind it", cursor() === "none");
  await write("start of an empty bar", 0, 7680, 35);
  point(Editor.place(7680).x, yAt(0, 35)); check("gone over the note just written", !ghost() && $("stage").classList.contains("taken")); check("mouse pointer back there", cursor() === "pointer");
  await undo();
  await write("second beat of an empty bar", 0, 8640, 36, -3); await undo();
  await write("last beat of an empty bar", 1, 10560, 29, 3); await undo();
  await write("first bar of the other staff", 1, 0, 40); await undo();
  await write("added to a chord", 0, 960, 37); await undo();
  await write("a second above", 0, 960, 34); log("  chord " + tracks[0].filter(n => n[0] === 960).map(n => n[2])); await undo();
  await write("a second below", 0, 960, 32); log("  chord " + tracks[0].filter(n => n[0] === 960).map(n => n[2])); await undo();
  key("2", { altKey: true, code: "Digit2" }); point(Editor.place(4800).x, yAt(0, 31)); check("in the color of the voice", ghost().classList.contains("second"));
  await write("second voice", 0, 4800, 31); await undo(); key("1", { altKey: true, code: "Digit1" });

  // Its parts: a head and a stem, then a flag, a dot, an accidental and a 3.
  const parts = () => ghost().querySelectorAll("path").length + "+" + ghost().querySelectorAll("text").length;
  point(Editor.place(7680).x, yAt(0, 34)); let look = "quarter " + parts();
  key("4", { code: "Digit4" }); look += ", 8th " + parts(); key("."); look += ", dotted " + parts(); key("+"); look += ", sharp " + parts();
  key("t"); look += ", triplet " + parts(); key("7", { code: "Digit7" }); key("t"); key("+"); look += ", whole " + parts(); log(look);
  key("5", { code: "Digit5" });
  const signs = (t, step) => { point(Editor.place(t).x, yAt(0, step, t)); return ghost().querySelectorAll("path").length - 2; };
  key("+"); check("no sharp where the key has it", signs(7680, 31) === 0); check("a sharp where it doesn't", signs(7680, 32) === 1);
  await write("sharp", 0, 7680, 32); key("+"); check("no sharp again in that bar", signs(8640, 32) === 0);
  key("+"); check("a natural after it", signs(8640, 32) === 1); await undo();

  // Typing goes to the caret, whatever the pointer is over.
  key("c"); await settle(); check("typing: a tag on the caret instead", !ghost() && !!tag()); check("mouse pointer back while typing", cursor() === "crosshair");
  const top = tag().getBoundingClientRect(), caret = document.querySelector("#overlay .caret").getBoundingClientRect();
  check("the tag sits on the caret", Math.abs(top.left - caret.left) < 1 && Math.abs(top.bottom - caret.top) < 1);
  point(Editor.place(11520).x, yAt(0, 34)); check("back once the pointer moves", !!ghost() && !tag());
  document.body.dispatchEvent(new MouseEvent("mousemove", { clientX: 1, clientY: 1, bubbles: true })); check("the tag once it leaves", !ghost() && !!tag());
  await undo(); point(Editor.place(11520).x, yAt(0, 34)); key("Escape"); check("gone after Escape", !ghost() && !tag()); check("mouse pointer back after it", cursor() !== "none");
  key("n"); $("b-edit").click(); await sleep(100); check("mouse pointer back after editing", cursor() !== "none"); $("b-edit").click(); await sleep(100);

  // On pages, and on a grand staff, where the pitch decides the staff.
  $("b-edit").click(); $("pages").click(); await sleep(200); $("b-edit").click(); await sleep(150); key("n");
  await write("on a page", 0, 7680, 33); await undo(); $("panorama").click(); await sleep(200);
  key("Escape"); $("b-edit").click();
  const hear = receive, real = tracks[1]; receive = m => { if (m.t !== "track") hear(m); };
  meta.tracks[1].name = "Keys"; tracks[1] = [[0, 960, 72, "", [], 1, null, null, null, null], [960, 1920, 76, "", [], 1, null, null, null, null], [0, 960, 48, "", [], 1, null, null, null, null]];
  render(); $("b-edit").click(); await sleep(200); log("staves " + view.voices.map(v => v.clef).join()); key("n");
  point(Editor.place(7680).x, yAt(2, 30)); const y = head().y;
  check("a high note over the lower staff shows on the upper one", Math.abs(y - yAt(1, 30)) < 1.5);
  receive = hear; tracks[1] = real;
  post({ do: "quit" });
});
