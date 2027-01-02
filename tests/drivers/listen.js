// A take that was sung: the draft, checking it, and adding it as one step. The notes come as
// they do from pitch.js, so no sound is needed. tests/listen.js tests what comes before.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1]);
  await sleep(300);
  const S = Editor._state, check = (name, ok) => log((ok ? "yes " : "NO  ") + name);
  const music = () => tracks[0].map(n => `${n[0] / 960}-${n[1] / 960}:${n[2]}`).join(" "), show = l => log(l + ": " + music() + " caret=" + (S.caret && S.caret.t / 960) + " msg=" + msg());
  const bar = () => $("take").hidden ? "" : $("take").querySelector(".what").textContent, press = name => [...document.querySelectorAll("#take button, #doubt button")].find(b => b.textContent === name || b.getAttribute("aria-label") === name).click();
  // Sung at one beat a second, 0.1 s late and an octave low. The third note lies between two pitches.
  const sing = list => { let t = 0; return list.map(([pitch, d]) => { const n = { start: t + 0.1, end: t + d + 0.02, pitch, sure: 0.9 }; t += d; return n; }); };
  const SUNG = sing([[59, 1], [60, 0.5], [60.5, 0.5], [62, 1], [59, 1]]);
  const record = (t, list = SUNG) => { S.caret = { voice: 0, t }; S.layer = 0; return Listen.check({ spot: Editor.spotForTake(), perSecond: 960, offset: 0, late: 0 }, list); };

  $("b-edit").click();
  const start = music(); show("start");
  record(3840); show("a take over the second bar"); log(bar());
  check("the host knows nothing of it", Editor.drafting && !Editor._busy());
  check("it is teal and its bars are marked", document.querySelectorAll("#paper .drafted").length > 4 && document.querySelector("#overlay .draft"));
  check("one question", document.querySelectorAll("#overlay .ask").length === 1);
  document.querySelector("#overlay .ask").click(); log($("doubt").innerText.replace(/\s+/g, " ").trim());
  press("C"); show("answered"); log(bar());
  key("z", { metaKey: true }); show("the answer undone");
  key("z", { metaKey: true }); check("undo stays within the draft", Editor.drafting);

  S.track = 0; S.sel = [tracks[0][0]]; key("ArrowUp"); show("another note can't be changed meanwhile");
  check("Claude waits", !!(await Editor.propose("test", () => [])).problem);
  S.sel = [Editor.drafted()[0]]; S.track = 0; key("ArrowUp"); show("but one of the take can");
  press("Later"); show("later"); press("Earlier"); show("earlier");
  press("Discard"); await settle(); check("discarded, all is as before", music() === start && !Editor.drafting && !bar());

  record(3840); press("Add to score"); await settle(); show("added"); check("no longer a draft", !Editor.drafting && !bar() && !document.querySelector("#paper .drafted"));
  key("z", { metaKey: true }); await settle(); check("one step to undo", music() === start);
  key("z", { metaKey: true, shiftKey: true }); await settle(); show("and to redo");
  key("z", { metaKey: true }); await settle();

  // A piano: chords, as they come from src/piano.rs, and a second voice that isn't asked for.
  const PLAYED = [[0, 1, 60, 64, 67], [1, 0.5, 62, 65], [1.5, 0.5, 64], [2, 2, 65, 69, 72]].flatMap(([t, d, ...chord]) => chord.map((pitch, k) => ({ start: t + 0.05 + k * 0.01, end: t + d + 0.04, pitch, sure: 0.5 })));
  const play = more => { S.caret = { voice: 0, t: 3840 }; S.layer = 0; return Listen.check({ spot: Editor.spotForTake("piano"), source: "piano", perSecond: 960, offset: 0, late: 0, ...more }, PLAYED); };
  play(); show("a piano"); log(bar()); check("no questions about it", !document.querySelector("#overlay .ask"));
  press("Discard"); await settle(); check("discarded", music() === start);
  // Played freely: nothing is written until there are beats.
  play({ free: true }); log(bar()); check("the score waits for the beats", music() === start && !Editor.drafting && Listen.take.beats === null);
  play({ free: true, beats: { ticks: [3840, 4800, 5760, 6720], seconds: [0.05, 1.05, 2.05, 3.05] } }); show("with beats"); log(bar());
  press("Discard"); await settle(); check("discarded again", music() === start && !bar());

  // Long enough to find the beats in: a chord, then two eighths, four times over, at 80 beats a minute.
  const LONG = [0, 1, 2, 3].flatMap(k => [[0, 1, 48, 60, 64, 67], [1, 0.5, 62], [1.5, 0.5, 64], [2, 1, 55, 65], [3, 1, 64]].flatMap(([t, d, ...chord]) => chord.map(pitch => ({ start: 1 + (k * 4 + t) * 0.75, end: 1 + (k * 4 + t + d) * 0.75 - 0.03, pitch, sure: 0.5 }))));
  S.caret = { voice: 0, t: 3840 }; S.layer = 0; Listen.check({ spot: Editor.spotForTake("piano"), source: "piano", free: true, perSecond: 960, offset: 0, late: 0 }, LONG);
  show("with beats it found itself"); log(bar()); const found = music();
  press("Twice the tempo"); log(bar()); check("twice the tempo writes longer notes", music() !== found);
  press("Half the tempo"); check("half of that is the first again", music() === found);
  press("Add to score"); await settle(); check("added", !Editor.drafting && music() !== start);
  key("z", { metaKey: true }); await settle(); check("and undone in one step", music() === start);

  check("nothing but breath is no take", !record(3840, []));
  check("nothing is left open", !Editor.drafting && !bar());
  post({ do: "quit" });
});
