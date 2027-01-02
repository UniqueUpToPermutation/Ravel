// The conversation beside the score, with tests/claude_code.js in place of Claude Code.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1] && pos);
  const panel = $("ask"), box = panel.querySelector("textarea"), list = panel.querySelector(".log"), tag = panel.querySelector("form .tag");
  const shown = e => !e.hidden && e.getClientRects().length > 0, tell = (name, x) => log(name + ": " + x);
  const press = (key, more) => box.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more }));
  const idle = () => !panel.querySelector(".busy") && panel.querySelector(".send").title !== "Stop";
  const last = () => list.lastElementChild.innerText.replace(/\n+/g, " / ");
  const ask = async words => { box.value = words; box.oninput(); press("Enter"); await until(idle); };
  const right = (x, y) => ["mousedown", "mouseup"].forEach(t => desk.dispatchEvent(new MouseEvent(t, { clientX: x, clientY: y, button: 2, buttons: t === "mouseup" ? 0 : 2, bubbles: true, cancelable: true })));
  const spot = k => { const e = Editor._layout().find(e => e.a >= view.measures[k].start), o = $("stage").getBoundingClientRect(); return [o.left + (e.left + e.right) / 2, o.top + (e.staff.top + e.staff.bottom) / 2]; };

  tell("starts closed", !shown(panel));
  const room = desk.clientWidth;
  right(...spot(1)); tell("menu", $("askhere").textContent);
  $("askhere").click();
  tell("open with the switch off", shown(panel) + ", can type " + shown(box) + ", makes room " + (desk.clientWidth === room - panel.offsetWidth));
  panel.querySelector(".off button").click();
  tell("switched on", $("claude").getAttribute("aria-checked") + ", can type " + shown(box) + ", about " + tag.firstChild.textContent);

  await ask("What happens here?");
  tell("question", list.querySelector(".me").innerText.replace(/\n+/g, " / "));
  tell("answer", last());
  tell("parts", list.querySelectorAll(".it").length + ", links " + [...list.querySelectorAll(".bars")].map(b => b.textContent).join(", ") + ", bold " + list.querySelectorAll("b").length + ", items " + list.querySelectorAll("li").length);
  list.querySelectorAll(".bars")[list.querySelectorAll(".bars").length - 1].click();
  const { bars, notes } = Editor.selection(); tell("a link selects", bars.from + " to " + bars.to + " on " + bars.tracks.length + " tracks, drawn " + !!$("overlay").querySelector(".bar"));
  right(...spot(0)); tell("menu on the selection", $("askhere").textContent); closeMenu();
  Editor.select([{ track: 0, raw: tracks[0][0] }]); right(...spot(0)); tell("menu on a note", $("askhere").textContent); $("askhere").click();
  const before = JSON.stringify(tracks);
  press("Delete"); press("a"); tell("keys stay in the panel", JSON.stringify(tracks) === before);
  await ask("And this?"); tell("same conversation", last());

  box.value = "Go slowly"; press("Enter"); await until(() => last() === "This goes on"); panel.querySelector(".send").click();
  tell("stopped", idle()); await ask("Next?"); tell("after stopping", last());
  $("harmonybar").checked || $("harmonybar").click(); await until(() => document.querySelector(".harmony .chord"));
  document.querySelector(".harmony .chord").click(); [...document.querySelectorAll("#reading .option")].find(b => b.textContent.startsWith("Ask Claude")).click();
  await ask("Why this chord?"); tell("about a chord", last());

  await ask("too much"); tell("limit", last());
  await ask("signed out"); tell("signed out", last()); tell("question kept", box.value);
  await ask("old version"); tell("old", last());
  await ask("leave"); tell("left", last());
  await ask("Again?"); tell("starts over", last());
  box.value = "slowly"; press("Enter"); await until(() => last() === "This goes on"); $("claude").click();
  tell("switched off while answering", idle() + ", can type " + shown(box)); $("claude").click();
  panel.querySelector("header button").click(); tell("new conversation", last()); await ask("Hello?"); tell("knows nothing before", last());

  // A project without notes, then one without tracks.
  receive({ t: "track", i: 0, notes: [] }); receive({ t: "track", i: 1, notes: [] }); Editor.on && $("b-edit").click(); render();
  tell("no notes", !view + ", " + $("silent").querySelector("h2").textContent);
  panel.querySelector("[aria-label=Close]").click(); $("b-ask").click(); tell("opens", shown(box));
  desk.dispatchEvent(new MouseEvent("contextmenu", { clientX: 300, clientY: 400, button: 2, bubbles: true, cancelable: true })); right(300, 400);
  tell("menu on the empty page", $("menu").matches(":popover-open"));
  await ask("How do I begin?"); tell("asked", last());
  receive({ ...meta, tracks: [] }); await sleep(100);
  tell("no tracks", $("silent").querySelector("h2").textContent); await ask("And now?"); tell("asked", last());

  panel.querySelector("[aria-label=Close]").click(); tell("closed", !shown(panel) + ", room again " + (desk.clientWidth === room));
  tell("nothing went wrong", msg() === "");
  log("done"); post({ do: "quit" });
});
