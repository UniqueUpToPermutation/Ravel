// Two voices of the first violins share a staff, and every edit reaches the right track.
onunhandledrejection = e => log("JSERR " + (e.reason.stack || e.reason));
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1] && pos); await sleep(300);
  const S = Editor._state, cmd = { metaKey: true }, digit = (k, o) => key(k, { code: "Digit" + k, ...o });
  const names = (...list) => { list.forEach((n, i) => meta.tracks[i].name = n); render(); };
  const abc = () => view.abc.split("\n").filter(x => /^(%%score|\[V)/.test(x)).map(x => x.split(" | ").slice(0, 3).join(" | ")).join("  ");
  const both = l => log(l + ": " + [0, 1].map(i => tracks[i].map(n => n[0] + "/" + n[2] + (n[9] ? "v" + n[9] : "") + (n[4].length ? "(" + n[4].join("+") + ")" : "") + (n[6] === null ? "" : "@" + n[6])).join(" ")).join(" || ") + " msg=" + msg());
  const sel = () => [{ track: S.track, sel: S.sel }, ...S.others].filter(p => p.sel.length).map(p => p.track + ":" + p.sel.map(n => n[0] + "/" + n[2])).join(" + ") + " voice " + (S.layer + 1);
  const click = (t, p, more = {}) => { const e = Editor._layout().find(e => e.a === t && e.notes.some(n => n.p === p)), r = $("stage").getBoundingClientRect(), s = Score.spell(p, view.key);
    $("stage").dispatchEvent(new MouseEvent("click", { clientX: r.left + (e.left + e.right) / 2, bubbles: true, ...more,
      clientY: r.top + e.staff.bottom - (s.octave * 7 + "CDEFGAB".indexOf(s.letter) - 30) * (e.staff.bottom - e.staff.top) / 8 })); return sel(); };
  const clickBar = (k, more = {}) => { const s = Editor._layout()[0].staff, r = $("stage").getBoundingClientRect();
    $("stage").dispatchEvent(new MouseEvent("click", { clientX: r.left + (k ? s.bars[k - 1] + 4 : s.bars[0] - 10), clientY: r.top + s.bottom - 2, bubbles: true, ...more })); return sel(); };

  const staves = () => view.voices.map(v => v.clef + " " + v.data.slots.map(k => "voice " + (k + 1)).join("+")).join("; ");
  log("different instruments: " + view.voices.length + " staves");
  names("Violin 1", "Violin 1.2"); log("voices of one part: " + view.voices.map(v => v.name + " tracks " + v.tracks) + " " + abc());
  $("combine").checked = false; $("combine").dispatchEvent(new Event("change")); await settle(); names("Violin 1", "Violin 1.2"); log("switched off: " + view.voices.map(v => v.name));
  $("combine").checked = true; $("combine").dispatchEvent(new Event("change")); await settle(); await sleep(200); names("Violin 1", "Violin 1.2");

  // Voice 2 is the second track, 3 and 4 the second voices.
  $("b-edit").click(); await sleep(150); clickBar(0); key("n"); digit("2", { altKey: true }); digit("5"); for (const k of "cdef") key(k); key("Escape"); await settle(); both("written in voice 2");
  log("  " + abc());
  clickBar(1); key("n"); digit("4", { altKey: true }); digit("6"); key("e"); key("g"); key("Escape"); await settle(); both("voice 4"); key("z", cmd); key("z", cmd); await settle();
  clickBar(1); key("n"); digit("3", { altKey: true }); digit("7"); key("e"); key("Escape"); await settle(); both("voice 3"); key("z", cmd); await settle(); both("undone");

  // Selecting and editing.
  const low = tracks[1][0][2];
  log("first track " + click(0, 67) + ", second track " + click(0, low) + ", added " + click(960, 69, cmd) + ", taken away " + click(960, 69, cmd));
  log("bar " + clickBar(0) + " boxes " + document.querySelectorAll("#paper .abcjs-notehead.chosen").length + "," + document.querySelectorAll("#paper .abcjs-notehead.chosen.second").length);
  key("ArrowUp", cmd); await settle(); both("bar up an octave"); key("z", cmd); await settle(); both("undone");
  click(0, low); $("b-arttenuto").click(); $("b-dynp").click(); await settle(); both("second track marked"); key("z", cmd); key("z", cmd); await settle();
  click(0, low); key("Delete"); await settle(); both("its first note deleted"); key("z", cmd); await settle();
  click(0, 67); digit("6"); await settle(); both("first track lengthened"); key("z", cmd); await settle();

  // Moving notes between voices moves them between tracks, and back.
  click(1920, 71); digit("2", { altKey: true }); await settle(); both("moved to voice 2"); log("  selected " + sel()); key("z", cmd); await settle(); both("undone");
  clickBar(0); digit("1", { altKey: true }); await settle(); both("bar to voice 1"); key("z", cmd); await settle(); both("undone");

  // What both play at once is written once, and deleted from both.
  clickBar(0); $("b-artpizzicato").disabled = false; $("b-artpizzicato").click(); await settle(); $("b-dynf").click(); await settle(); log("shared: " + abc());
  const mark = (kind, label) => { const m = Editor._marks().find(m => m.sign.kind === kind && m.sign.label === label), r = $("stage").getBoundingClientRect();
    $("stage").dispatchEvent(new MouseEvent("click", { clientX: r.left + (m.box.left + m.box.right) / 2, clientY: r.top + (m.box.top + m.box.bottom) / 2, bubbles: true })); };
  mark("text", "pizz."); key("Delete"); await settle(); both("pizz. deleted"); key("z", cmd); await settle();
  mark("dynamic", "f"); $("b-dynmp").click(); await settle(); both("f changed to mp"); key("z", cmd); key("z", cmd); key("z", cmd); await settle(); both("all undone");

  // The same note in both tracks: clicking again takes the other one.
  Transport.edit = async () => ({ ok: true, errors: [], tracks: [] });
  const n = (a, b, p, v = null, d = null) => [a * 960, b * 960, p, "", [], 1, d, null, null, v];
  const load = async (a, b) => { await settle(); tracks[0] = a; tracks[1] = b; S.sel = []; S.others = []; render(); await sleep(150); };
  await load([n(0, 4, 71)], [n(0, 4, 71)]); log("unison " + click(0, 71) + ", again " + click(0, 71) + ", again " + click(0, 71));
  digit("2", { altKey: true }); log("no room: msg=" + msg());
  await load([n(0, 2, 76), n(2, 4, 74), n(0, 4, 69, 2)], [n(0, 1, 64), n(1, 4, 62), n(0, 4, 57, 2)]); log("four voices: " + abc());
  log("staves: " + staves()); log("each: " + [76, 64, 69, 57].map(p => click(0, p)).join(", ")); key("ArrowRight"); log("next: " + sel());
  // Writing a third voice opens a second staff and goes on there; it closes again when undone.
  await load([n(0, 4, 76)], [n(0, 4, 64)]); click(0, 76); key("n"); digit("3", { altKey: true }); digit("5"); key("a"); key("g");
  log("third voice: " + staves() + " caret on staff " + (S.caret.voice + 1) + " at " + S.caret.t + " " + abc()); key("Escape");
  key("z", cmd); key("z", cmd); log("undone: " + staves());
  await load([n(0, 4, 60), n(0, 4, 50, 2)], [n(0, 4, 76), n(0, 4, 72, 2)]); log("spread: " + staves());
  await load([n(0, 4, 79), n(0, 4, 50, 2)], [n(0, 4, 76), n(0, 4, 62, 2)]); log("still while editing: " + staves()); $("b-edit").click(); await sleep(100); log("by pitch: " + staves()); $("b-edit").click(); await sleep(100);
  await load([n(0, 1, 76), n(1, 4, 74)], [[0, 320, 60, "", [], 1, null, null, null, null], [320, 640, 62, "", [], 1, null, null, null, null], [640, 960, 64, "", [], 1, null, null, null, null], n(1, 4, 60)]); log("triplets in one only: " + abc());
  await load([n(0, 1, 76, null, .2), n(1, 2, 74, null, .4), n(2, 3, 76, null, .6), n(3, 4, 74, null, .8)], [n(0, 1, 60, null, .8), n(1, 2, 62, null, .6), n(2, 3, 60, null, .4), n(3, 4, 62, null, .2)]);
  const staff = Editor._layout()[0].staff; log("hairpins: " + Editor._marks().filter(m => m.sign.kind === "hairpin").map(m => m.sign.label + (m.box.bottom < staff.top ? " above" : m.box.top > staff.bottom ? " below" : " ON THE STAFF")).join(", ") +
    "; dynamics: " + Editor._marks().filter(m => m.sign.kind === "dynamic").map(m => m.sign.label + (m.box.bottom < staff.top ? " above" : " below")).join(", "));
  $("b-edit").click(); names("Horn 1", "Horn 2"); await load([n(0, 4, 67), n(0, 4, 60)], [n(0, 4, 55), n(0, 4, 48)]); log("four horns in two tracks: " + view.voices.map(v => v.clef + " " + v.notes.map(q => q.p + "/" + (q.layer + 1))).join("; "));
  // Winds: adding to a note gives another player, and a third opens a second staff.
  names("Trumpet", "Cornet"); await load([n(0, 4, 72)], []); $("b-edit").click(); await sleep(150);
  click(0, 72); key("n"); S.caret.t = 3840; digit("7"); key("c"); key("E", { shiftKey: true }); log("trumpet with a note added: " + staves() + " " + abc());
  digit("3", { altKey: true }); S.caret.t = 3840; key("g"); log("third voice: " + staves() + " " + abc() + " msg=" + msg()); key("Escape");
  key("Escape"); const third = tracks[0].find(x => x[9] === 3); click(3840, third[2]); log("clicked it: " + sel()); key("Delete"); log("deleted: " + staves());
  post({ do: "quit" });
});
