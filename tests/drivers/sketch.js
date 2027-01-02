// An idea that is opened like a score: looked at both ways, edited, played, undone and kept, while the score waits. Also by Claude.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1] && pos); await sleep(300);
  const check = (name, ok, got) => log((ok ? "yes " : "NO  ") + name + (ok || got === undefined ? "" : ": " + JSON.stringify(got)));
  const q = s => [...document.querySelectorAll(s)], press = (box, text) => { const b = q(box + " button").find(b => b.textContent.startsWith(text)); if (b) b.click(); else log("NO BUTTON " + text); };
  const disk = async id => { await sleep(200); return (await Transport.request({ do: "ideas", what: "load" })).ideas.find(i => i.id === id); };
  const music = notes => notes.map(n => `${n[0]}-${n[1]}:${n[2]}${n[4].length ? "(" + n[4] + ")" : ""}`).join(" ");
  const score = JSON.stringify(tracks), name = scoreTitle(), heads = () => q("#paper .abcjs-notehead").length;

  // The score is being edited, and has steps to undo.
  key("n"); key("c"); await settle(); key("Escape"); const changed = JSON.stringify(tracks), drawn = heads(), steps = Editor.steps().undo;
  const note = (on, off, p) => [on, off, p, "", [], -1, null, null, null, null];
  const idea = await Ideas.keep({ name: "Op. 3 sketch", source: "piano", key: 0, bpm: 120, meters: [[0, 4, 4]], notes: [note(0, 960, 72), note(960, 1920, 74), note(1920, 3840, 76), note(0, 3840, 48), note(3840, 7680, 43), note(3840, 5760, 71)] });
  Ideas.open(true, idea.id); await settle();
  check("it opens like a score, in panorama", Sketch.on && !Ideas.shown && $("room").offsetHeight > 0 && document.querySelector("main").classList.contains("panorama") && heads() === 6, heads());
  check("with its name over it", document.querySelector("#ideabar input").value === "Op. 3 sketch" && $("ideabar").offsetHeight > 0 && scoreTitle() === "Op. 3 sketch");
  check("on two staves, in its tempo", view.voices.length === 2 && meta.bpm === 120);
  check("what is only for a score is gone", !$("b-instruments").offsetWidth && !$("part").offsetWidth && !$("b-lay").offsetWidth);
  check("looking changes nothing", !(await disk(idea.id)).edited && Editor.steps().undo === 0);
  $("pages").click(); await settle(); check("pages", !document.querySelector("main").classList.contains("panorama") && heads() === 6 && !!q("#paper .abcjs-title").length); $("panorama").click(); await settle();

  // Editing.
  $("b-edit").click(); await settle(); key("n"); Editor._state.caret = { voice: 0, t: 5760 }; key("6", { code: "Digit6" }); key("e"); await settle(); key("Escape");
  log("typed: " + music(tracks[0])); check("it is saved on the board", music((await disk(idea.id)).notes) === music(tracks[0]) && tracks[0].length === 7);
  Editor.select([{ track: 0, raw: tracks[0].find(n => n[0] === 960) }]); $("b-artstaccato").click(); await settle(); key("ArrowUp"); await settle(); $("b-dynmf").click(); await settle();
  const two = tracks[0].find(n => n[0] === 960); log("marked: " + JSON.stringify(two)); check("marks are saved", JSON.stringify((await disk(idea.id)).notes.find(n => n[0] === 960).slice(0, 7)) === JSON.stringify(two.slice(0, 7)));
  key("z", { metaKey: true }); key("z", { metaKey: true }); await settle(); log("undone twice: " + JSON.stringify(tracks[0].find(n => n[0] === 960)));
  key("r"); check("the piano roll works", Editor._state.roll); key("r"); key("Escape");
  $("key").value = "1"; $("key").dispatchEvent(new Event("change")); await settle(); check("its key is saved", (await disk(idea.id)).key === 1 && view.key === 1 && $("key").value === "1");
  $("harmonybar").click(); await settle(); await until(() => Numerals.found, 3000); check("chords", $("harmony").offsetHeight > 0 && (await disk(idea.id)).view.piece.show.harmony === true); $("harmonybar").click(); await settle();

  // A take goes into it like into a score.
  const before = music(tracks[0]); Editor._state.caret = { voice: 0, t: 7680 }; Editor._state.layer = 0;
  Listen.check({ spot: Editor.spotForTake(), perSecond: 960, offset: 0, late: 0 }, [0, 960, 1920, 2880].map((t, k) => ({ start: t / 960, end: t / 960 + 0.95, pitch: 72 + k, sure: 1 })));
  check("what is recorded into it waits to be added", Editor.drafting && music(Ideas.get(idea.id).notes) === before); $("b-score").click(); check("and keeps the idea open", Sketch.on && /Add or discard/.test(msg()), msg());
  press("#take", "Add to score"); await settle(); check("then it belongs to the idea", tracks[0].length > 7 && music((await disk(idea.id)).notes) === music(tracks[0])); key("z", { metaKey: true }); await settle(); check("in one step", music(tracks[0]) === before);

  const real = Transport.exportFile; let sent = null; Transport.exportFile = async (name, text) => { sent = { name, text }; return { ok: true, name }; }; $("b-export").click(); await sleep(50); Transport.exportFile = real; Editor.message("");
  check("it can be exported", sent.name === "Op. 3 sketch.musicxml" && sent.text.split("<measure ").length > 2, sent.name);
  // Playing by itself.
  Editor.playFrom(3840); await sleep(500); check("it plays from a bar, with the playhead", Sound.on && pos.playing && pos.at > 3840 && pos.at < 7680 && !$("playhead").hidden, pos);
  key(" "); await sleep(100); check("and stops", !Sound.on && !pos.playing);

  // The host goes on meanwhile.
  check("the host's news waits", Sketch.holds({ t: "pos", at: 960, playing: false, bpm: 90, m: 0 }) && pos.at !== 960 && music(tracks[0]) !== music(JSON.parse(changed)[0]));
  const mine = music(tracks[0]), undo = Editor.steps().undo;
  $("b-score").click(); await settle();
  check("the score is as it was left", !Sketch.on && JSON.stringify(tracks) === changed && scoreTitle() === name && heads() === drawn && Editor.steps().undo === steps && $("ideabar").hidden, [Editor.steps(), heads(), drawn]);
  check("its own news arrived", pos.at === 960);
  $("b-undo").click(); await settle(); await sleep(300); check("its own steps are undone", JSON.stringify(tracks) === score);
  Ideas.open(true, idea.id); await settle(); check("the idea can still be undone", music(tracks[0]) === mine && Editor.steps().undo === undo);

  // The header.
  const input = document.querySelector("#ideabar input"); input.focus(); input.value = "Opening"; input.blur(); await sleep(100); check("another name", scoreTitle() === "Opening" && Editor.steps().undo === undo && (await disk(idea.id)).name === "Opening");
  key("i"); check("it has no other instruments", /one part/.test(msg()) && !document.querySelector("dialog[open]")); Editor.message("");
  Editor.select(tracks[0].map(raw => ({ track: 0, raw }))); key("Delete"); await settle(); check("even without notes it stays on the board", tracks[0].length === 0 && (await disk(idea.id)).notes.length === 0);
  press("#ideabar", "‹"); await sleep(150); check("back on the board, its card is there", Ideas.shown && !Sketch.on && !!document.querySelector(`.card[data-id="${idea.id}"]`));
  await Ideas.load(); check("and after a restart", !!Ideas.get(idea.id)); Ideas.get(idea.id).notes = JSON.parse(JSON.stringify(idea.notes)); 

  // Beats that are found again are a step to undo among the others.
  const heard = Array.from({ length: 16 }, (_, k) => [k * 0.5, k * 0.5 + 0.45, 60 + k % 5, 0.9]);
  const played = await Ideas.keep({ name: "Played", source: "piano", free: true, heard, notes: heard.map(([a, b, p]) => note(a * 960, b * 960, p)) });
  Ideas.open(true, played.id); await sleep(50); check("one without beats isn't a score yet", !Sketch.on && q("#idea .strip").length > 0);
  press("#idea", "Find the beats"); await until(() => Sketch.on, 3000); await settle(); log("found: " + [meta.bpm, tracks[0].length, heads()]);
  const was = meta.bpm; press("#ideabar", "×2"); await sleep(200); await settle(); check("twice as fast", meta.bpm > was * 1.8, meta.bpm);
  Editor.select([{ track: 0, raw: tracks[0][0] }]); key("ArrowUp"); await settle(); const up = music(tracks[0]);
  press("#ideabar", "½"); await sleep(200); await settle(); check("says that changes are gone", /changes to its notes are gone/.test($("said").textContent), $("said").textContent);
  key("z", { metaKey: true }); await settle(); check("undo brings them back", music(tracks[0]) === up && meta.bpm > was * 1.8);
  key("z", { metaKey: true }); await settle(); key("z", { metaKey: true }); await settle(); check("step by step", meta.bpm === was);
  key("z", { metaKey: true }); await sleep(200); check("to where it had no beats", !Sketch.on && Ideas.shown && played.free === true && q("#idea .strip").length > 0);
  Ideas.open(false);

  // Claude.
  let text = ""; const send = Transport.answer; Transport.answer = (id, ok, t) => text = (ok ? "" : "error: ") + t;
  const claude = async (tool, args = {}) => { await Claude.answer({ id: 0, tool, args }); await settle(); log(`\n> ${tool} ${JSON.stringify(args)}\n${text}`.replace(/reading \d+/, "reading …")); };
  const second = await Ideas.keep({ name: "Answer", source: "voice", key: 0, bpm: 90, meters: [[0, 4, 4]], notes: [note(0, 1920, 67), note(1920, 3840, 65)] });
  $("claude").click(); await claude("show_ideas", { idea: "Answer" }); await claude("write_music", { title: "wrote a turn", bars: [{ track: 1, bar: 1, notes: "1 G4 1; 2 A4 1; 3 F4 2" }] });
  await claude("look_at_piece"); await claude("read_music", { from_bar: 1, to_bar: 1 });
  await claude("write_music", { title: "wrote a turn", bars: [{ track: 1, bar: 1, notes: "1 G4 1; 2 A4 1; 3 F4 2" }] });
  check("Claude wrote into the idea, in yellow", q("#overlay .claude").length > 0 && music(Ideas.get(second.id).notes) !== "0-1920:67 1920-3840:65"); log(music(tracks[0]));
  await claude("take_back"); check("taken back", music((await disk(second.id)).notes) === "0-1920:67 1920-3840:65");
  await claude("show_music", { score: true }); check("the score is back", !Sketch.on && JSON.stringify(tracks) === score);
  await claude("show_ideas", { idea: "Answer" }); await claude("lay_idea", { idea: "Answer", bar: 1 }); check("laying it goes back to the score", !Sketch.on && Laid.list().length === 1);
  $("claude").click(); Transport.answer = send;
  Ideas.open(true, second.id); press("#ideabar", "Delete"); await sleep(200); check("deleted, the board shows", Ideas.shown && !Sketch.on && !Ideas.get(second.id));
  check("nothing went wrong", msg() === "", msg());
  post({ do: "quit" });
});
