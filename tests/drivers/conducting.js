// Claude does what else the user can do: instruments, playback, showing bars, and undoing.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1] && pos);
  const strip = $("strip"), [, play, back, keep] = strip.querySelectorAll("button"), pause = async () => { await settle(); await sleep(150); };
  let said = null;
  Transport.answer = (id, ok, text) => said = (ok ? "" : "error: ") + text;
  const call = async (tool, args = {}) => { said = null; await Claude.answer({ id: 1, tool, args }); await pause(); return said; };
  const show = async (tool, args) => log(`\n> ${tool} ${JSON.stringify(args || {})}\n${await call(tool, args)}`);
  const names = () => meta.tracks.map(t => t.name).join(", "), state = () => log(`  [${names()}] strip: ${strip.hidden ? "hidden" : strip.querySelector(".what").textContent}, play button ${play.hidden ? "hidden" : "there"}, steps ${JSON.stringify(Editor.steps())}`);
  const undo = async () => { $("b-undo").click(); await pause(); }, redo = async () => { $("b-redo").click(); await pause(); };
  $("claude").click();
  const violin = JSON.stringify(tracks[0]);

  await show("remove_instruments", { tracks: [1] });
  await call("look_at_piece");
  await show("add_instruments", { names: ["Flute", "Violin", "Cello"] }); state();
  await call("write_music", { title: "wrote a flute note", bars: [{ track: meta.tracks.findIndex(t => t.name === "Flute") + 1, bar: 1, notes: "1 C5 4" }] }); state();
  await show("take_back"); state();
  await show("take_back"); state();
  log("the violin is as it was " + (JSON.stringify(tracks[0]) === violin));
  await redo(); await redo(); await redo(); state(); back.click(); await pause(); state();

  await call("look_at_piece");
  await show("rename_instrument", { track: 2, name: "Oboe" }); state(); await undo(); state(); await redo(); state();
  await call("look_at_piece");
  await show("remove_instruments", { tracks: [1] }); state(); back.click(); await pause(); state();
  log("its notes are back " + (JSON.stringify(Object.values(tracks).find(n => n.length)) === violin));
  await call("look_at_piece");
  await show("remove_instruments", { tracks: [1, 2] }); await show("add_instruments", { names: [] }); await show("rename_instrument", { track: 9, name: "Oboe" });
  await show("keep_changes"); state(); await show("keep_changes");

  // Something the user did since stays.
  await show("add_instruments", { names: ["Flute"] });
  const flute = meta.tracks.findIndex(t => t.name === "Flute"), old = meta.tracks.findIndex((t, i) => tracks[i].length);
  Editor.select([{ track: old, raw: tracks[old][0] }]); key("ArrowUp"); await pause();
  const mine = JSON.stringify(tracks[old]);
  await show("take_back"); state(); log("the user's edit stays " + (JSON.stringify(tracks[meta.tracks.findIndex((t, i) => tracks[i].length)]) === mine));
  await undo(); await undo(); state();

  await show("play", { bar: 2, quarter: 3 }); log("plays from bar 2 " + (pos.at >= 3840 + 1900)); await show("play", { action: "stop" }); await show("play", { action: "move", bar: 1 }); log("at " + pos.at);
  await show("play", { bar: 1, quarter: 7 });
  await show("show_music", { from_bar: 2, tracks: [1] }); log("selected " + JSON.stringify(Editor.selection().bars));
  await show("show_music", { chord: { bar: 1 } });
  const bar = $("harmonybar").checked; if (!bar) $("harmonybar").click(); await show("show_music", { chord: { bar: 2, quarter: 2 } }); log("colored " + document.querySelectorAll(".tint").length);
  await show("show_music", { chord: { bar: 2, quarter: 9 } }); Numerals.select(null); if (!bar) $("harmonybar").click();
  await show("show_music", { only: "1" }); log("shown " + view.ids); await show("show_music", { only: "all" }); log("shown " + view.ids);
  await show("undo", { steps: 2 }); await show("undo", { steps: 2, redo: true }); state();
  await show("choose_sound", { track: 1 });
  said = null; await Claude.answer({ id: 1, tool: "look_at_piece", args: {}, current: false }); log("\nfrom an older one: " + said.split("\n").filter(l => /version/.test(l)).join());
  log("done"); post({ do: "quit" });
});
