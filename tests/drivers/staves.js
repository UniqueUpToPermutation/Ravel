// The harmony staves: lined up, what they show, selecting in both places, and kept with the project.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1]);
  await sleep(300);
  const check = (name, ok) => log((ok ? "yes " : "NO  ") + name), q = s => [...document.querySelectorAll(s)];
  const set = async (id, v) => { const e = $(id); e[Settings.field(id)] = v; e.dispatchEvent(new Event("change")); await settle(); await sleep(200); };
  const drawn = () => Staves.heads.length > 0;
  check("off at first", $("staves").hidden && !drawn());
  // Chords under a melody with a passing tone, a suspension and a leap away.
  const hear = receive, note = (p, a, b) => [a * 960, b * 960, p, "", [], 1, null, null, null, null];
  const chord = (a, ...ps) => ps.map(p => note(p, a, a + 4));
  const melody = [[76, 0, 1], [77, 1, 2], [79, 2, 4], [77, 4, 8], [77, 8, 9], [76, 9, 12], [74, 12, 13], [76, 13, 14], [71, 14, 16], [72, 16, 20]].map(n => note(...n));
  const give = () => { hear({ t: "track", i: 0, notes: melody }); hear({ t: "track", i: 1, notes: [...chord(0, 48, 55, 64), ...chord(4, 41, 57, 60), ...chord(8, 48, 55, 64), ...chord(12, 43, 59, 62), ...chord(16, 48, 55, 64)] }); };
  receive = m => { if (m.t !== "track") hear(m); }; // these notes are only on the page
  Editor._state.on || $("b-edit").click(); await settle(); // so that selecting works later
  give();
  key("h"); await settle(); await until(drawn); give(); await sleep(400);
  const r = () => Staves.reduced.dissonances.map(d => d.t / 960 + " " + d.p + " " + d.kind + (d.resolved ? " " + d.ways[0].p : "")).join(", ");
  log(r());
  check("staves shown", !$("staves").hidden && $("harmony").hidden);
  check("each dissonance is drawn", q("#staves .head.odd").length === Staves.reduced.dissonances.length);
  check("an arrow for each that resolves", q("#staves .tip").length === Staves.reduced.dissonances.filter(d => d.resolved).length);
  const origin = () => $("stage").getBoundingClientRect().left, mid = e => { const b = e.querySelector("use:last-of-type").getBoundingClientRect(); return (b.left + b.right) / 2; };
  const at = (t, p) => Staves.heads.find(h => h.h.t === t * 960 && h.h.p === p);
  const lined = () => Math.abs(mid(at(1, 77).e) - origin() - Editor.place(960).x) < 2;
  check("lined up", lined());
  desk.scrollLeft = around.x + 150; await sleep(150); check("lined up after moving", lined()); desk.scrollLeft = around.x; await sleep(100);
  const drawing = ".staves .head use, .staves .tip, .staves .brace, .swatch";
  check("steady while zooming", await steady("1.4", drawing) && await steady("0.8", drawing) && await steady("0.4", drawing) && lined());
  zoomTo("fit", 0, 0, false); await sleep(200);
  // No arrow touches a note.
  const clear = q("#staves .tip").every(t => { const a = t.getBoundingClientRect(); return q("#staves .head use").every(u => { const b = u.getBoundingClientRect(); return a.right <= b.left + 1 || a.left >= b.right - 1 || a.bottom <= b.top + 1 || a.top >= b.bottom - 1; }); });
  check("arrows are clear of the notes", clear);
  const click = e => e.querySelector(".touch").dispatchEvent(new MouseEvent("click", { bubbles: true }));
  click(at(1, 77).e); await sleep(200);
  check("selected in the score", Editor.selected().length === 1 && Editor.selected()[0].sel[0][0] === 960 && q("#paper .chosen").length > 0);
  check("and in the staves", at(1, 77).e.classList.contains("chosen"));
  log($("dissonance").textContent); $("dissonance").hidePopover();
  // The dominant seventh: the tritone is in color, with a bracket and two arrows.
  tracks[1].filter(n => n[0] === 12 * 960).forEach(n => { if (n[2] === 62) n[2] = 65; }); render(); await sleep(400);
  const pair = [59, 65].map(p => at(12, p));
  check("a tritone in the chord", q("#staves .clash").length === 1 && pair.every(h => h && h.e.classList.contains("odd") && h.h.inside));
  click(pair[0].e); await sleep(200); log($("dissonance").textContent); $("dissonance").hidePopover();
  // Each staff has a swatch in the color of its notes here, and a note of two instruments has both colors.
  const fills = e => e.querySelector("use").getAttribute("fill"), shades = q("#stage .swatch").map(e => getComputedStyle(e).backgroundColor);
  check("a swatch by each staff", shades.length === view.voices.length && new Set(shades).size === 2);
  const hex = s => "rgb(" + [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16)).join(", ") + ")";
  check("in the color of its notes", view.voices.every((v, i) => Staves.heads.filter(h => h.h.of.length && h.h.of.every(o => o.track === v.tracks[0])).every(h => hex(fills(h.e)) === shades[i])));
  const mixed = tracks[0].find(n => n[0] === 0); mixed[2] = 64; render(); await sleep(400);
  check("both colors for both", fills(at(0, 64).e).startsWith("url(#mix-") && q(fills(at(0, 64).e).slice(4, -1) + " stop").length === 4); mixed[2] = 76;
  // Notes with the same dissonance before it resolves share one arrow.
  tracks[0].push(note(66, 0, 3)); tracks[1].push(note(66, 1, 3), note(67, 3, 4)); for (const i of [0, 1]) tracks[i].sort((a, b) => a[0] - b[0]); render(); await sleep(400);
  check("one arrow for both", [0, 1].map(t => at(t, 66).h.arrows.length).join() === "0,1");
  check("drawn as reduced", q("#staves .tip").length === Staves.reduced.dissonances.reduce((n, d) => n + d.arrows.length, 0));
  give(); await sleep(300);
  const few = Staves.heads.length; await set("everynote", true); give(); await sleep(300); check("every note adds more", Staves.heads.length > few);
  await set("resolutions", false); check("no arrows", !q("#staves .tip").length);
  await set("dissonances", false); check("no dissonances", !q("#staves .odd, #staves .clash").length);
  await set("resolutions", true); await set("dissonances", true); await set("everynote", false);
  $("choosetracks").click(); $("harmonytracks").querySelectorAll("input")[0].click(); $("harmonytracks").hidePopover(); await settle(); await until(() => meta.tracks[0].settings && meta.tracks[0].settings.apart);
  check("a track left out", Staves.heads.every(h => h.h.of.every(o => o.track !== 0)));
  $("choosetracks").click(); $("harmonytracks").querySelectorAll("input")[0].click(); $("harmonytracks").hidePopover(); await settle(); await until(() => !meta.tracks[0].settings.apart);
  check("kept in the project", meta.settings.show.staves === true);
  // In pages each line has its own, clear of the notes below.
  $("pages").click(); await sleep(400); await set("harmonybar", true); await until(() => q("#stage .harmony").length);
  const strips = q("#stage .staves"), lines = q("#paper .abcjs-staff-wrapper").map(g => g.getBoundingClientRect());
  check("one for each line", strips.length === lines.length && $("staves").hidden);
  check("between the numerals and the notes", strips.every((s, i) => { const b = s.getBoundingClientRect(); return b.bottom <= lines[i].top + 2 && Math.max(...[...q("#stage .harmony")[i].querySelectorAll(".chord")].map(c => c.getBoundingClientRect().bottom)) <= b.top + 4; }));
  check("steady while zooming pages", await steady("1.3", drawing + ", .harmony .chord") && await steady("0.6", drawing + ", .harmony .chord"));
  delete localStorage.pageZoom; $("panorama").click(); await sleep(200);
  await set("harmonybar", false); key("h"); await settle(); await sleep(200);
  check("off again", $("staves").hidden && !drawn() && !q(".swatch").length);
  receive = hear;
  post({ do: "quit" });
});
