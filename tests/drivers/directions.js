// Directions for Claude over an idea: written, changed, read by Claude with the idea, and the parts it writes.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1] && pos); await sleep(300);
  const check = (name, ok, got) => log((ok ? "yes " : "NO  ") + name + (ok || got === undefined ? "" : ": " + JSON.stringify(got)));
  const q = s => [...document.querySelectorAll(s)], press = (box, text) => { const b = q(box + " button").find(b => b.textContent.startsWith(text)); if (b) b.click(); else log("NO BUTTON " + text); };
  const disk = async () => { await sleep(150); return (await Transport.request({ do: "ideas", what: "load" })).ideas; };
  let heard = null; const sent = [], send = Transport.answer, chat = Transport.chat;
  Transport.answer = (id, ok, text) => heard = (ok ? "" : "error: ") + text; Transport.chat = (what, more) => sent.push([what, more]);
  const claude = async (tool, args = {}) => { await Claude.answer({ id: 0, tool, args }); return heard; };
  const write = (text, from, to) => { const [a, b] = q("#laidmenu select"); document.querySelector("#laidmenu textarea").value = text; if (from) { a.value = from - 1; a.onchange(); b.value = to - 1; b.onchange(); } };

  const note = (on, off, pitch) => [on * 960, off * 960, pitch, "", [], -1, null, null, null, null];
  const idea = await Ideas.keep({ name: "Rising thirds", source: "piano", key: 1, bpm: 60, meters: [[0, 4, 4]], notes: [note(0, 2, 67), note(0, 2, 71), note(2, 4, 69), note(2, 4, 72), note(4, 8, 71), note(4, 8, 74), note(0, 8, 43)] });
  await Ideas.keep({ name: "Secret", source: "voice", key: 0, bpm: 60, meters: [[0, 4, 4]], notes: [note(0, 4, 61)] });
  log(await claude("read_idea")); $("claude").click(); log(await claude("read_idea"));
  Laid.lay(idea.id, 2 * 3840); await settle(); await sleep(150);
  check("an idea without directions can be read", /no directions/.test(await claude("read_idea")));

  press("#laid", "Directions for Claude"); check("the menu opens for the whole idea", q("#laidmenu select").map(s => +s.value + 1).join() === "3,4");
  write("Strings alone,  very soft", 3, 3); press("#laidmenu", "Add"); write("Add the line above it"); press("#laidmenu", "Add"); await sleep(50);
  check("they show over their bars", q(".lane .direction").length === 2);
  const r = q(".lane .direction").map(e => e.getBoundingClientRect()), lane = document.querySelector(".lane").getBoundingClientRect(), tag = document.querySelector(".lane .tag").getBoundingClientRect();
  check("without covering each other, the idea or its name", r.every(a => a.bottom <= lane.top && tag.bottom <= a.top) && (r[0].right <= r[1].left + 1 || r[0].bottom <= r[1].top || r[1].bottom <= r[0].top));
  check("all in sight", tag.top >= $("desk").getBoundingClientRect().top, tag.top);
  check("they are kept with the idea, not in the project", (await disk()).find(i => i.id === idea.id).directions.length === 2 && !JSON.stringify(Settings.ideas()).includes("Strings"));
  q(".lane .direction").find(b => /^Strings/.test(b.textContent)).click(); write("Strings alone, loud", 4, 4); press("#laidmenu", "Save"); await sleep(50);
  log("now: " + Ideas.get(idea.id).directions.map(d => [d.from, d.to, d.text].join(" ")).join(" | "));
  log(await claude("read_idea")); log((await claude("look_at_piece")).split("\n").filter(l => /idea/.test(l)).join("\n"));
  check("Claude hears nothing of the board", !/Secret/.test(await claude("read_idea") + await claude("look_at_piece")));

  const full = Object.keys(tracks).find(i => tracks[i].some(n => n[0] < 3840));
  log("bar 1 without reading it: " + await claude("write_music", { title: "too early", bars: [{ track: +full + 1, bar: 1, notes: "1 C4 4" }] }));
  press("#laidmenu", "Orchestrate"); log("request: " + JSON.stringify(sent)); await sleep(50);
  log(await claude("write_music", { title: "orchestrated the idea", bars: [{ track: 1, bar: 3, notes: "1 B4 2 [p]; 3 C5 2" }, { track: 2, bar: 3, notes: "1 G2 4" }, { track: 1, bar: 4, notes: "1 D5 4" }] })); await settle(); await sleep(200);
  check("its parts are in the score, in yellow, and the idea stays", !$("strip").hidden && q("#overlay .claude").length > 0 && q("#paper .idea .abcjs-notehead").length > 0 && Editor.changes().length === 1);
  press("#strip", "Undo"); await settle(); await sleep(100); check("and go as one step", !tracks[1].length && !Editor.changes().length);

  Laid.lay(idea.id, 0); await settle(); await sleep(100); log("moved to bar 1: " + /The user's directions[^]*/.exec(await claude("read_idea"))[0].replace(/\n/g, " | "));
  q(".lane .tag")[0].click(); press("#laid", "Directions for Claude"); while (q("#laidmenu .pair .off").length) q("#laidmenu .pair .off")[0].click();
  check("removed again", !q(".lane .direction").length && !(await disk()).find(i => i.id === idea.id).directions.length);
  key("Escape"); $("claude").click(); log(await claude("read_idea"));
  check("nothing went wrong", msg() === "", msg());
  Transport.answer = send; Transport.chat = chat; post({ do: "quit" });
});
