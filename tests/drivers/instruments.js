// Adding and removing tracks, and undoing it, with every note and step kept.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1] && pos);
  await sleep(300);
  const check = (name, ok) => log((ok ? "yes " : "NO  ") + name);
  const names = () => meta.tracks.map(t => t.name).join(", "), box = $("instruments"), says = () => box.querySelector("footer p").textContent.trim();
  const press = async label => {
    const b = [...box.querySelectorAll("button")].find(b => (b.getAttribute("aria-label") || b.textContent) === label);
    if (!b || b.disabled) return log("NO  button " + label);
    b.click(); await settle(); await sleep(50);
  };
  const undo = async () => { $("b-undo").click(); await settle(); await sleep(50); }, redo = async () => { $("b-redo").click(); await settle(); await sleep(50); };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // An edit from before, to undo once its track has gone and come back.
  const first = tracks[0];
  $("b-edit").click(); await sleep(100); pick(0);
  key("ArrowUp", { shiftKey: true }); await settle();
  const violin = tracks[0];
  check("an edit to undo later", !same(first, violin));

  key("i"); check("opens", box.open);
  await press("Add Violin"); log(names() + " | " + says());
  check("starts empty and stays selected nowhere", tracks[2].length === 0 && !Editor.selection().notes.length);
  check("has its own staff, right under the first", same(view.voices.slice(0, 2).map(v => v.tracks), [[0], [2]]));
  await press("Add Oboe"); log(names() + " | " + says());
  await press("Add Cello"); log(names() + " | " + says());
  check("an empty cello has a bass clef", view.voices.find(v => v.tracks.includes(4)).clef === "bass");
  box.querySelector("input").value = "Harp"; box.querySelector("form").requestSubmit(); await settle(); await sleep(50);
  log(names() + " | " + says());
  await press("Undo"); log(names() + " | " + says());

  // Removing the first renumbers the others.
  await press("Remove Violin I"); log(names() + " | " + says());
  check("its notes went with it", !tracks.hasOwnProperty(4) && Object.values(tracks).every(n => !n.length));
  await press("Remove Line"); await press("Remove Oboe"); await press("Remove Cello");
  log(names() + " | " + says());
  check("the last one stays", [...box.querySelectorAll("li button")].every(b => b.disabled));
  key("ArrowUp"); check("no editing behind the window", !Editor._busy());
  await press("Done"); check("closes", !box.open);

  // Undoing in the window says where the track went.
  key("i"); await press("Add Cello"); await press("Add Cello"); log(names() + " | " + says());
  await press("Remove Cello II"); await press("Undo"); log(names() + " | " + says());
  await press("Undo"); await press("Undo"); await press("Done");

  // Back again, one step at a time.
  await undo(); await undo(); await undo(); log(names());
  await undo(); log(names());
  const home = () => meta.tracks.findIndex(t => /^Violin( I)?$/.test(t.name));
  check("the violin is back with every note", same(tracks[home()], violin));
  await undo(); await undo(); await undo(); log(names());
  await undo(); check("the edit from before is undone", same(tracks[home()], first) && $("b-undo").disabled);
  await redo(); check("and made again", same(tracks[home()], violin));
  await redo(); await redo(); await redo(); log(names());
  await redo(); log(names());
  check("the violin is gone again", home() < 0);
  await undo(); check("and back", same(tracks[home()], violin));

  // A track that changed in the meantime is left alone.
  const real = tracks[home()], at = home();
  tracks[at] = real.slice(1); key("i"); await press("Remove Violin I");
  log(names() + " | " + says());
  check("still undoable", !$("b-undo").disabled);
  check("its notes are right again", same(tracks[at], real));
  await press("Done");

  // Showing one track, then removing another before it.
  $("part").value = String(at); $("part").dispatchEvent(new Event("change"));
  key("i"); await press("Remove Line"); await press("Done");
  check("the same track is still shown", meta.tracks[+$("part").value].name === "Violin I" && view.voices.length === 1);
  // Closing goes to the staff of what was added.
  $("part").value = "all"; $("part").dispatchEvent(new Event("change")); $("b-edit").click(); await sleep(100);
  key("i"); await press("Add Tuba"); await press("Done");
  check("the new track is selected", Editor.on && same(Editor._state.bar && Editor.selection().bars.tracks.map(i => meta.tracks[i].name), ["Tuba"]));
  key("i"); await press("Add Violin"); await press("Done");
  check("also beside others", meta.tracks[Editor._state.track].name === "Violin III" && !Editor.selection().notes.length);
  log("staves from the top: " + view.voices.map(v => v.name).join(", "));
  key("i"); await press("Add Piccolo"); await press("Add Trumpet"); await press("Choose sound…");
  log(msg());
  check("opens the one whose sound is chosen", await until(() => meta.tracks[meta.current].name === "Piccolo"));
  // Names: the first of a pair is renamed with the second, unless the user numbered it.
  const naming = async (have, add) => {
    const was = meta, sent = [], edit = Transport.edit;
    receive({ ...was, file: "Names" + Math.random(), tracks: have.map((name, order) => ({ name, order, settings: null })) });
    have.forEach((_, i) => receive({ t: "track", i, notes: [] }));
    Transport.edit = async ops => { sent.push(...ops); return { ok: true, errors: ["only looking"], tracks: [] }; };
    key("i"); box.querySelector("input").value = add; box.querySelector("form").requestSubmit(); await settle(); await sleep(50);
    await press("Done"); Transport.edit = edit; receive(was);
    log(have.join(", ") + " + " + add + " = " + sent[0].name + (sent[0].rename ? ", and " + sent[0].rename.was + " becomes " + sent[0].rename.to : ""));
  };
  for (const [have, add] of [[["Cello"], "Cello"], [["French Horn", "Viola"], "Horn"], [["Violin 1"], "Violin"], [["Violin I", "Violin II"], "Violin"], [["Violin I", "Violin I.2"], "Violin"],
    [["Violin II"], "Violin"], [["1st Violin"], "Violin"], [["Solo Violin"], "Violin"], [["Violin"], "Violin I.2"], [["Violin", "Violin 2"], "Violin"]]) await naming(have, add);
  // What scripts can do, without any music in it.
  $("explore").click(); await until(() => !$("found").hidden);
  const list = JSON.parse($("found").value);
  check("lists functions", list.functions.track.includes("getMixer") === false && list.functions.project.includes("addTrack") && list.functions.reference.includes("getTarget"));
  check("reads what is about instruments", list.values["track0.getInstrument"] !== undefined);
  check("holds no names of tracks", !/Oboe|Edit Test/.test($("found").value));
  Editor.linked({ t: "link", allow: false }); key("i"); log("read-only: " + box.open + " " + msg());
  log("done"); post({ do: "quit" });
});
