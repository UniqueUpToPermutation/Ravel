// The strip that shows a recording and can be dragged to hear any place: on a take, on the card of an idea, and over an open one.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1] && pos); await sleep(300);
  const check = (name, ok, got) => log((ok ? "yes " : "NO  ") + name + (ok || got === undefined ? "" : ": " + JSON.stringify(got)));
  const q = s => [...document.querySelectorAll(s)], press = (box, text) => { const b = q(box + " button").find(b => b.textContent.startsWith(text)); if (b) b.click(); else log("NO BUTTON " + text); };
  const shown = s => q(s).filter(e => e.getClientRects().length), strip = () => shown(".reel .tape")[0], time = () => shown(".reel .time")[0].textContent;
  Element.prototype.setPointerCapture = () => {}; // these pointers are made up
  const at = (type, part) => { const r = strip().getBoundingClientRect(); strip().dispatchEvent(new PointerEvent(type, { clientX: r.left + r.width * part, clientY: r.top + 9, pointerId: 1, bubbles: true, cancelable: true })); };
  const slide = (...parts) => { at("pointerdown", parts[0]); for (const p of parts) at("pointermove", p); at("pointerup", parts[parts.length - 1]); };
  const inked = () => { const c = strip().querySelector("canvas"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let k = 3; k < d.length; k += 4) if (d[k]) n++; return n / (d.length / 4); };
  // Eight seconds at one beat a second, sung 0.1 s late; the recording begins a second before the first beat.
  const rate = 16000, sound = Float32Array.from({ length: rate * 8 }, (_, k) => 0.4 * Math.sin(k / 12) * (k > rate ? 1 : 0.02));
  const list = [60, 62, 64, 65, 67, 65].map((pitch, k) => ({ start: k + 0.1, end: k + 1.08, pitch, sure: 0.9 }));
  const mic = { pieces: [new Int16Array(4)], count: 4, rate: 48000, peak: 0.5, gaps: [], made: new Date(), name: "Desk", settings: {}, latency: [0, 0], time: "on", speed: 1 };
  const record = more => { Editor._state.caret = { voice: 0, t: 3840 }; Editor._state.layer = 0; return Listen.check({ spot: Editor.spotForTake(), perSecond: 960, offset: -1, late: 0, mic, ...more }, list.map(n => ({ ...n })), { sound, rate }); };

  $("b-edit").click(); delete localStorage.scrubbed;
  record(); check("a take has its strip, with a line of help until it was used once", !!strip() && (q("#tape em").length === 1 || localStorage.scrubbed)); log("time: " + time());
  check("it shows the sound", inked() > 0.1, inked());
  slide(0.2, 0.5); log("dragged: " + time()); check("the help is gone", !q("#tape em").length);
  press("#take", "Hear me"); await sleep(400); check("heard from there", Listen.playing === "voice"); at("pointerdown", 0.1); check("held, it is quiet", !Listen.playing); at("pointerup", 0.1); check("let go, it goes on", Listen.playing === "voice"); press("#take", "Stop");
  strip().dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })); log("End: " + time());

  press("#take", "Keep as idea"); await until(() => Ideas.all().length === 1); await sleep(300);
  const idea = Ideas.all()[0]; log("idea: " + JSON.stringify(idea.along));
  $("b-ideas").click(); await sleep(200);
  const card = document.querySelector(`.card[data-id="${idea.id}"]`); card.focus(); await sleep(500);
  check("a chosen card has the strip", card.contains(strip()) && inked() > 0.1); slide(0.3, 0.5); log("dragged: " + time());
  check("and the card stays where it is", !document.querySelector(".held"));
  q(".reel .go")[0].click(); await until(() => Sound.place > 4.1, 4000); check("played from there", Sound.place > 4 && Sound.place < 5.5, Sound.place);
  at("pointerdown", 0.1); check("held, it is quiet", !Sound.on); at("pointerup", 0.1); await until(() => Sound.on, 2000); check("let go, it goes on", Sound.on && Sound.place < 2, Sound.place);
  q(".reel .go")[0].click(); check("stopped", !Sound.on);

  Ideas.open(true, idea.id); await sleep(400);
  check("open, it has the strip over its notes", Sketch.on && $("ideabar").contains(strip())); check("where it was left on the card", pos.at > 0 || /^0:0[01]/.test(time()), [pos.at, time()]);
  slide(0.2, 5.1 / 8); log("dragged: " + time() + ", the playhead is at beat " + (pos.at / 960).toFixed(2));
  q("#ideabar .reel .go")[0].click(); await until(() => pos.playing && pos.at > 4 * 960, 3000); check("the playhead follows the recording", pos.playing && pos.at > 4 * 960 && pos.at < 5 * 960, pos.at);
  key(" "); await sleep(100); check("Space stops it", !Sound.on && !pos.playing);
  await Transport.edit([{ k: "seek", at: 1920 }]); log("the playhead moved to beat 2: " + time());
  press("#ideabar", "Delete the recording"); await sleep(200); check("without its recording it has no strip", !strip());
  Ideas.open(false); await sleep(200); check("nothing went wrong", msg() === "", msg());
  post({ do: "quit" });
});
