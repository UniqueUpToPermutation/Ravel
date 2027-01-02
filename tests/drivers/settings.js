addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1] && pos);
  const check = (name, ok) => log((ok ? "yes " : "NO  ") + name);
  const set = (id, v) => { const e = $(id), f = Settings.field(id); e[f] = v; e.dispatchEvent(new Event("change")); };
  const setClef = v => { $("clef").value = v; $("clef").dispatchEvent(new Event("change")); };
  const clefs = () => view.voices.map(v => v.clef).join(), plain = o => JSON.stringify(o, (k, v) => k === "id" ? "…" : v);
  const ids = () => [meta.settings, ...meta.tracks.map(t => t.settings)].map(s => s && s.id);
  const kept = async f => { await settle(); return until(f, 5000); };
  await sleep(300);
  showMode("closed"); showMode("live"); log("before the panel runs: " + mode());
  Transport.receive(meta); log("once it does: " + mode());
  log("at first " + plain(meta.settings) + " " + clefs());

  // Each setting reaches the project, and only then are ids made.
  set("key", "-3");
  check("key shows at once", view.key === -3);
  check("key is kept", await kept(() => meta.settings && meta.settings.key === -3));
  const first = ids();
  check("everything has its own id", first.every(x => /^[0-9a-f]{32}$/.test(x)) && new Set(first).size === 3);
  set("grid", "120"); set("lyrics", true); set("triplets", false);
  await kept(() => meta.settings.triplets === false && meta.settings.show);
  log("piece " + plain(meta.settings));
  check("ids stay the same", ids().join() === first.join());

  // Clefs belong to a track, and need one.
  setClef("bass"); await settle();
  log("nothing selected: " + clefs() + " shows " + $("clef").value + " msg=" + msg());
  $("b-edit").click(); await sleep(100); pick(0);
  setClef("grand"); log("violin: " + clefs() + " selected " + Editor._state.sel.length);
  await kept(() => meta.tracks[0].settings.staves); log("track " + plain(meta.tracks[0].settings));
  setClef("alto"); await kept(() => meta.tracks[0].settings.staves.length === 1);
  log("violin: " + clefs() + " " + plain(meta.tracks.map(t => t.settings)) + " msg=" + msg());
  $("part").value = "1"; $("part").dispatchEvent(new Event("change"));
  setClef("tenor"); await kept(() => meta.tracks[1].settings.staves); log("second alone: " + clefs());
  setClef("auto"); await kept(() => !meta.tracks[1].settings.staves); log("second auto: " + clefs() + " " + plain(meta.tracks[1].settings));
  $("part").value = "all"; $("part").dispatchEvent(new Event("change"));

  // Settings follow a track that moves, and a copied track gets its own id.
  const real = meta, sent = [], edit = Transport.edit;
  Transport.edit = async ops => { sent.push(...ops); return { ok: true, errors: [], tracks: [] }; };
  const was = tracks;
  tracks = [was[1], was[0]]; receive({ ...real, tracks: [{ ...real.tracks[1], order: 0 }, { ...real.tracks[0], order: 1 }] }); await sleep(150);
  log("tracks swapped: " + clefs());
  const copy = { ...real.tracks[0], name: "Violin copy" };
  receive({ ...real, tracks: [real.tracks[0], copy] }); set("key", "2"); await settle();
  const op = sent.pop();
  check("the copy gets an id", op.tracks.length === 1 && op.tracks[0].i === 1 && op.tracks[0].settings.id !== copy.settings.id);
  check("and keeps its clef", op.tracks[0].settings.staves.join() === "alto");

  // What can't be kept still shows, and the reason is given.
  sent.length = 0; tracks = was;
  const other = more => receive({ ...real, file: "other" + Math.random(), settings: null, ...more });
  other({ storage: false }); set("key", "4"); await settle();
  log("no storage: key " + view.key + " sent " + sent.length + " msg=" + msg());
  other({ settings: { v: 2, id: "x", key: 1 } }); set("key", "5"); await settle();
  log("newer: key " + view.key + " sent " + sent.length + " msg=" + msg());
  other({ settings: { v: 1, id: "x", key: 99, shortest: 7, triplets: "no", show: 3, later: { a: 1 } }, tracks: real.tracks.map(t => ({ ...t, settings: { id: t.name, staves: ["kazoo"] } })) });
  set("grid", "480"); await settle();
  log("odd values: " + $("key").value + " " + $("triplets").checked + " " + clefs() + " sent " + JSON.stringify(sent.pop()));
  other({}); Editor.linked({ t: "link", allow: false }); set("key", "6"); await settle();
  log("read-only: key " + view.key + " sent " + sent.length + " msg=" + msg());
  Editor.linked({ t: "link", allow: true }); await settle();
  check("sent once allowed", sent.length === 1 && sent.pop().piece.key === 6);
  other({ protocol: undefined }); log("old panel: msg=" + msg());
  pick(0); key("ArrowUp"); await settle(); check("and no edits reach it", sent.length === 0);
  Transport.edit = edit;
  receive(real); await sleep(200);

  // Entering a shorter note than the page shows also changes the setting.
  set("grid", "240"); await kept(() => meta.settings.shortest === 16);
  if (!Editor.on) { $("b-edit").click(); await sleep(100); }
  Editor._state.caret = { voice: 0, t: 7680 }; Editor._state.input = true;
  $("b-len120").click(); key("c"); await kept(() => meta.settings.shortest === 32);
  check("32nd note entered", tracks[0].some(n => n[0] === 7680 && n[1] === 7800)); key("Escape");
  log("saved " + plain([meta.settings, meta.tracks.map(t => t.settings)]) + " msg=" + msg());

  // Our names go out, and Instrument X gets its own.
  Editor._state.sel = [tracks[0][0]]; Editor._state.track = 0;
  for (const n of ["trill-minor", "sul-tasto", "harmonic", "cup-mute"]) { $("b-art" + n).disabled = false; $("b-art" + n).click(); await settle(); }
  log("articulations " + tracks[0][0][4].join() + " msg=" + msg());
  post({ do: "quit" });
});
