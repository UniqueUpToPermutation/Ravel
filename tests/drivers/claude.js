// The page's side of tests/claude.js: the switch starts off, and everything goes through it.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1] && pos);
  const said = [], send = Transport.answer, button = document.getElementById("claude");
  Transport.answer = (id, ok, text) => { said.push(text); send(id, ok, text); };
  log("switch starts " + button.getAttribute("aria-checked"));
  await until(() => said.some(t => t.includes("is off")), 30000);
  log("nothing told while off " + !said.some(t => t.includes("Title")));
  document.getElementById("b-edit").click(); await sleep(150);
  Editor._state.track = 0; Editor._state.sel = tracks[0].slice(0, 2); Editor.draw();
  button.click();
  log("switch is " + button.getAttribute("aria-checked"));
  await until(() => said.some(t => t.startsWith("The piece ends")), 30000);

  // A piece with more in it: flats, 6/8, a chord, a tie over the bar, a triplet and a slightly early note.
  const N = (on, off, p, more = {}) => [on, off, p, "", more.arts || [], 1, more.dyn ?? null, more.swell || null, null, more.voice || null];
  Transport.answer = (id, ok, text) => id ? send(id, ok, text) : log((ok ? "" : "error: ") + text.replace(/reading \d+/, "reading N")); // those with an id came from the client
  receive({ ...meta, file: "More.ixp", settings: { v: 1, id: "more", key: -3 }, current: 0, meters: [[0, 4, 4], [1, 6, 8]], tracks: ["Piano", "Viola"].map((name, order) => ({ name, order, settings: null })) });
  receive({ t: "track", i: 0, notes: [N(0, 1920, 60, { dyn: 0.3 }), N(0, 1920, 63, { dyn: 0.3 }), N(0, 1920, 67, { arts: ["accent"], dyn: 0.3 }), N(3835, 6720, 68, { swell: [0, 4.2, -2] })] });
  receive({ t: "track", i: 1, notes: [N(1920, 2240, 70), N(2240, 2560, 68), N(2560, 2880, 67), N(2880, 4800, 65, { voice: 2 })] });
  await sleep(300);
  for (const tool of ["look_at_piece", "read_music", "read_harmony"]) await Claude.answer({ tool, args: { from_bar: 1, to_bar: 3 } });
  button.click(); await Claude.answer({ tool: "look_at_piece" });
  log("done"); post({ do: "quit" });
});
