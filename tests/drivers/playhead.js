// The keys that move the playhead: with editing off and on, stopped and playing.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1] && pos);
  // Thirty bars, so that the end is out of view. The stand-in's own notes stay as they are.
  tracks[0] = Array.from({ length: 120 }, (_, i) => [i * 960, i * 960 + 960, 60 + i % 12, "", [], 1, null, null, null]); render(); await sleep(150);
  const check = (name, ok) => log((ok ? "yes " : "NO  ") + name);
  const cmd = { metaKey: true }, home = { metaKey: true, shiftKey: true };
  const inView = () => { const p = $("playhead"), r = p.getBoundingClientRect(); return !p.hidden && r.left > 0 && r.left < desk.clientWidth; };
  // Wherever the page thinks it is, the host must be there too.
  let heard = null; const was = receive; receive = msg => { if (msg.t === "pos") heard = msg; was(msg); };
  const at = async (name, bar) => { await settle(); await until(() => heard && heard.at === bar * 3840, 3000); check(name, pos.at === bar * 3840 && inView()); };

  check("starts at the start, not editing", pos.at === 0 && !pos.playing && !Editor.on);
  key("ArrowRight", cmd); check("shows at once", pos.at === 3840); await at("a bar forward", 1);
  key("ArrowRight", cmd); key("ArrowRight", cmd); key("ArrowRight", cmd); await at("three quick presses", 4);
  key("ArrowLeft", cmd); await at("a bar back", 3);
  for (let i = 0; i < 40; i++) key("ArrowRight", cmd);
  await at("stops at the last bar", 29); check("scrolled there", desk.scrollLeft - around.x > 500);
  key("Home"); await at("Home", 0); check("scrolled back", desk.scrollLeft === around.x);
  key("ArrowLeft", cmd); await settle(); check("nothing before the start", pos.at === 0);
  check("still stopped, still not editing", !pos.playing && !Editor.on);

  $("b-edit").click(); await sleep(150); pick(1920);
  const chosen = () => JSON.stringify(Editor._state.sel), before = chosen();
  key("ArrowRight", cmd); key("ArrowRight", cmd); await at("while editing", 2);
  key("ArrowLeft", home); await at("Cmd+Shift+Left", 0);
  check("the selection stays", chosen() === before);
  key("ArrowRight"); await settle(); check("a plain arrow still steps between notes", chosen() !== before && pos.at === 0);

  key(" "); await until(() => pos.playing); await settle();
  key("ArrowRight", cmd); key("ArrowRight", cmd); await settle(); await sleep(600);
  check("plays on from there", pos.playing && heard.playing && heard.at > 7680 && heard.at < 7680 + 1920 && inView());
  key("ArrowLeft", cmd); await settle(); await sleep(400);
  check("back while playing", pos.playing && heard.at > 3840 && heard.at < 3840 + 1920);
  await until(() => heard.at > 3840 + 2500);
  key("ArrowLeft", cmd); await settle(); await sleep(400);
  check("late in a bar, back goes to its start", heard.at > 3840 && heard.at < 3840 + 1920);
  key(" "); await until(() => !pos.playing); await settle();
  await until(() => !heard.playing); await sleep(300);
  key("ArrowLeft", cmd); await at("stopped inside a bar, back goes to its start", 1);

  meta.seek = false; key("ArrowRight", cmd); check("an older panel: " + msg(), pos.at === 3840);
  post({ do: "quit" });
});
