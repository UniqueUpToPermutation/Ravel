// A take that was sung: the draft, checking it, and adding it as one step. The notes come as
// they do from pitch.js, so no sound is needed. tests/listen.js tests what comes before.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1]);
  await sleep(300);
  const S = Editor._state, check = (name, ok) => log((ok ? "yes " : "NO  ") + name);
  const music = () => tracks[0].map(n => `${n[0] / 960}-${n[1] / 960}:${n[2]}`).join(" "), show = l => log(l + ": " + music() + " caret=" + (S.caret && S.caret.t / 960) + " msg=" + msg());
  const bar = () => $("take").hidden ? "" : $("take").querySelector(".what").textContent, press = name => [...document.querySelectorAll("#take button, #doubt button")].find(b => b.textContent === name || b.getAttribute("aria-label") === name).click();
  // Sung at one beat a second, 0.1 s late and an octave low. The third note lies between two pitches.
  const sing = list => { let t = 0; return list.map(([pitch, d]) => { const n = { start: t + 0.1, end: t + d + 0.02, pitch, sure: 0.9 }; t += d; return n; }); };
  const SUNG = sing([[59, 1], [60, 0.5], [60.5, 0.5], [62, 1], [59, 1]]);
  const record = (t, list = SUNG) => { S.caret = { voice: 0, t }; S.layer = 0; return Listen.check({ spot: Editor.spotForTake(), perSecond: 960, offset: 0, late: 0 }, list); };

  $("b-edit").click();
  const start = music(); show("start");
  record(3840); show("a take over the second bar"); log(bar());
  check("the host knows nothing of it", Editor.drafting && !Editor._busy());
  check("it is teal and its bars are marked", document.querySelectorAll("#paper .drafted").length > 4 && document.querySelector("#overlay .draft"));
  check("one question", document.querySelectorAll("#overlay .ask").length === 1);
  document.querySelector("#overlay .ask").click(); log($("doubt").innerText.replace(/\s+/g, " ").trim());
  press("Keep"); show("answered"); log(bar()); check("its question is closed", !$("doubt").matches(":popover-open"));
  key("z", { metaKey: true }); show("the answer undone");
  key("z", { metaKey: true }); check("undo stays within the draft", Editor.drafting);

  // Any other note can be something else too, and each answer is one step to undo.
  const readings = () => [...document.querySelectorAll("#doubt .play")].map(b => b.textContent).join(" | ");
  Listen.look(Editor.drafted()[0]); log($("doubt").querySelector("h3").textContent + ": " + readings());
  [...document.querySelectorAll("#doubt .play")][1].click(); await sleep(150); check("another reading is heard", Listen.playing === "ask " + document.querySelectorAll("#doubt .play")[1].textContent && Sound.on);
  press("Use No note"); check("and no longer once one is chosen", !Listen.playing && !Sound.on); show("no note"); key("z", { metaKey: true }); show("and it is back");
  Listen.look(tracks[0].find(n => !Editor.drafted().includes(n))); check("but not for notes that weren't sung", !$("doubt").matches(":popover-open"));
  // The place in the take: it stays where it was stopped, and the line can be moved.
  const at = () => +$("tape").getAttribute("aria-valuenow"), slide = (type, part) => { const r = $("tape").getBoundingClientRect(); $("tape").dispatchEvent(new PointerEvent(type, { clientX: r.left + r.width * part, clientY: r.top + 9, pointerId: 1, bubbles: true })); };
  $("tape").setPointerCapture = () => {};
  const begin = at(); slide("pointerdown", 0.25); slide("pointermove", 0.5); const half = at(); slide("pointerup", 0.5); check("the line can be dragged", half > begin + 1000 && at() === half && document.querySelectorAll("#trace").length === 0);
  press("Hear notes"); await sleep(300); check("hearing starts there", Listen.playing === "notes" && at() >= half); press("Stop"); const stopped = at(); check("and stops where it is", !Listen.playing && stopped > half && stopped < half + 1500);
  S.track = 0; S.sel = [tracks[0][0]]; key("ArrowUp"); show("another note can't be changed meanwhile");
  check("Claude waits", !!(await Editor.propose("test", () => [])).problem);
  S.sel = [Editor.drafted()[0]]; S.track = 0; key("ArrowUp"); show("but one of the take can");
  press("Later"); show("later"); press("Earlier"); show("earlier");
  press("Discard"); await settle(); check("discarded, all is as before", music() === start && !Editor.drafting && !bar());

  record(3840); press("Add to score"); await settle(); show("added"); check("no longer a draft", !Editor.drafting && !bar() && !document.querySelector("#paper .drafted"));
  key("z", { metaKey: true }); await settle(); check("one step to undo", music() === start);
  key("z", { metaKey: true, shiftKey: true }); await settle(); show("and to redo");
  key("z", { metaKey: true }); await settle();

  // A piano: chords, as they come from src/piano.rs, and a second voice that isn't asked for.
  const PLAYED = [[0, 1, 60, 64, 67], [1, 0.5, 62, 65], [1.5, 0.5, 64], [2, 2, 65, 69, 72]].flatMap(([t, d, ...chord]) => chord.map((pitch, k) => ({ start: t + 0.05 + k * 0.01, end: t + d + 0.04, pitch, sure: 0.5 })));
  const play = more => { S.caret = { voice: 0, t: 3840 }; S.layer = 0; return Listen.check({ spot: Editor.spotForTake("piano"), source: "piano", perSecond: 960, offset: 0, late: 0, ...more }, PLAYED); };
  play(); show("a piano"); log(bar()); check("no questions about it", !document.querySelector("#overlay .ask"));
  press("Discard"); await settle(); check("discarded", music() === start);
  // Played freely: nothing is written until there are beats.
  play({ free: true }); log(bar()); check("the score waits for the beats", music() === start && !Editor.drafting && Listen.take.beats === null);
  play({ free: true, beats: { ticks: [3840, 4800, 5760, 6720], seconds: [0.05, 1.05, 2.05, 3.05] } }); show("with beats"); log(bar());
  press("Discard"); await settle(); check("discarded again", music() === start && !bar());

  // Long enough to find the beats in: a chord, then two eighths, four times over, at 80 beats a minute.
  const LONG = [0, 1, 2, 3].flatMap(k => [[0, 1, 48, 60, 64, 67], [1, 0.5, 62], [1.5, 0.5, 64], [2, 1, 55, 65], [3, 1, 64]].flatMap(([t, d, ...chord]) => chord.map(pitch => ({ start: 1 + (k * 4 + t) * 0.75, end: 1 + (k * 4 + t + d) * 0.75 - 0.03, pitch, sure: 0.5 }))));
  S.caret = { voice: 0, t: 3840 }; S.layer = 0; Listen.check({ spot: Editor.spotForTake("piano"), source: "piano", free: true, perSecond: 960, offset: 0, late: 0 }, LONG);
  show("with beats it found itself"); log(bar()); const found = music();
  press("Twice the tempo"); log(bar()); check("twice the tempo writes longer notes", music() !== found);
  press("Half the tempo"); check("half of that is the first again", music() === found);
  press("Add to score"); await settle(); check("added", !Editor.drafting && music() !== start);
  key("z", { metaKey: true }); await settle(); check("and undone in one step", music() === start);

  // The audio is saved only when asked for, with what Ravel heard behind the sound.
  const mic = { pieces: [new Int16Array([1, -2, 3]), new Int16Array([4])], count: 4, rate: 48000, peak: 0.5, gaps: [[0.5, 0.021]], made: new Date(2027, 0, 2, 9, 5, 7), name: "Desk", settings: {}, latency: [0, 0], time: "on", speed: 1 };
  const real = Transport.saveSound; let saved = null, reply = { ok: false, canceled: true };
  Transport.saveSound = async (name, blob) => { saved = { name, bytes: new Uint8Array(await blob.arrayBuffer()) }; return reply; };
  play({ mic }); Editor.message(""); press("Save audio…"); await sleep(50);
  const text = (a, b) => new TextDecoder().decode(saved.bytes.subarray(a, b)), long = a => new DataView(saved.bytes.buffer).getUint32(a, true), about = JSON.parse(text(60, 60 + long(56)));
  log(`${saved.name}: ${text(0, 4)} ${text(8, 12)} ${long(24)} Hz, ${long(40)} bytes of sound, then ${text(52, 56)}`); log(`${about.source}, ${about.heard.length} notes heard, ${about.written.length} written, gaps ${JSON.stringify(about.microphone.gaps)}`);
  check("the sizes are right", long(4) + 8 === saved.bytes.length && saved.bytes.length % 2 === 0); check("canceled, nothing is said and the take stays", !msg() && Editor.drafting);
  reply = { ok: false, reason: "The disk is full." }; press("Save audio…"); await sleep(50); log(msg());
  reply = { ok: true, name: "x.wav" }; press("Save audio…"); await sleep(50); log(msg()); Transport.saveSound = real; Editor.message("");
  press("Discard"); await settle();

  check("nothing but breath is no take", !record(3840, []));
  check("nothing is left open", !Editor.drafting && !bar());
  post({ do: "quit" });
});
