// The harmony bar: shown or not, lined up with the score, corrected and kept.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1]);
  await sleep(300);
  const check = (name, ok) => log((ok ? "yes " : "NO  ") + name);
  const set = (id, v) => { const e = $(id); e[Settings.field(id)] = v; e.dispatchEvent(new Event("change")); };
  const words = () => Numerals.found.chords.map(c => c.silent ? "-" : c.root === null ? "?" : c.numeral.base + c.numeral.figure + (c.numeral.of ? "/" + c.numeral.of : "") + (c.chosen ? "*" : "") + (c.stale ? "!" : "")).join(" ");
  const blocks = () => [...document.querySelectorAll(".harmony .chord")], settled = async f => { await settle(); return until(f, 5000); };
  check("off at first", $("harmony").hidden && !blocks().length);
  const before = JSON.stringify(tracks);
  const sketch = text => text.split("|").flatMap((c, i) => c.trim().split(" ").map(p => [i * 1920, i * 1920 + 1920, +p, "", [], 1, null, null, null, null]));
  const real = tracks[1], hear = receive;
  give = (i, notes) => hear({ t: "track", i, notes });
  receive = m => { if (m.t !== "track") hear(m); }; // these notes are only on the page
  const violin = tracks[0]; give(0, []);
  give(1, sketch("48 55 64 72|45 57 60 64|41 57 60 65|43 53 59 62|48 55 64 72|48 55 64 72|50 54 60 69|43 55 59 62|43 53 59 62|48 55 64 72"));
  set("harmonybar", true);
  await until(() => Numerals.found && Numerals.found.chords.length > 2);
  log(words());
  check("bar shown", !$("harmony").hidden && blocks().length === Numerals.found.chords.length);
  const lined = () => blocks().every(b => { const c = Numerals.found.chords[b.dataset.i], x = $("stage").getBoundingClientRect().left + Editor.place(c.from).x; return Math.abs(b.getBoundingClientRect().left - x) < 12; });
  check("lined up", lined());
  desk.scrollLeft = around.x + 200; await sleep(150); check("lined up after moving", lined()); desk.scrollLeft = around.x;
  check("steady while zooming", await steady("1.4", ".harmony .chord, .harmony .numeral") && await steady("0.5", ".harmony .chord, .harmony .numeral") && lined());
  zoomTo("fit", 0, 0, false); await sleep(200);
  check("kept in the project", await settled(() => meta.settings && meta.settings.show && meta.settings.show.harmony));

  // Clicking a chord colors its music, in the staves below too, until a click in the score.
  set("staveson", true); await sleep(200);
  const tints = () => [...document.querySelectorAll(".tint")], press = e => e.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  const covered = () => { const b = document.querySelector(".harmony .picked").getBoundingClientRect(); return tints().every(t => { const r = t.getBoundingClientRect(); return Math.abs(r.left - b.left) < 1 && Math.abs(r.width - b.width) < 1 && r.height > 40; }); };
  blocks()[2].click(); await sleep(100);
  log("colored " + tints().map(t => t.className + " in " + t.parentNode.id).join(", "));
  check("as wide as the chord", covered() && getComputedStyle(tints()[0]).backgroundColor === getComputedStyle(document.querySelector("main .tint")).backgroundColor);
  press($("paper")); Numerals.close(); await sleep(50); check("stays when the menu closes", tints().length === 2);
  check("steady with colors while zooming", await steady("1.2", ".tint") && covered());
  zoomTo("fit", 0, 0, false); await sleep(200); check("still there", tints().length === 2 && covered());
  press($("paper")); check("gone after a click in the score", !tints().length && !document.querySelector(".picked"));
  set("staveson", false); await sleep(150);

  // Choose another reading for the second chord.
  blocks()[1].click(); await sleep(100);
  log("menu " + $("reading").querySelector("h3").textContent + ", " + [...$("reading").querySelectorAll(".option")].filter(b => !b.textContent.startsWith("Ask Claude")).length + " readings");
  const [root, kind] = $("reading").querySelectorAll("div.row select"); root.value = 0; kind.value = "major";
  $("reading").querySelector("div.row button").click();
  check("menu closes", !$("reading").matches(":popover-open"));
  check("choice is kept", await settled(() => meta.settings.readings && meta.settings.readings.length === 1));
  await until(() => Numerals.found.chords.some(c => c.chosen)); log(words());
  give(1, tracks[1].map(n => n[0] === 1920 && n[2] === 45 ? [n[0], n[1], 50, ...n.slice(3)] : n));
  await until(() => Numerals.found.chords.some(c => c.stale)); log(words());
  blocks().find(b => b.classList.contains("stale")).click(); await sleep(50);
  [...$("reading").querySelectorAll(".option")].pop().click();
  check("choice is dropped", await settled(() => !meta.settings.readings));
  blocks()[0].click(); await sleep(50);
  const key = $("reading").querySelector("label select"); key.value = "9 minor"; key.dispatchEvent(new Event("change"));
  await settled(() => meta.settings.readings); await until(() => Numerals.found.keys[0].mode === "minor"); log("in A minor " + words());
  blocks()[0].click(); await sleep(50);
  const modes = $("reading").querySelector("label select"); modes.value = "9 dorian"; modes.dispatchEvent(new Event("change"));
  await settled(() => meta.settings.readings?.[0].mode === "dorian"); await until(() => Numerals.found.keys[0].mode === "dorian"); log("in " + document.querySelector(".harmony .key").textContent + " " + words());
  blocks()[0].click(); await sleep(50);
  const auto = $("reading").querySelector("label select"); auto.value = "auto"; auto.dispatchEvent(new Event("change"));
  await settled(() => !meta.settings.readings);

  // Each line of a page has its strip, clear of the notes.
  $("pages").click(); await sleep(300);
  const strips = [...document.querySelectorAll("#stage .harmony")], tops = [...$("paper").querySelectorAll(".abcjs-staff-wrapper")].map(g => g.getBoundingClientRect());
  check("a strip for each line", strips.length === tops.length && $("harmony").hidden);
  check("clear of the notes", strips.every((s, i) => Math.max(...[...s.children].map(c => c.getBoundingClientRect().bottom)) <= tops[i].top + 1));
  blocks()[1].click(); Numerals.close();
  const own = tints().map(t => t.getBoundingClientRect()), staff = $("paper").querySelector(".abcjs-staff").getBoundingClientRect();
  check("colored on its line", own.length === 1 && own[0].top < staff.top && own[0].bottom > staff.bottom);
  document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); check("gone after Escape", !tints().length);
  $("panorama").click(); await sleep(200);
  set("harmonybar", false); await sleep(150);
  check("off again", $("harmony").hidden && !blocks().length);
  give(0, violin); give(1, real);
  check("the notes are as they were", JSON.stringify(tracks) === before);
  receive = hear;
  post({ do: "quit" });
});
