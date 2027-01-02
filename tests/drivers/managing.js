// Claude changes settings, chords and the board of ideas, and the user undoes it.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1] && pos);
  const strip = $("strip"), [, , back, keep] = strip.querySelectorAll("button"), pause = async () => { await settle(); await sleep(150); };
  let said = null;
  Transport.answer = (id, ok, text) => said = (ok ? "" : "error: ") + text;
  const call = async (tool, args = {}) => { said = null; await Claude.answer({ id: 1, tool, args }); await pause(); return said; };
  const show = async (tool, args) => log(`\n> ${tool} ${JSON.stringify(args || {})}\n${(await call(tool, args)).replace(/, at \d+, \d+/g, ", at (place)").replace(/20\d\d-\d\d-\d\d/g, "(today)")}`), first = async (tool, args) => log(`\n> ${tool} ${JSON.stringify(args || {})}\n${(await call(tool, args)).split("\n")[0]}`);
  const check = (name, ok, got) => log((ok ? "yes " : "NO  ") + name + (ok || got === undefined ? "" : ": " + JSON.stringify(got)));
  const undo = async () => { back.click(); await pause(); }, last = () => strip.hidden ? "hidden" : strip.querySelector(".what").textContent;
  const disk = async () => { await sleep(150); const r = JSON.parse(JSON.stringify(saved)); return { ideas: Object.values(r.ideas).sort(), texts: (r.board?.texts || []).map(t => t.text) }; };
  // What is on the disk, by what was sent there, as asking for it would empty the bin.
  const saved = { ideas: {}, board: null }, bin = {}, request = Transport.request;
  Transport.request = async m => { const r = await request(m); if (m.do === "ideas" && r.ok) { const { what } = m;
    if (what === "save") saved.ideas[m.idea.id] = m.idea.name; if (what === "board") saved.board = m.board;
    if (what === "delete") { bin[m.idea] = saved.ideas[m.idea]; delete saved.ideas[m.idea]; } if (what === "restore") saved.ideas[m.idea] = bin[m.idea]; } return r; };
  $("claude").click();
  const violin = JSON.stringify(tracks[0]);

  await show("change_settings");
  const before = await call("change_settings");
  await first("change_settings", { key: "B minor", shortest_note: 32, lyrics: true, roman_numerals: true, clefs: [{ track: 2, clef: "bass" }], harmony_tracks: [1], layout: "pages", zoom: "80", follow_playback: false });
  log(await call("change_settings")); log("strip: " + last());
  await undo(); check("all of it goes as one step", await call("change_settings") === before, await call("change_settings"));
  $("b-redo").click(); await pause(); check("and comes back", $("key").value === "2" && $("pages").checked && Settings.clef(1) === "bass");
  $("key").value = "1"; $("key").dispatchEvent(new Event("change")); await undo();
  check("a choice of the user's stays", $("key").value === "1" && !$("pages").checked && Settings.clef(1) === "auto", [$("key").value, $("pages").checked, Settings.clef(1)]);
  for (const a of [{ key: "H major" }, { key: "G# major" }, { zoom: "9" }, { clefs: [{ track: 9, clef: "bass" }] }, { lyrics: "yes" }]) await first("change_settings", a);

  await call("change_settings", { roman_numerals: true }); keep.click();
  await show("correct_harmony", { corrections: [{ from_bar: 1, to_quarter: 3, chord: "Em7" }, { from_bar: 2, chord: "C/E", key: "A dorian" }] });
  await undo(); check("the readings are gone", !Settings.readings().length);
  for (const c of [{ from_bar: 1, chord: "Gsus" }, { from_bar: 1 }, { from_bar: 1, from_quarter: 3, to_quarter: 2, chord: "G" }]) await first("correct_harmony", { corrections: [c] });

  await show("look_at_ideas");
  await show("keep_idea", { from_bar: 1, to_bar: 1, tracks: [1], name: "Opening" }); await show("keep_idea", { from_bar: 1, to_bar: 2 });
  log(JSON.stringify(await disk())); await undo(); log("undone " + JSON.stringify(await disk())); $("b-redo").click(); await pause(); log("redone " + JSON.stringify(await disk()));
  await first("change_idea", { idea: "opening", name: "First bar" }); await first("read_idea", { idea: "First bar" }); await undo(); check("has its old name", !!Ideas.all().find(i => i.name === "Opening"));
  await show("read_idea", { idea: "Opening" });
  await show("lay_idea", { idea: "Opening", bar: 2 }); check("lies there", Laid.list().length === 1 && document.querySelectorAll(".lane").length === 1);
  await show("lay_idea", { idea: "Opening", semitones: -12, speed: 2, beat: 3 }); await show("lay_idea", { idea: "Bars 1–2", bar: 2 });
  await show("direct_idea", { idea: "Opening", directions: [{ from_bar: 2, text: "Strings alone" }] }); await first("direct_idea", { idea: "Opening", directions: [{ from_bar: 7, text: "x" }] });
  check("the direction shows", document.querySelector(".lane .direction")?.textContent === "Strings alone");
  await show("copy_idea", { idea: "Opening", track: 2, line: "top" }); check("in yellow", document.querySelectorAll("#overlay .claude").length > 0);
  log("strip: " + last()); await undo(); await undo(); check("no direction", !document.querySelector(".lane .direction")); await undo(); check("as it was laid", Laid.list()[0].speed === 1 && Laid.list()[0].at === 3840, Laid.list()[0]); await undo(); check("off again", !Laid.list().length);
  await call("lay_idea", { idea: "Opening", bar: 1 }); await show("lay_idea", { idea: "Opening", off: true }); await undo(); check("lies there again", Laid.list().length === 1);

  await show("show_ideas"); check("the board is open, with the switch in sight", Ideas.shown && $("claude").offsetWidth > 0);
  await show("arrange_board", { add: [{ kind: "heading", text: "Slow movement", x: 40, y: 20 }, { kind: "note", text: "Try the oboe" }], move: [{ idea: "Opening", x: 40, y: 80 }] });
  log(JSON.stringify((await disk()).texts) + " " + [...document.querySelectorAll("#board .jotting")].map(e => e.textContent).join(", ") + " | " + $("said").textContent);
  await first("arrange_board", { change: [{ number: 1, text: "Finale" }], remove: [2] }); log(JSON.stringify((await disk()).texts));
  $("said").querySelector("button").click(); await pause(); log("undone on the board " + JSON.stringify((await disk()).texts));
  await first("change_idea", { idea: "Opening", delete: true }); log(JSON.stringify((await disk()).ideas)); await show("undo"); log(JSON.stringify((await disk()).ideas));
  await first("show_ideas", { idea: "Opening" }); await first("play", { idea: "Opening" }); check("sounds", Sound.on); await first("play", { action: "stop" }); check("silent", !Sound.on); await first("show_music", { score: true });
  await first("show_music", { from_bar: 1 }); check("back at the score", !Ideas.shown);
  await first("change_idea", { idea: "Nothing" }); await first("refresh");
  check("the music is as it was", JSON.stringify(tracks[0]) === violin && !tracks[1].length); check("nothing went wrong", msg() === "", msg());
  log((await call("look_at_ideas")).split("\n").filter(l => /^"/.test(l)).map(l => l.slice(0, 12)).join(" ")); log("done"); post({ do: "quit" });
});
