// Folders on the board of ideas: made, named, filled by dragging and by menu, opened, searched, deleted, and used by Claude.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1] && pos);
  await sleep(300);
  const check = (name, ok, got) => log((ok ? "yes " : "NO  ") + name + (ok || got === undefined ? "" : ": " + JSON.stringify(got)));
  const q = s => [...document.querySelectorAll(s)], press = (box, text) => { const b = q(box + " button").find(b => b.textContent.startsWith(text)); if (b) b.click(); else log("NO BUTTON " + text); };
  // Adds something from the menu of the empty board, in the middle of it.
  const fresh = (id, dx = 0) => { const d = $("boarddesk"), r = d.getBoundingClientRect(), x = r.left + r.width * 0.6 + dx, y = r.top + r.height * 0.8; for (const [t, b] of [["mousedown", 2], ["mouseup", 0]]) d.dispatchEvent(new MouseEvent(t, { clientX: x, clientY: y, button: 2, buttons: b, bubbles: true })); if (!$("boardmenu").matches(":popover-open")) log("NO MENU"); $(id).click(); return [x - r.left + d.scrollLeft, y - r.top + d.scrollTop].map(Math.round); };
  const mouse = (type, to, x, y) => to.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button: 0, buttons: /up/.test(type) ? 0 : 1, bubbles: true, cancelable: true }));
  const disk = async () => { await sleep(150); return (await Transport.request({ do: "ideas", what: "load" })).board; };
  const seen = () => q("#board > *").map(e => e.querySelector("h3")?.textContent ?? e.textContent).sort().join(", "), path = () => $("boardpath").hidden ? "" : [...$("boardpath").children].map(e => e.textContent).join(" ");
  const cardOf = name => q("#board .card").find(c => c.querySelector("h3").textContent === name);
  const type = text => { document.activeElement.textContent = text; document.activeElement.blur(); };
  const drag = async (from, to) => {
    const a = (from.querySelector("h3") || from).getBoundingClientRect(), b = to.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + 12;
    mouse("mousedown", from.querySelector("h3") || from, a.left + 5, a.top + 5); mouse("mousemove", $("boarddesk"), a.left + 30, a.top + 30); mouse("mousemove", $("boarddesk"), x, y);
    const aimed = to.classList.contains("aimed"); mouse("mouseup", $("boarddesk"), x, y); await sleep(100); return aimed;
  };
  const find = async words => { $("findidea").value = words; $("findidea").dispatchEvent(new Event("input")); await sleep(50); };
  let text = ""; const send = Transport.answer; Transport.answer = (id, ok, t) => text = (ok ? "" : "error: ") + t;
  const show = async (tool, args) => { await Claude.answer({ id: 0, tool, args }); await sleep(50); log(`\n> ${tool} ${JSON.stringify(args)}\n${text}`.replace(/ on \d{4}-\d\d-\d\d/g, "").replace(/, at \d+, \d+/g, "")); };

  $("b-ideas").click(); await until(() => Ideas.loaded); Ideas.open(false);
  for (const k of [0, 1]) await Ideas.keepSelection(view.measures[k]);
  Ideas.all().forEach((i, k) => Ideas.rename(i.id, ["Opening", "Answer"][k]));
  Ideas.open(true); await sleep(150); const names = Ideas.all().map(i => i.name); log("ideas: " + seen());

  fresh("addfolder"); check("a new folder asks for its name", document.activeElement.isContentEditable); type("Quartet"); await sleep(50);
  fresh("addfolder", 290); type("Songs"); await sleep(50); log("with folders: " + seen());
  check("dragging over a folder lights it up", await drag(cardOf(names[0]), cardOf("Quartet"))); log("after: " + seen() + " | " + $("said").textContent);
  check("it is saved", Object.keys((await disk()).homes).length === 1 && (await disk()).folders.length === 2);
  press("#said", "Undo"); await sleep(50); check("Undo takes it out", !!cardOf(names[0]));
  await drag(cardOf(names[0]), cardOf("Quartet"));
  cardOf(names[1]).focus(); cardOf(names[1]).querySelector(".acts button:nth-child(4)").click(); log("menu: " + q("#foldermenu button").map(b => b.textContent + (b.disabled ? " (here)" : "")).join(", "));
  press("#foldermenu", "Quartet"); await sleep(50); log(cardOf("Quartet").querySelector(".meta").textContent);
  await drag(cardOf("Songs"), cardOf("Quartet")); log("top: " + seen());

  cardOf("Quartet").focus(); key("Enter"); await sleep(100); log("inside: " + seen() + " | " + path());
  fresh("addnote"); type("Try mutes"); await sleep(50); check("a note stays in its folder", (await disk()).texts[0].in === (await disk()).folders[0].id);
  cardOf("Songs").dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); await sleep(50); log("deeper: " + path() + " | " + $("noideas").querySelector("h2").textContent);
  await Ideas.keepSelection(view.measures[0]); await sleep(50); check("what is kept here stays here", q("#board .card").length === 1);
  key("Escape"); key("Escape"); await sleep(50); check("Escape goes up", path() === "All ideas › Quartet", path());
  check("dragging onto the way back", await drag(cardOf(names[0]), $("boardpath").querySelector("button"))); log("inside: " + seen());
  key("Escape"); await sleep(50); log("top: " + seen());
  const places = JSON.stringify((await disk()).places); await find("n"); log("found everywhere: " + seen()); check("with their folders", /· Quartet/.test(cardOf(names[1]).textContent)); check("searching moves nothing", JSON.stringify((await disk()).places) === places); await find("");
  Ideas.open(true, Ideas.all().find(i => i.name === names[1]).id); await settle(); document.querySelector("#ideabar button").click(); await sleep(50); check("an open idea goes back to its folder", path() === "All ideas › Quartet"); key("Escape"); if (path()) key("Escape"); await sleep(50);
  cardOf("Quartet").focus(); key("Delete"); await sleep(50); log("folder deleted: " + seen() + " | " + $("said").textContent); check("no idea is lost", Ideas.all().length === 3);
  press("#said", "Undo"); await sleep(50); log("back: " + seen());

  $("claude").click();
  await show("look_at_ideas", {});
  await show("arrange_folders", { add: [{ name: "Finale", in: "Quartet" }], rename: [{ folder: "Songs", name: "Lieder" }], move: [{ idea: names[0], to: "Quartet › Finale" }, { folder: "Lieder", to: "top" }, { number: 1, to: "top" }] });
  await show("show_ideas", { folder: "Finale" }); check("the user sees it", path() === "All ideas › Quartet › Finale", path());
  await show("show_ideas", {}); check("the whole board", path() === "", path());
  await show("take_back", {}); await sleep(50); log("undone: " + Ideas.shelves.all().map(f => f.name).join(", "));
  for (const args of [{}, { move: [{ folder: "Quartet", to: "Songs" }] }, { add: [{ name: "X" }], remove: ["Nowhere"] }, { rename: [{ folder: "top", name: "X" }] }]) await show("arrange_folders", args);
  check("a refused change leaves nothing behind", Ideas.shelves.all().length === 2);
  await show("arrange_folders", { remove: ["Quartet"] });
  check("nothing went wrong", msg() === "", msg()); log("done"); $("claude").click(); Transport.answer = send; post({ do: "quit" });
});
