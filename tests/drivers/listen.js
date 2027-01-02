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

  check("nothing but breath is no take", !record(3840, []));
  check("nothing is left open", !Editor.drafting && !bar());
  post({ do: "quit" });
});
