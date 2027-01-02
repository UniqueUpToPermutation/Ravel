// Which notes sound while writing. Nothing is really played: Sound.tap only tells.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1]);
  await sleep(300);
  let heard = [];
  Sound.tap = pitches => heard.push(pitches.join("+"));
  const told = async name => { await settle(); log(name + ": " + (heard.join(" ") || "silence")); heard = []; };
  const S = Editor._state, o = () => $("stage").getBoundingClientRect(), digit = (k, more) => key(k, { code: "Digit" + k, ...more });
  const mouse = (type, x, y, more = {}) => $("stage").dispatchEvent(new MouseEvent(type, { clientX: o().left + x, clientY: o().top + y, bubbles: true, cancelable: true, ...more }));
  const staff = () => Editor._layout().find(e => e.voice === 0).staff, gap = () => (staff().bottom - staff().top) / 8, yAt = step => staff().bottom - (step - 30) * gap();
  const click = (x, y) => ["mousedown", "mouseup", "click"].forEach(type => mouse(type, x, y));
  const head = t => { const e = Editor._layout().find(e => e.voice === 0 && e.a === t && e.notes.length), r = e.svg.querySelector(".abcjs-notehead").getBoundingClientRect(); return [(r.left + r.right) / 2 - o().left, (r.top + r.bottom) / 2 - o().top]; };
  const undo = async () => { key("z", { metaKey: true }); await settle(); heard = []; };

  $("b-edit").click(); await sleep(150);
  key("n"); key("5"); digit("5"); await told("switched off"); key("c"); await told("a note, switched off"); await undo();
  $("b-hear").click(); heard = []; log("switch lit: " + $("b-hear").getAttribute("aria-pressed") + ", kept: " + localStorage.hear);
  for (let x = 0; x < 60; x += 6) mouse("mousemove", Editor.place(7680).x + x, yAt(34)); await told("the pointer moves");
  click(Editor.place(7680).x, yAt(35)); await told("a click writes C5"); await undo();
  click(head(960)[0], yAt(34)); await told("a second above A4, only the new note"); await undo();
  click(...head(0)); await told("a click selects"); S.caret.t = 7680; S.sel = [];
  key("d"); await told("typed D"); key("+"); await told("sharp chosen for the next note"); key("F", { shiftKey: true }); await told("F sharp added"); digit("0"); await told("a rest");
  key("Delete"); await told("Delete"); key("Escape"); key("Escape");

  click(...head(0)); await told("selected"); key("ArrowUp"); await told("up a step"); key("ArrowUp", { metaKey: true }); await told("up an octave"); key("+"); await told("sharpened");
  await undo(); await undo(); key("z", { metaKey: true }); await told("undo");
  const [x, y] = head(1920); mouse("mousedown", x, y); for (let k = 1; k <= 12; k++) mouse("mousemove", x, y - k * gap() / 4); await told("dragged up three steps");
  mouse("mouseup", x, y - 3 * gap()); await told("let go"); await undo();
  click(...head(0)); key("a", { metaKey: true }); key("ArrowDown"); await told("the whole track moved, its first note"); await undo();
  key("Escape"); S.caret = { voice: 0, t: 7680 };

  key("r"); await sleep(100); mouse("mousemove", Editor.place(8640).x, yAt(33)); mouse("mousemove", Editor.place(8640).x + 2, yAt(33)); await told("piano roll, the pointer moves");
  mouse("mousedown", Editor.place(8640).x + 2, yAt(33)); mouse("mouseup", Editor.place(8640).x + 2, yAt(33)); await told("drawn there"); await undo(); key("Escape"); key("Escape");

  key("n"); S.caret = { voice: 0, t: 7680 }; receive({ t: "pos", at: 0, playing: true, bpm: 60 }); key("c"); await told("during playback");
  $("b-hear").click(); log("off again: " + localStorage.hear);
  post({ do: "quit" });
});
