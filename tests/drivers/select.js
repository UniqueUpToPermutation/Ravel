addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1]);
  await sleep(300);
  const S = Editor._state, o = () => $("stage").getBoundingClientRect();
  const click = (x, y, more = {}) => { const e = { clientX: o().left + x, clientY: o().top + y, bubbles: true, cancelable: true, ...more };
    $("stage").dispatchEvent(new MouseEvent("mousedown", e)); $("stage").dispatchEvent(new MouseEvent("mouseup", e)); $("stage").dispatchEvent(new MouseEvent("click", e)); };
  const mark = (kind, label) => Editor._marks().find(m => m.sign.kind === kind && (label === undefined || m.sign.label === label));
  const clickMark = (kind, label, m = mark(kind, label), along = 1 / 4) => {
    if (!m) return log("NO MARK " + kind + " " + label);
    let x = (m.box.left + m.box.right) / 2, y = (m.box.top + m.box.bottom) / 2;
    if (kind === "slur") { const p = m.part.getPointAtLength(m.part.getTotalLength() * along).matrixTransform(m.part.getScreenCTM()); x = p.x - o().left; y = p.y - o().top; }
    click(x, y);
  };
  // An empty spot near the start of a bar, on the top line of the staff.
  const clickBar = (voice, k, more) => { const s = Editor._layout().find(e => e.voice === voice).staff;
    click((k ? s.bars[k - 1] : s.bars[0] - 10) + (k ? 4 : 0), s.bottom - 2, more); };
  const show = l => log(l + ": bar=" + (S.bar ? [S.bar.voice, S.bar.from, S.bar.to] : "-") + " mark=" + (S.mark || "-") + " notes=" + S.sel.map(n => n[0]) + " caret=" + (S.caret && S.caret.t) + " boxes=" + document.querySelectorAll("#overlay .box").length + " picked=" + document.querySelectorAll("#paper .picked").length);
  const music = l => log("  " + l + ": " + tracks[0].map(n => n[2] + "@" + n[6] + (n[7] ? "~" : "") + "(" + n[4].join("+") + ")").join(" ") + " msg=" + msg());

  log("editing=" + Editor.on);
  clickBar(0, 1); show("first click, a bar"); log("editing=" + Editor.on);
  clickBar(0, 0); show("bar 1");
  clickBar(0, 1, { shiftKey: true }); show("extended");
  clickBar(1, 1); show("empty bar of the other staff");
  key("n"); show("note input starts at the bar"); key("Escape");
  clickBar(0, 1); key("ArrowUp", { metaKey: true }); await settle(); music("bar up an octave"); show("still selected");
  key("z", { metaKey: true }); await settle(); music("undone");
  key("Escape"); show("escape");
  pick(960); show("a note");
  for (const [kind, label] of [["slur"], ["mark", "."], ["mark", "!accent!"], ["text", "pizz."], ["text", "arco"], ["dynamic", "ff"]]) {
    clickMark(kind, label); show(kind + " " + (label || "")); key("Delete"); await settle(); music("deleted");
    key("z", { metaKey: true }); await settle();
  }
  music("all undone");
  clickMark("dynamic", "ff"); $("b-dynmp").click(); await settle(); music("ff changed to mp"); key("z", { metaKey: true }); await settle();
  clickMark("mark", "."); log("  Staccato lit: " + $("b-artstaccato").getAttribute("aria-pressed")); $("b-artstaccato").click(); await settle(); music("staccato switched off"); key("z", { metaKey: true }); await settle();

  // A hairpin over several notes, and one on a single note.
  clickBar(0, 1); $("b-hairCrescendo").click(); await settle(); pick(2880); $("b-hairDiminuendo").click(); await settle(); music("hairpins");
  clickMark("dynamic", "", Editor._marks().find(m => m.sign.anchors)); show("its dynamic"); key("Delete"); await settle(); music("kept");
  clickMark("hairpin"); show("hairpin"); key("Delete"); await settle(); music("deleted");
  clickMark("shape"); show("one note's hairpin"); key("Delete"); await settle(); music("deleted");

  // Bars across staves are edited together and undone together.
  const both = l => log("  " + l + ": " + [0, 1].map(i => tracks[i].map(n => n[0] + "/" + n[2] + "@" + n[6] + "(" + n[4].join("+") + ")").join(" ")).join(" || ") + " msg=" + msg());
  const block = l => log(l + ": bar=" + [S.bar.voice, S.bar.last, S.bar.from, S.bar.to] + " notes=" + [S.sel, ...S.others.map(p => p.sel)].map(x => x.length) + " heads=" + document.querySelectorAll("#paper .abcjs-notehead.chosen").length + " boxes=" + document.querySelectorAll("#overlay .box").length);
  clickBar(1, 0); key("n"); key("5"); for (const k of "cdef") key(k); await settle(); key("Escape"); both("lower notes added");
  clickBar(0, 0); clickBar(1, 1, { shiftKey: true }); block("two staves, two bars");
  clickBar(1, 0, { shiftKey: true }); block("back to one bar");
  key("ArrowUp", { metaKey: true }); await settle(); both("octave up"); block("still selected");
  $("b-arttenuto").click(); await settle(); both("tenuto"); $("b-dynp").click(); await settle(); both("p");
  key("z", { metaKey: true }); await settle(); key("z", { metaKey: true }); await settle(); both("undone twice");
  key("z", { metaKey: true }); await settle(); both("octave undone");
  clickBar(1, 0); clickBar(0, 0, { shiftKey: true }); block("upward"); key("Delete"); await settle(); both("deleted");
  key("z", { metaKey: true }); await settle(); both("restored");

  // Several lines of music on pages: every marking and bar can be found.
  const real = tracks[0], names = [["staccato"], ["slur"], ["slur", "pizzicato"], ["slur"], ["slur", "tremolo"], ["slur", "scoop"], ["con-sordino"]];
  tracks[0] = []; for (let i = 0; i < 120; i++) tracks[0].push([i * 960, i * 960 + 960, 62 + i % 9, "", names[i % 7], 1, [.3, .3, .9, .9, .5][i % 5], null, null]);
  $("pages").click(); render(); await sleep(300);
  const all = Editor._marks().filter(m => m.sign.kind !== "fixed"), missed = new Set();
  for (const m of all) {
    // Crowded marks may cover each other, so a slur is tried at several points.
    const found = (m.sign.kind === "slur" ? [1, 2, 3, 4, 5, 6, 7] : [4]).some(k => { clickMark(m.sign.kind, "", m, k / 16);
      return S.mark === m.id || Editor._marks().some(x => x.id === S.mark && x.sign.on === m.sign.on); });
    if (!found) missed.add(m.id);
  }
  const signs = view.voices[0].data.signs, drawn = new Set(all.map(m => m.id));
  log("pages: signs=" + signs.length + " drawn=" + drawn.size + " missed=" + [...missed]);
  let wrong = 0;
  for (const e of Editor._layout().filter(e => e.voice === 1)) { click((e.left + e.right) / 2, e.staff.bottom - 2); if (!S.bar || S.bar.from !== e.measure || S.bar.voice !== 1) wrong++; }
  log("pages: wrong bars=" + wrong);
  tracks[0] = real; $("panorama").click(); render();
  // Beams take the color of the notes they join, once all of those are selected.
  key("Escape"); $("b-edit").click(); await sleep(150);
  const eighth = (t, p, d = 480, voice = null) => [t, t + d, p, "", [], 1, null, null, null, voice];
  tracks[0] = [0, 1, 2, 3].flatMap(i => [eighth(i * 480, 76 + i % 2, 480, 1), eighth(i * 480, 64 + i % 2, 480, 2)])
    .concat([0, 1, 2, 3].map(i => eighth(1920 + i * 240, 72, 240)), [0, 1].map(i => eighth(2880 + i * 480, 72)));
  render(); await sleep(200); $("b-edit").click(); await sleep(150);
  const beams = l => log(l + ": beams " + Editor._beams().map(b => b.joins.length + (b.part.classList.contains("chosen") ? b.part.classList.contains("second") ? " green" : " blue" : " black")).join(", "));
  const choose = f => { S.bar = S.mark = null; S.others = []; S.sel = tracks[0].filter(f); Editor.draw(); };
  choose(() => false); beams("nothing selected");
  clickBar(0, 0); beams("bar");
  choose(n => n[2] >= 72 && n[0] < 1920); beams("upper voice");
  choose(n => n[2] < 70); beams("lower voice");
  choose(n => n[0] >= 1920 && n[0] < 2400); beams("half a group");
  post({ do: "quit" });
});
