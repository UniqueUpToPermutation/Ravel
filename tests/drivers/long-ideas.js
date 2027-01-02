// An idea that lasts for half an hour: only its beginning shows, and everything stays possible and quick.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1] && pos); await sleep(300);
  const check = (name, ok, got) => log((ok ? "yes " : "NO  ") + name + (ok || got === undefined ? "" : ": " + JSON.stringify(got)));
  const q = s => [...document.querySelectorAll(s)], press = (box, text) => { const b = q(box + " button").find(b => b.textContent.startsWith(text)); if (b) b.click(); else log("NO BUTTON " + text); };
  const BARS = 675, notes = [];
  for (let b = 0; b < BARS; b++) for (let e = 0; e < 8; e++) { const at = b * 3840 + e * 480; notes.push([at, at + 480, 60 + (b + e) % 12, "", [], -1, null, null, null, null]); if (!(e % 2)) notes.push([at, at + 960, 40 + b % 12, "", [], -1, null, null, null, null]); }
  const rate = 16000, sound = new ArrayBuffer(44 + 120 * rate * 2), v = new DataView(sound), words = (at, s) => [...s].forEach((c, k) => v.setUint8(at + k, c.charCodeAt(0)));
  words(0, "RIFF"); v.setUint32(4, sound.byteLength - 8, true); words(8, "WAVEfmt "); [[16, 16, 4], [20, 1, 2], [22, 1, 2], [24, rate, 4], [28, rate * 2, 4], [32, 2, 2], [34, 16, 2]].forEach(([at, x, n]) => n === 4 ? v.setUint32(at, x, true) : v.setUint16(at, x, true));
  words(36, "data"); v.setUint32(40, sound.byteLength - 44, true); for (let k = 44; k < sound.byteLength; k += 997) v.setUint8(k, k % 251);

  const idea = await Ideas.keep({ name: "Half an hour", source: "piano", key: 0, bpm: 90, meters: [[0, 4, 4], [20, 3, 4]], notes, recording: { data: sound, type: "audio/wav", seconds: 120 } });
  const back = new Uint8Array(await (await fetch("/recording/" + idea.id)).arrayBuffer()), sent = new Uint8Array(sound);
  check("the recording arrives whole, in pieces", back.length === sent.length && back.every((x, k) => x === sent[k]), back.length);

  $("b-ideas").click(); await sleep(150);
  const card = document.querySelector(`.card[data-id="${idea.id}"]`);
  check("its card is small and shows only the beginning", card.offsetWidth < 520 && card.offsetHeight < 260 && !!card.querySelector(".more") && card.querySelectorAll(".abcjs-note").length < 60, [card.offsetWidth, card.offsetHeight]);
  log("card: " + card.querySelector(".meta").textContent);
  press(`.card[data-id="${idea.id}"]`, "Open"); await sleep(100);
  const page = document.querySelector("#idea main"), first = q("#idea .paper").length;
  check("opened, only the beginning is drawn", first <= 2, first);
  for (let k = 0; k < 3; k++) { page.scrollTop = page.scrollHeight; await sleep(150); }
  check("and more on the way down", q("#idea .paper").length > first);
  const lines = q("#idea .abcjs-bar-number").map(e => +e.textContent);
  check("its lines are numbered, on through the pages", lines.length > 9 && lines.every((n, k) => !k || n > lines[k - 1] && n - lines[k - 1] < 12), lines);
  press("#idea", "Hear it"); await sleep(200); check("it plays", Sound.on); Sound.stop();
  press("#idea", "Hear the recording"); await sleep(600); check("so does the recording", Sound.on, msg()); Sound.stop();

  $("b-score").click(); Laid.lay(idea.id, 3840); await settle(); await sleep(150);
  const bars = () => { const x = Laid.list()[0]; return x.idea.bars.join("/") + " over ticks " + x.at + " to " + x.to + ", " + x.idea.notes.length + " notes"; };
  log("laid: " + bars()); log("strip: " + document.querySelector("#laid .what").textContent);
  check("the score doesn't grow to its length", view.measures.length < 30, view.measures.length);
  press("#laid", "Bars"); press("#laidmenu", "Later"); await settle(); log("later: " + bars());
  const [a] = q("#laidmenu input"); a.value = 600; a.onchange(); await settle(); log("from 600: " + bars());
  q("#laidmenu input")[1].value = 603; q("#laidmenu input")[1].onchange(); await settle(); log("to 603: " + bars());
  check("its notes are those of these bars", Laid.list()[0].idea.notes.every(n => n[0] >= 0 && n[1] <= Laid.list()[0].idea.length));
  press("#laid", "Directions"); document.querySelector("#laidmenu textarea").value = "Flute alone"; press("#laidmenu", "Add"); await sleep(50);
  const d = Ideas.get(idea.id).directions[0]; log("direction in the idea: " + [d.from, d.to]);
  check("it shows over these bars", q(".lane .direction").length === 1);
  press("#laid", "Bars"); press("#laidmenu", "← Earlier"); await settle(); check("and not over others", !q(".lane .direction").length && Ideas.get(idea.id).directions.length === 1);
  log("kept in the piece: " + JSON.stringify(Settings.ideas().map(({ id, ...x }) => x)));
  $("claude").click(); let heard = ""; const send = Transport.answer; Transport.answer = (id, ok, text) => heard = text;
  await Claude.answer({ id: 0, tool: "read_idea", args: { from_bar: 3, to_bar: 3 } }); log(heard); Transport.answer = send; $("claude").click();
  check("nothing went wrong", msg() === "", msg());
  post({ do: "quit" });
});
