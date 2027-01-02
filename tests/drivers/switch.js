// Opening another project leaves nothing of the last one behind, even if the new one is empty.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1] && pos);
  await sleep(300);
  const check = (name, ok) => log((ok ? "yes " : "NO  ") + name), real = meta;
  const N = base => Array.from({ length: 160 }, (_, i) => [i * 960, i * 960 + 960, base + i % 12, "", [], 1, null, null, null, null]);
  // What the panel sends when a project is opened.
  const open = async (file, names, notes = []) => {
    receive({ ...real, file, settings: null, current: 0, tracks: names.map((name, order) => ({ name, order, settings: null })) });
    names.forEach((_, i) => receive({ t: "track", i, notes: notes[i] || [] }));
    await sleep(300);
  };
  const full = () => open("Full.ixp", ["Violin", "Viola", "Cello"], [N(67), N(60), N(48)]);
  const part = v => { $("part").value = v; $("part").dispatchEvent(new Event("change")); };
  const says = text => {
    const r = $("silent").getBoundingClientRect();
    return !$("silent").hidden && $("empty").hidden && $("silent").textContent.includes(text) && r.left >= 0 && r.right <= innerWidth && r.top >= 0;
  };
  const clean = () => !$("paper").innerHTML && !$("names").innerHTML && !$("overlay").innerHTML && $("playhead").hidden && desk.scrollWidth - 2 * around.x <= Math.max(1120, desk.clientWidth);
  for (const layout of ["panorama", "pages"]) {
    $(layout).click();
    await full(); desk.scrollLeft = 3000; desk.scrollTop = 3000; await sleep(100);
    await open("", ["Track 1"]);
    check(layout + ": says that the project is empty", says("no notes yet"));
    check(layout + ": clears the last project", clean());
    await full();
    check(layout + ": shows the next one", !!view && view.voices.length === 3 && $("silent").hidden && !!$("paper").innerHTML);
  }
  $("panorama").click(); await sleep(150);
  await open("", []);
  check("says that there are no tracks", says("no tracks yet") && clean());

  await full(); part("2"); await sleep(150);
  await open("", ["Track 1"]);
  check("copes when the track shown is gone", says("no notes yet") && $("part").value === "all");
  await open("Full.ixp", ["Violin", "Viola"], [N(67)]); part("1"); await sleep(150);
  check("tells an empty track from an empty project", says("This track has no notes yet"));
  part("all");

  await full(); $("b-edit").click(); await sleep(150);
  Editor._state.track = 0; Editor._state.sel = [tracks[0][0]];
  key("ArrowUp", { shiftKey: true }); await settle();
  check("has an edit to undo", !$("b-undo").disabled);
  Editor._state.track = 2; Editor._state.sel = [tracks[2][0]]; Editor.draw();
  await open("", ["Track 1"]);
  check("lets go of what was selected", !Editor._state.sel.length && Editor._state.track === null);
  check("can't undo the last project's edits", $("b-undo").disabled && $("b-redo").disabled);
  check("keeps empty bars to write in", Editor.on && view.voices.length === 1 && view.measures.length >= 8);
  log("done"); post({ do: "quit" });
});
