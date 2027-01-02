// How little Claude has to read: the selection comes with the first look, a second reading holds only what changed,
// and bars that repeat are written out once.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1] && pos);
  let text = "", ok = true;
  Transport.answer = (id, good, t) => { ok = good; text = t; };
  const ask = async (tool, args = {}) => { await Claude.answer({ tool, args }); return (ok ? "" : "error: ") + text; };
  const tell = async (tool, args) => log("\n> " + tool + " " + JSON.stringify(args || {}).replace(/"since":\d+/, '"since":N') + "\n" + (await ask(tool, args)).replace(/reading \d+/g, "reading N"));
  const numbered = () => +text.match(/reading (\d+)/)[1];
  document.getElementById("claude").click();

  // 24 bars: a tune, a figure that repeats, and an instrument that plays twice.
  const B = 3840, N = (bar, at, len, p, dyn = null) => [bar * B + at, bar * B + at + len, p, "", [], 1, dyn, null, null, null], all = [...Array(24).keys()];
  const tune = all.flatMap(k => [N(k, 0, 1920, 72 + k % 5, k ? null : 0.3), N(k, 1920, 1920, 74 + k % 7)]);
  const figure = all.flatMap(k => [0, 1, 2, 3, 4, 5, 6, 7].map(x => N(k, x * 480, 480, [48, 55, 60, 55][x % 4])));
  const horn = [2, 3, 5, 16, 17].map(k => N(k, 0, 3840, 65));
  receive({ ...meta, file: "Read.ixp", settings: { v: 1, id: "read", key: 0 }, current: 0, meters: [[0, 4, 4]], tracks: ["Flute", "Piano", "Horn"].map((name, order) => ({ name, order, settings: null })) });
  [tune, figure, horn].forEach((notes, i) => receive({ t: "track", i, notes }));
  await sleep(300);

  await tell("look_at_piece");
  Editor.selectBars(1, 2, [0]);
  await tell("look_at_piece");
  await tell("read_music", { from_bar: 1, to_bar: 4 });
  let n = numbered();
  await tell("read_music", { from_bar: 1, to_bar: 4, since: n }); n = numbered();

  log("\nthe user changes bar 2 of the flute, its dynamic, and empties bar 3 of the horn");
  receive({ t: "track", i: 0, notes: tune.map(x => x[0] === B ? [x[0], x[1], 80, "", [], 1, 0.775, null, null, null] : x) });
  receive({ t: "track", i: 2, notes: horn.slice(1) });
  await sleep(100);
  await tell("read_music", { from_bar: 1, to_bar: 6, since: n }); n = numbered();
  await tell("read_music", { from_bar: 1, to_bar: 2, tracks: [1], since: n });
  await tell("read_music", { from_bar: 2, to_bar: 2, tracks: [1], since: 1 });
  await tell("read_music", { from_bar: 7, to_bar: 14, tracks: [3] });
  // This host holds other notes, so it refuses; what counts is that Ravel lets Claude write.
  log("\nmay write over what it knows to be unchanged: " + !(await ask("write_music", { title: "changed bar 4", bars: [{ track: 1, bar: 4, notes: "1 C5 4" }] })).includes("haven't read"));
  await ask("read_music", { from_bar: 1, to_bar: 24 }); n = numbered();
  await tell("read_music", { from_bar: 1, to_bar: 24, since: n });
  log("done"); post({ do: "quit" });
});
