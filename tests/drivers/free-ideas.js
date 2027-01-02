// An idea that was played without a click: kept in seconds, heard, tapped and given bars, by the user and by Claude.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1] && pos); await sleep(300);
  const check = (name, ok, got) => log((ok ? "yes " : "NO  ") + name + (ok || got === undefined ? "" : ": " + JSON.stringify(got)));
  const q = s => [...document.querySelectorAll(s)], press = (box, text) => { const b = q(box + " button").find(b => b.textContent.startsWith(text)); if (b) b.click(); else log("NO BUTTON " + text); };
  const shown = e => !!e && e.getClientRects().length > 0, disk = async () => { await sleep(150); return (await Transport.request({ do: "ideas", what: "load" })).ideas; };
  // Chords, one a beat, getting slower. The recording begins 0.4 seconds before the first.
  const SECONDS = [0.4]; for (let k = 1; k < 9; k++) SECONDS.push(SECONDS[k - 1] + 0.25 + k * 0.01);
  const heard = SECONDS.slice(0, 8).flatMap((s, k) => [60 + k, 64 + k].map((pitch, j) => ({ start: s + 1 + j * 0.01, end: SECONDS[k + 1] + 1 - 0.02, pitch, velocity: 60, sure: 0.9 })));
  const rate = 16000, sound = new Float32Array(rate * 4), take = () => Listen.check({ spot: null, source: "piano", free: true, perSecond: 1920, offset: 1, late: 0 }, heard, { sound, rate });
  const music = i => i.notes.map(n => `${+(n[0] / 960).toFixed(2)}-${+(n[1] / 960).toFixed(2)}:${n[2]}`).join(" ");

  $("b-ideas").click(); await until(() => Ideas.loaded);
  check("the board has a Record button", shown($("recordidea")));
  take(); await sleep(50);
  check("the take shows on the board", shown($("take"))); log("offers: " + q("#take button").map(b => b.textContent).join(", "));
  press("#take", "Keep as idea"); await until(() => Ideas.all().length === 1); await sleep(200);
  check("and is gone once it is kept", $("take").hidden && !Listen.mode); log("said: " + $("said").textContent);
  const idea = Ideas.all()[0], card = () => document.querySelector(`.card[data-id="${idea.id}"]`);
  log("idea: " + JSON.stringify({ free: idea.free, bpm: idea.bpm, length: idea.length, recording: idea.recording }) + " " + music(idea));
  check("its card draws notes without staves", card().querySelectorAll(".strip rect").length === 16 && !card().querySelector(".abcjs-note")); log("card: " + card().querySelector(".meta").textContent);

  press(`.card[data-id="${idea.id}"]`, "Open"); await sleep(50);
  check("opened, it offers beats but not the score", q("#idea .strip").length === 1 && q("#idea button").some(b => b.textContent === "Tap the beats") && !q("#idea button").some(b => b.textContent === "Lay over score"));
  Laid.lay(idea.id, 0); await sleep(50); check("it can't lie over the score yet", !Laid.list().length && /Find the beats/.test(msg())); Editor.message("");

  // Tapping: the recording plays, and taps come from the keyboard.
  const AT = SECONDS.slice(0, 8); let count = 0;
  const real = Listen.tapBeats;
  Listen.tapBeats = async (what, more) => { check("the recording is there to tap to", what.blob && what.blob.size === 44 + sound.length * 2, what); return Listen.onBeats(what, AT, more); };
  document.querySelector("#idea select").value = "3/4"; press("#idea", "Tap the beats"); await until(() => !idea.free, 4000); await sleep(150);
  log("tapped: " + JSON.stringify({ free: idea.free, bpm: idea.bpm, meters: idea.meters, length: idea.length }) + " " + music(idea));
  check("sheet music now", Sketch.on && q("#paper .abcjs-note").length > 0 && q("#ideabar button").some(b => b.textContent === "Lay over score") && q("#ideabar button").some(b => b.textContent === "Tap again"));
  check("saved", (await disk())[0].beats.ticks.length === 8 && !(await disk())[0].free);
  press("#said", "Undo"); await sleep(100); check("undone, it is free again", idea.free === true && q("#idea .strip").length === 1 && (await disk())[0].free === true);
  Listen.tapBeats = real;
  press("#idea", "Tap the beats"); await until(() => Listen.mode === "tapping", 3000);
  check("the taps show on the board", shown($("take"))); key(" "); key(" "); key("Escape"); await sleep(50); check("given up, nothing changes", idea.free === true && $("take").hidden && !Listen.mode);

  // Without tapping: Ravel finds the beats itself. ½ and ×2 write it again.
  const written = () => JSON.stringify({ free: idea.free, bpm: idea.bpm, beats: idea.beats?.ticks.length }), loose = Ideas.timing(idea.id);
  press("#idea", "Find the beats"); await until(() => !idea.free, 4000); await sleep(150); log("found: " + written() + " | " + $("said").textContent);
  check("½, ×2 and tapping are beside it", ["Find again", "½", "×2", "Tap again"].every(t => q("#ideabar button").some(b => b.textContent === t)));
  const beats = idea.beats.ticks.length; press("#ideabar", "×2"); await sleep(200); log("twice: " + written()); check("more beats", idea.beats.ticks.length > beats);
  press("#ideabar", "½"); await sleep(200); check("and half again", idea.beats.ticks.length === beats, written());
  press("#said", "Undo"); await sleep(100); check("Undo goes back one", idea.beats.ticks.length > beats); Ideas.setTiming(idea.id, loose); await sleep(100);

  // Claude.
  let text = ""; const send = Transport.answer; Transport.answer = (id, ok, t) => text = (ok ? "" : "error: ") + t;
  const claude = async (tool, args = {}) => { await Claude.answer({ id: 0, tool, args }); log(`\n> ${tool} ${JSON.stringify(args)}\n${text}`.replace(/on \d{4}-\d\d-\d\d/, "on …").replace(/, at \d+, \d+/, "")); };
  $("claude").click(); await claude("look_at_ideas"); await claude("read_idea", { idea: idea.name }); await claude("lay_idea", { idea: idea.name, bar: 1 });
  await claude("set_idea_beats", { idea: idea.name, seconds: [1, 0.5] });
  await claude("set_idea_beats", { idea: idea.name, seconds: AT.map(s => +(s - 0.4).toFixed(2)) }); await claude("read_idea", { idea: idea.name });
  await claude("take_back"); check("taken back", idea.free === true);
  await claude("set_idea_beats", { idea: idea.name, speed: 2 }); await claude("set_idea_beats", { idea: idea.name, meter: "3/4" }); await claude("set_idea_beats", { idea: idea.name, speed: 2 });
  await claude("set_idea_beats", { idea: idea.name, seconds: [0, 1] }); await claude("take_back"); await claude("take_back"); check("free again", idea.free === true);
  $("claude").click(); Transport.answer = send;

  // Without its recording it can still be tapped.
  Ideas.open(true, idea.id); press("#idea", "Delete the recording"); await sleep(150);
  Listen.tapBeats = async what => { check("its notes sound instead", what.sound && what.sound.some(x => x) && !what.blob); return null; };
  press("#idea", "Tap the beats"); await sleep(100); Listen.tapBeats = real;
  check("nothing went wrong", msg() === "", msg());
  $("b-score").click(); check("the take's place is beside the score again", $("take").nextElementSibling === $("strip"));
  post({ do: "quit" });
});
