// Claude writes into the score of the simulated host, and the user plays, keeps and undoes it.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1] && pos);
  const strip = $("strip"), [, play, back, keep] = strip.querySelectorAll("button"), pause = async () => { await settle(); await sleep(150); };
  let said = null;
  Transport.answer = (id, ok, text) => said = (ok ? "" : "error: ") + text;
  const call = async (tool, args = {}) => { said = null; await Claude.answer({ id: 1, tool, args }); await pause(); return said; };
  const tell = (name, text) => log(`\n> ${name}\n${text}`), line = text => text.split("\n")[0];
  const held = i => JSON.stringify(tracks[i].map(n => [n[0], n[1], n[2], n[4].join("+"), n[6], n[7], n[8], n[9]]));
  const marks = () => `marked ${document.querySelectorAll("#overlay .claude").length}, strip: ${strip.hidden ? "hidden" : strip.querySelector(".what").textContent}`;
  const write = (title, ...bars) => call("write_music", { title, bars: bars.map(([track, bar, notes]) => ({ track, bar, notes })) });

  tell("switched off", await write("added notes", [2, 1, "1 C5 1"]));
  $("claude").click();
  const violin = held(0);
  tell("before looking", line(await write("added notes", [2, 1, "1 C5 1"])));
  await call("look_at_piece");
  tell("bar not read", line(await write("changed the violin", [1, 1, "1 G4 4"])));
  const first = await call("read_music", { from_bar: 1, to_bar: 2, tracks: [1] }); tell("read", first.replace(/reading \d+/, "reading N"));

  // What was read can be written back without changing anything, down to the details the words leave out.
  const own = k => first.split(`\nBar ${k}`)[1].split("\n")[1].replace(/^1: /, "");
  tell("the same again", await write("wrote the same", [1, 1, own(1)], [1, 2, own(2)]));
  log("nothing lost " + (held(0) === violin) + ", " + marks());

  tell("a new part", await write("Claude added a flute part in bars 1 to 3.", [2, 1, "1 B4 2 [p, slur]; 3 C5+E5 1; 4 A#4 0.333; 4.333 B4 0.333; 4.667 C5 0.333"], [2, 2, "1 D5 3.5 [crescendo]"], [2, 3, "1 G4 4 [mf, tenuto]; 2 Bb3 2"]));
  log(marks() + ", editing " + Editor.on);
  tell("one note changed", await write("raised a note", [1, 1, own(1).replace("A4", "B4")]));
  log(marks() + ", other notes kept " + (held(0).split("],[").filter((x, k) => x !== violin.split("],[")[k]).length === 1));

  play.click(); await until(() => pos.playing, 3000); log("plays " + pos.playing);
  key(" "); await until(() => !pos.playing, 3000); await pause();
  back.click(); await pause(); log("undo takes back the last " + (held(0) === violin) + ", " + marks());

  // The user edits what Claude wrote, and Claude doesn't overwrite it.
  Editor.select([{ track: 1, raw: tracks[1][0] }]); key("ArrowUp"); await pause();
  tell("after the user's edit", line(await write("changed the flute", [2, 1, "silent"])));
  tell("taken back", await call("take_back")); log("left " + held(1) + ", " + marks());
  tell("again", await call("take_back"));
  key("z", { metaKey: true }); await pause(); key("z", { metaKey: true }); await pause(); key("z", { metaKey: true }); await pause();
  log("the user undoes everything " + (tracks[1].length === 0 && held(0) === violin) + ", " + marks());

  tell("markings", await call("mark_music", { title: "made the violin grow", tracks: [1], from_bar: 1, to_bar: 2, from_quarter: 2, to_quarter: 1, dynamic: "p", dynamic_to: "f", add: ["tenuto"], remove: ["staccato", "pizzicato"] }));
  keep.click(); log(marks()); tell("kept", await call("take_back"));
  key("z", { metaKey: true }); await pause(); log("undone with the keyboard " + (held(0) === violin) + ", " + marks());
  key("z", { metaKey: true, shiftKey: true }); await pause(); log("redone, " + marks()); key("z", { metaKey: true }); await pause();
  await call("read_music", { from_bar: 1, to_bar: 2 });
  await write("added a flute note", [2, 1, "1 C5 1"]); key("z", { metaKey: true }); await pause(); log("undone with the keyboard, " + marks());
  key("z", { metaKey: true, shiftKey: true }); await pause(); log("redone, " + marks()); back.click(); await pause();

  for (const notes of ["1 H4 1", "5 C4 1", "1 C4", "1 C4 1 [loud]", '1 C4 1 [lyric "la"]', "1 C4 2; 2 C4 1", "1 C10 1"]) tell(notes, line(await write("tried", [2, 1, notes])));
  tell("no such track", line(await write("tried", [9, 1, "1 C4 1"]))); tell("no title", line(await write("", [2, 1, "1 C4 1"])));
  tell("twice", line(await write("tried", [2, 1, "1 C4 1"], [2, 1, "1 D4 1"])));
  tell("no such marking", line(await call("mark_music", { title: "tried", tracks: [1], from_bar: 1, to_bar: 1, add: ["loud"] })));
  tell("no notes", line(await call("mark_music", { title: "tried", tracks: [2], from_bar: 1, to_bar: 1, dynamic: "p" })));
  tell("too much", line(await write("tried", ...Array.from({ length: 40 }, (x, k) => [2, k + 1, Array.from({ length: 16 }, (y, j) => `${1 + j / 4} C5 0.25`).join("; ")]))));
  log("nothing changed by these " + (held(0) === violin && !tracks[1].length) + ", " + marks());

  // The host refuses a part, all of it, or doesn't answer.
  const edit = Transport.edit, refuse = some => { Transport.edit = async ops => { const r = await edit(some(ops)); return { ...r, errors: ["add: no"] }; }; };
  refuse(ops => ops.slice(0, 1)); tell("refused in part", await write("added two notes", [2, 1, "1 C4 1; 2 D4 1"])); log(marks()); back.click(); await pause(); log("taken back " + !tracks[1].length);
  refuse(ops => [{ k: "read" }]); tell("refused", line(await write("added a note", [2, 1, "1 C4 1"]))); log(marks());
  Transport.edit = async () => ({ ok: false, errors: [], tracks: [], reason: "Instrument X isn't open." });
  tell("no answer", await write("added a note", [2, 1, "1 C4 1"])); log(marks() + ", nothing left behind " + !tracks[1].length);
  Transport.edit = edit;
  Editor.linked({ t: "link", allow: false, clipboard: "unused" }); tell("editing is off there", await write("added a note", [2, 1, "1 C4 1"])); Editor.linked({ t: "link", allow: true, clipboard: "readable" });
  await write("added a low note", [2, 1, "1 C4 1"]); receive({ ...meta, file: "Other.ixp" }); await sleep(100);
  log("another project, " + marks()); tell("needs a look", line(await write("tried", [2, 1, "1 C4 1"])));
  log("done"); post({ do: "quit" });
});
