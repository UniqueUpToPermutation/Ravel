// The board of ideas, and an idea over the score: kept, moved, found, laid, fitted, copied, taken off and deleted.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1] && pos);
  await sleep(300);
  const check = (name, ok, got) => log((ok ? "yes " : "NO  ") + name + (ok || got === undefined ? "" : ": " + JSON.stringify(got)));
  const q = s => [...document.querySelectorAll(s)], named = (box, text) => q(box + " button").find(b => b.textContent.startsWith(text)), press = (box, text) => { const b = named(box, text); if (b) b.click(); else log("NO BUTTON " + text); };
  // Adds something from the menu of the empty board, in the middle of it.
  const fresh = (id, dx = 0) => { const d = $("boarddesk"), r = d.getBoundingClientRect(), x = r.left + r.width * 0.6 + dx, y = r.top + r.height * 0.8; for (const [t, b] of [["mousedown", 2], ["mouseup", 0]]) d.dispatchEvent(new MouseEvent(t, { clientX: x, clientY: y, button: 2, buttons: b, bubbles: true })); if (!$("boardmenu").matches(":popover-open")) log("NO MENU"); $(id).click(); return [x - r.left + d.scrollLeft, y - r.top + d.scrollTop].map(Math.round); };
  const mouse = (type, to, x, y, more) => to.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button: 0, buttons: /up|click/.test(type) ? 0 : 1, bubbles: true, cancelable: true, ...more }));
  const inBar = k => { const s = Editor.lines()[0].staff, o = $("stage").getBoundingClientRect(); return [o.left + (k ? s.bars[k - 1] : s.left) + 12, o.top + s.bottom - 2]; };
  const music = i => tracks[i].map(n => n[0] + "-" + n[1] + "/" + n[2]).join(" "), before = music(0), names = () => q("#board .card h3").map(h => h.textContent).sort().join(", ");
  const disk = async () => { await sleep(150); return Transport.request({ do: "ideas", what: "load" }); };

  // The empty board, and keys that belong to the score.
  $("b-ideas").click(); await until(() => Ideas.loaded); await sleep(100);
  check("the board is empty at first", !$("noideas").hidden && !q("#board .card").length);
  key("n"); key("i"); check("the score's keys do nothing here", !Editor.on && !document.querySelector("dialog[open]"));
  key("Escape"); check("Escape goes back to the score", !Ideas.shown && $("room").offsetHeight > 0);

  // Keeping bars.
  $("b-keep").click(); check("nothing selected: says what to do", /^Select some bars/.test(msg()), msg());
  const staff = Editor.lines()[0].staff, click = k => { const [x, y] = inBar(k), to = $("stage"); mouse("mousedown", to, x, y); mouse("mouseup", to, x, y); mouse("click", to, x, y); };
  click(1); await sleep(100); $("b-keep").click(); await until(() => Ideas.all().length === 1);
  const one = Ideas.all()[0];
  log("kept: " + [one.name, one.length, one.key, one.meters, one.notes.map(n => n[0] + "-" + n[1] + "/" + n[2]).join(" ")].join(" | "));
  check("the score is as it was", music(0) === before);
  check("its notes are on the disk, and no track", (await disk()).ideas.length === 1);
  await Ideas.keepSelection(view.measures[0]);
  check("the menu keeps the bar it is on", Ideas.all().length === 2 && Ideas.all()[1].notes[0][0] === 0 && Ideas.all()[1].notes.length === tracks[0].filter(n => n[0] < 3840).length);
  key("Escape");

  // On the board.
  press("#said", "Show it"); await sleep(150); log("cards: " + names());
  const overlap = () => { const r = q("#board > *").map(e => e.getBoundingClientRect()); return r.some((a, i) => r.some((b, j) => i < j && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)); };
  check("they don't overlap", !overlap());
  const card = q("#board .card").find(c => c.dataset.id === one.id), r = card.getBoundingClientRect(), title = card.querySelector("h3");
  mouse("mousedown", title, r.left + 20, r.top + 20); mouse("mousemove", $("boarddesk"), r.left + 90, r.top + 260); mouse("mouseup", $("boarddesk"), r.left + 90, r.top + 260);
  const place = (await disk()).board.places[one.id]; check("dragging a card moves it, and it stays", place && Math.abs(card.getBoundingClientRect().left - r.left - 70) < 2 && place[0] === card.offsetLeft && place[1] === card.offsetTop, place);
  const at = fresh("addheading"); document.activeElement.textContent = "Slow movement"; document.activeElement.blur();
  fresh("addnote"); document.activeElement.textContent = ""; document.activeElement.blur();
  check("the heading is where the click was", Math.hypot((await disk()).board.texts[0].x - at[0], (await disk()).board.texts[0].y - at[1]) < 2 && !$("boardmenu").matches(":popover-open"), at);
  check("a heading stays, an empty note doesn't", (await disk()).board.texts.map(t => t.kind + " " + t.text).join() === "heading Slow movement");
  $("findidea").value = "bar 1"; $("findidea").dispatchEvent(new Event("input")); await sleep(50); log("found: " + names());
  $("findidea").value = ""; $("findidea").dispatchEvent(new Event("input"));
  q("#board .card").find(c => c.dataset.id === one.id).querySelector(".acts .main").click(); await sleep(150);
  await settle(); const input = document.querySelector("#ideabar input"); input.focus(); input.value = "Answer"; input.blur();
  check("an idea opens and takes a new name", q("#paper .abcjs-note").length > 0 && (await disk()).ideas.some(i => i.name === "Answer"));
  press("#ideabar", "‹"); await sleep(50); key("Delete"); await until(() => Ideas.all().length === 1); check("Delete puts it away", !Ideas.get(one.id) && !q("#idea:not([hidden])").length);
  press("#said", "Undo"); await until(() => Ideas.all().length === 2); check("and Undo brings it back", !!Ideas.get(one.id));
  $("b-score").click(); await sleep(150);

  // Over the score.
  const places = () => view.map.map(m => [m.voice, m.a, m.b].join()).join(" "), drawing = places(), heads = () => Editor._layout().length, had = heads();
  Laid.place(one.id); check("it asks for the bar", !$("where").hidden);
  let [x, y] = inBar(1); mouse("mousemove", $("stage"), x, y, { buttons: 0 }); check("and shows where it would lie", !$("aim").hidden);
  mouse("mousedown", $("stage"), x, y); mouse("mouseup", $("stage"), x, y); mouse("click", $("stage"), x, y); await settle(); await sleep(150);
  const spot = () => Settings.ideas().map(i => [i.at, i.shift, i.speed].join("/")).join(" ");
  log("laid: " + spot()); check("it is drawn", view.over && q("#lanes .lane").length === 1 && q("#paper .idea .abcjs-notehead").length > 0 && !$("laid").hidden);
  check("the score's own notes are all found as before", places() === drawing && heads() === had, [heads(), had]);
  check("a bar is still found under the pointer", Editor.measureAt(...inBar(1)).start === 3840);
  check("its project keeps only where it lies", JSON.stringify(Settings.ideas()) === JSON.stringify([{ id: one.id, at: 3840, shift: 0, speed: 1 }]), Settings.ideas());
  check("the board knows where it is", (await disk()).ideas.find(i => i.id === one.id).used[0].bar === 2);
  check("the project saved that", (await until(() => meta.settings && (meta.settings.ideas || []).length === 1)) && msg() === "", msg());
  const tops = () => { const s = Editor.lines()[0].staff, lane = document.querySelector(".lane").getBoundingClientRect(), o = $("stage").getBoundingClientRect(); return lane.bottom <= o.top + s.top + 2; };
  check("it lies above the staves", tops());
  const fills = q("#paper .idea path").map(e => getComputedStyle(e).fill); check("all of it is teal", new Set(fills).size === 1 && fills[0] === "rgb(11, 127, 134)", [...new Set(fills)]);

  // Key and speed.
  press("#laid", "Key and speed"); press("#laidmenu", "+ Octave"); await settle(); log("an octave up: " + spot() + " " + Laid.notesOf(Laid.list()[0]).map(n => n[2]));
  const speed = document.querySelector("#laidmenu select"); speed.value = "2"; speed.dispatchEvent(new Event("change")); await settle(); log("twice as fast: " + Laid.notesOf(Laid.list()[0]).map(n => n[0] + "-" + n[1]));
  press("#laidmenu", "In the score"); await settle(); key("Escape");

  // To an instrument, in one step.
  const line = music(1), speedless = document.querySelector("#laidmenu select"); speedless.value = "1"; speedless.dispatchEvent(new Event("change")); await settle();
  $("laidmenu").matches(":popover-open") && $("laidmenu").hidePopover(); press("#laid", "Copy to instrument"); log("offers: " + q("#laidmenu .rows .option").map(b => b.textContent).join(" | ").replace(/(replaces|empty)/g, ": $1"));
  press("#laidmenu .rows", "Line"); await settle(); await sleep(150); log("copied: " + music(1) + " " + msg());
  press("#said", "Undo"); await settle(); await sleep(150); check("and undone", music(1) === line && music(0) === before, music(1));

  // Dragged, refused where another lies, taken off.
  const tag = document.querySelector(".lane .tag"), t = tag.getBoundingClientRect(); [x, y] = inBar(0);
  mouse("mousedown", tag, t.left + 8, t.top + 8); mouse("mousemove", $("stage"), x, y); mouse("mouseup", $("stage"), x, y); await settle(); await sleep(100); log("dragged to bar 1: " + spot());
  Laid.lay(Ideas.all().find(i => i.id !== one.id).id, 0); check("two can't lie on each other", /already lies there/.test(msg()) && Settings.ideas().length === 1, msg()); Editor.message("");
  Laid.lay(Ideas.all().find(i => i.id !== one.id).id, 3840); await settle(); await sleep(100); check("but side by side", q("#lanes .lane").length === 2 && view.over.staves === 1, view.over.staves);
  $("pages").click(); await sleep(250); check("pages show only the score", !view.over && !q("#lanes .lane").length && !q("#paper .idea").length);
  $("panorama").click(); await sleep(250); check("and panorama shows them again", q("#lanes .lane").length === 2);
  q(".lane .tag")[0].click(); key("Delete"); await settle(); check("Delete takes one off, not its notes", Settings.ideas().length === 1 && Ideas.all().length === 2 && music(0) === before);
  q(".lane .tag")[0].click(); $("laid").lastChild.click(); await settle(); await sleep(100); check("nothing is left over the score", !view.over && !Settings.ideas().length && places() === drawing);

  // A take that was sung, with its sound.
  const sound = Float32Array.from({ length: 1600 }, (_, k) => Math.sin(k / 6) / 2), S = Editor._state;
  $("b-edit").click(); await sleep(100); S.caret = { voice: 0, t: 3840 }; S.layer = 0;
  Listen.check({ spot: Editor.spotForTake(), perSecond: 960, offset: 0, late: 0 }, [[59, 0], [60, 1], [62, 2]].map(([pitch, t]) => ({ start: t, end: t + 0.9, pitch, sure: 0.9 })), { sound, rate: 16000 });
  press("#take", "Keep as idea"); await until(() => Ideas.all().length === 3 && !Editor.drafting);
  const sung = Ideas.all()[2]; log("sung: " + [sung.name, sung.source, sung.bpm, sung.meters, sung.notes.map(n => n[0] + "-" + n[1] + "/" + n[2]).join(" "), JSON.stringify(sung.recording)].join(" | "));
  check("the score is as it was before the take", music(0) === before);
  const wav = await (await fetch("/recording/" + sung.id)).arrayBuffer(); check("its recording is kept beside it", wav.byteLength === 44 + 3200, wav.byteLength);
  Ideas.open(true, sung.id); press("#ideabar", "Delete the recording"); await sleep(200);
  check("and can be deleted alone", !(await disk()).ideas.find(i => i.id === sung.id).recording && (await fetch("/recording/" + sung.id)).status === 404 && Ideas.all().length === 3);
  Ideas.open(false);
  check("nothing went wrong", msg() === "", msg());
  post({ do: "quit" });
});
