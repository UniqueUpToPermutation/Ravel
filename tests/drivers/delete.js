addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1]);
  await sleep(300);
  const S = Editor._state;
  // A real press: what is under the pointer gets the events, and if the page was drawn
  // again in between, there is no click, as in a browser.
  const press = t => {
    Editor.lines();
    const e = Editor._layout().find(e => e.a === t && e.notes.length), r = $("stage").getBoundingClientRect(), n = e.notes[0], s = Score.spell(n.p, view.key, n.raw[8]);
    const at = { clientX: r.left + (e.left + e.right) / 2, clientY: r.top + e.staff.bottom - (s.octave * 7 + "CDEFGAB".indexOf(s.letter) - 30) * (e.staff.bottom - e.staff.top) / 8, bubbles: true, cancelable: true };
    const down = e.svg.querySelector(".abcjs-notehead");
    down.dispatchEvent(new MouseEvent("mousedown", at));
    (down.isConnected ? down : $("stage")).dispatchEvent(new MouseEvent("mouseup", at));
    if (down.isConnected) down.dispatchEvent(new MouseEvent("click", at));
  };
  const show = l => log(l + ": " + tracks[0].map(n => n[0] + "/" + n[2]).join(" ") + " sel=" + S.sel.map(n => n[0]) + " caret=" + (S.caret && S.caret.t) + " msg=" + msg());

  log("editing=" + Editor.on);
  press(960); show("first click"); log("editing=" + Editor.on);
  key("Backspace"); await settle(); show("deleted");
  key("Backspace"); await settle(); show("nothing selected");
  key("z", { metaKey: true }); await settle(); show("undone");
  press(4800); show("a note hidden in the other half"); key("Delete"); await settle(); show("deleted");
  key("z", { metaKey: true }); await settle(); show("undone");

  press(1920); $("follow").dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true })); await settle(); show("from a checkbox");
  key("z", { metaKey: true }); await settle();

  key("Escape"); press(2880); key("n"); key("Backspace"); await settle(); show("writing, the selected note");
  key("Backspace"); await settle(); show("and the one before");
  key("c"); await settle(); show("typed in its place");
  key("Backspace"); await settle(); show("taken back");
  key("Backspace"); await settle(); key("Backspace"); await settle(); show("back to the start");
  key("Backspace"); await settle(); show("nothing left before");
  post({ do: "quit" });
});
