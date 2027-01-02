// More of what Claude can do, besides the notes: settings, chords and keys, and the user's ideas.
// claude.js calls this with what the tools share. Every change here is one step to undo, and is
// put back only where the user hasn't chosen something else since.
const Conducting = ({ Problem, piece, old, number, range, listed, plural, trackAt, nameOf, barsOf, barAt, bigEnough, split, bar, pitch, told, done, harmony, LONG, Q }) => {
  // For comparing what the host keeps, as it may keep fields in another order.
  const plain = list => JSON.stringify(list, (k, v) => v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(f => [f, v[f]])) : v);
  // A value that changed from "was" to "now", for Editor.proposeDone.
  const swap = (get, put, was, now) => i => { if (get(i) !== now) return null; put(was, i); return swap(get, put, now, was); };
  const fire = id => $(id).dispatchEvent(new Event("change"));
  const free = () => { if (Editor.drafting) throw new Problem(Editor.WAITING); };

  // ---- Settings ----

  const LETTERS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const pitchClass = (letter, signs) => ((LETTERS[letter.toUpperCase()] + [...signs].reduce((a, c) => a + (/[#♯]/.test(c) ? 1 : -1), 0)) % 12 + 12) % 12;
  const keyOf = text => {
    const m = /^\s*([A-Ga-g])([#♯b♭]*)\s*(major|minor|dorian|phrygian|lydian|mixolydian)\s*$/i.exec(String(text));
    if (!m) throw new Problem(`"${text}" isn't a key. Write it like "D major", "F# minor" or "A dorian".`);
    return { tonic: pitchClass(m[1], m[2]), mode: m[3].toLowerCase(), name: m[1].toUpperCase() + m[2] };
  };
  function sharpsOf(text) {
    const { mode, name } = keyOf(text), fifths = { F: -1, C: 0, G: 1, D: 2, A: 3, E: 4, B: 5 };
    const k = fifths[name[0]] + [...name.slice(1)].reduce((a, c) => a + (/[#♯]/.test(c) ? 7 : -7), 0) + Harmony.MODES[mode];
    if (Math.abs(k) > 7) throw new Problem(`${text} needs more than seven sharps or flats. Use its other name.`);
    return String(k);
  }

  const boxes = { triplets: "triplets", combine_players: "combine", dynamics: "dynamics", lyrics: "lyrics", roman_numerals: "harmonybar", harmony_staves: "staveson",
    every_note: "everynote", dissonances: "dissonances", resolutions: "resolutions" };
  const WORDS = { triplets: "recognizing triplets", combine_players: "combining players", dynamics: "dynamics", lyrics: "lyrics", roman_numerals: "Roman numerals", harmony_staves: "harmony staves",
    every_note: "every note on the harmony staves", dissonances: "dissonances", resolutions: "resolutions", follow_playback: "following playback", hear_notes: "hearing notes", sound_output: "sound output" };
  const CLEFS = ["auto", "treble", "bass", "alto", "tenor", "grand"];
  const read = id => $(id)[Settings.field(id)];
  const choose = (v, id) => { Editor.reset(); Settings.change(id, v); render(); };
  const lay = v => { if (!$(v).checked) { $(v).checked = true; fire(v); } }, layout = () => $("pages").checked ? "pages" : "panorama";
  const zoom = v => { const r = desk.getBoundingClientRect(); if (view) zoomTo(v, r.left + r.width / 2, r.top + r.height / 2); else localStorage[zoomKey()] = v; };
  const hears = () => localStorage.hear !== "off", hear = v => { if (hears() !== v) $("b-hear").click(); };

  function settings() {
    const key = $("key").value, on = i => Settings.clef(i), pitched = meta.tracks.map((t, i) => i).filter(i => Harmony.pitched(meta.tracks[i])), yes = v => v ? "on" : "off";
    return ["Settings now:", "key: " + (key === "auto" ? "auto" : `${Score.KEYS[key]} major or its relative minor`), `shortest_note: ${3840 / $("grid").value}`,
      ...Object.keys(boxes).map(k => `${k}: ${yes(read(boxes[k]))}`), `layout: ${layout()}`, `zoom: ${zoomSetting() === "fit" ? "fit" : Math.round(zoomSetting() * 100)}`,
      `follow_playback: ${yes($("follow").checked)}`, `hear_notes: ${yes(hears())}`, `sound_output: ${Devices.output() || "computer"}`, `editing: ${yes(Editor.on)}`,
      "clefs: " + (meta.tracks.map((t, i) => i).filter(i => on(i) !== "auto").map(i => `${nameOf(i)}: ${on(i)}`).join("; ") || "all auto"),
      "harmony_tracks: " + (pitched.every(i => !Settings.apart(i)) ? "all" : pitched.filter(i => !Settings.apart(i)).map(i => i + 1).join(", "))].join("\n");
  }

  async function change_settings(args) {
    await piece();
    if (!Object.keys(args).length) return settings();
    free();
    const jobs = [], said = [];
    const job = (words, get, put, now, i) => { if (get(i) !== now) { jobs.push({ get, put, now, i }); said.push(words); } };
    const piecewise = (id, now, words) => job(words, () => read(id), v => choose(v, id), now);
    const flag = (name, v) => { if (typeof v !== "boolean") throw new Problem(`${name} must be true or false.`); return v; };
    if (args.key !== undefined) piecewise("key", args.key === "auto" ? "auto" : sharpsOf(args.key), args.key === "auto" ? "let Ravel find the key" : `set the key to ${args.key}`);
    if (args.shortest_note !== undefined) {
      if (![8, 16, 32].includes(args.shortest_note)) throw new Problem("shortest_note must be 8, 16 or 32.");
      piecewise("grid", String(3840 / args.shortest_note), `set the shortest note to ${{ 8: "an 8th", 16: "a 16th", 32: "a 32nd" }[args.shortest_note]}`);
    }
    for (const name in boxes) if (args[name] !== undefined) piecewise(boxes[name], flag(name, args[name]), `turned ${args[name] ? "on" : "off"} ${WORDS[name]}`);
    const names = [];
    for (const { track, clef } of args.clefs || []) {
      const i = trackAt(track);
      if (!CLEFS.includes(clef)) throw new Problem(`clef must be one of ${CLEFS.join(", ")}.`);
      // Tracks that share a staff share its clef.
      for (const k of new Set([i, ...(view ? view.voices.filter(v => v.tracks.includes(i)).flatMap(v => v.tracks) : [])])) if (Settings.clef(k) !== clef) {
        jobs.push({ get: i => Settings.clef(i), put: (v, i) => { Settings.changeClef([i], v); render(); }, now: clef, i: k }); names.push(nameOf(k).replace(/^\d+\. /, ""));
      }
    }
    if (names.length) said.push("changed the clef of " + listed([...new Set(names)]));
    if (args.harmony_tracks !== undefined) {
      const list = args.harmony_tracks.map(trackAt), before = jobs.length;
      for (const i of meta.tracks.keys()) if (Harmony.pitched(meta.tracks[i]) && Settings.apart(i) === list.includes(i))
        jobs.push({ get: i => Settings.apart(i), put: (v, i) => { Settings.setApart(i, v); render(); }, now: !list.includes(i), i });
      if (jobs.length > before) said.push("chose the tracks of the harmony staves");
    }
    if (args.layout !== undefined) { if (!["panorama", "pages"].includes(args.layout)) throw new Problem("layout must be panorama or pages."); job(`switched to ${args.layout}`, layout, lay, args.layout); }
    if (args.zoom !== undefined) {
      const z = String(args.zoom).trim().replace(/%$/, ""), v = z === "fit" ? "fit" : String(z / 100);
      if (v !== "fit" && !(v >= 0.2 && v <= 4)) throw new Problem('zoom must be "fit" or a percentage from 20 to 400.');
      job(v === "fit" ? "fitted the zoom" : `zoomed to ${z}%`, zoomSetting, zoom, v);
    }
    if (args.follow_playback !== undefined) job(`turned ${args.follow_playback ? "on" : "off"} ${WORDS.follow_playback}`, () => $("follow").checked, v => { $("follow").checked = v; }, flag("follow_playback", args.follow_playback));
    if (args.hear_notes !== undefined) job(`turned ${args.hear_notes ? "on" : "off"} ${WORDS.hear_notes}`, hears, hear, flag("hear_notes", args.hear_notes));
    if (args.sound_output !== undefined) {
      const name = args.sound_output === "computer" ? "" : args.sound_output;
      if (name && !Devices.outputs) throw new Problem("Ravel doesn't know the names of the outputs yet. Ask the user to open Settings in Ravel and press Test beside the microphone once.");
      if (name && !Devices.outputs.includes(name)) throw new Problem(Devices.outputs.length ? `There is no such output. sound_output can be computer, ${Devices.outputs.join(", ")}.` : "This computer doesn't let Ravel choose the output.");
      job(name ? `set the sound output to ${name}` : "set the sound output to the computer's own", () => localStorage.output || "", v => { Devices.chooseOutput(v); }, name);
    }
    if (args.editing !== undefined && flag("editing", args.editing) !== Editor.on) { if (Ideas.shown) Ideas.open(false); $("b-edit").click(); if (!jobs.length) return settings(); }
    if (!jobs.length) return "Nothing changed: it is set like that already.\n" + settings();
    const backs = jobs.map(({ get, put, now, i }) => { const was = get(i); put(now, i); return i === undefined ? swap(get, put, was, now) : { i, run: swap(get, put, was, now) }; }).reverse();
    const note = $("message").textContent;
    return done(listed(said), backs) + (note ? ` Ravel says: ${note}` : "") + "\n" + settings();
  }

  // ---- Chords and keys ----

  const KINDS = [[/^(maj|major|M)?$/, "major"], [/^(m|min|minor|-)$/, "minor"], [/^(dim|diminished|°|o)$/, "diminished"], [/^(aug|augmented|\+)$/, "augmented"], [/^(7|dom7)$/, "dominant7"],
    [/^(maj7|M7|major7|Δ7?)$/, "major7"], [/^(m7|min7|minor7|-7)$/, "minor7"], [/^(m7b5|m7♭5|min7b5|ø7?|half-?dim7?)$/, "half-diminished7"], [/^(dim7|°7|o7|diminished7)$/, "diminished7"], [/^9$/, "dominant9"]];
  function chordOf(text) {
    if (text === "none") return { none: true };
    const m = /^\s*([A-G])([#♯b♭]*)\s*(.*?)(?:\/[A-G][#♯b♭]*)?\s*$/.exec(String(text)), kind = m && KINDS.find(([r]) => r.test(m[3].replace(/\s+/g, "")));
    if (!kind) throw new Problem(`Ravel can't name "${text}". It knows chords like G, Gm, Gdim, Gaug, G7, Gmaj7, Gm7, Gm7b5, Gdim7 and G9. The bass comes from the notes.`);
    return { root: pitchClass(m[1], m[2]), quality: kind[1] };
  }

  async function correct_harmony({ corrections }) {
    const p = await piece(); free();
    if (!Array.isArray(corrections) || !corrections.length) throw new Problem("Give at least one correction.");
    let first = Infinity, last = 0;
    const list = corrections.map(c => {
      const [a, b] = barsOf(p, { from_bar: c.from_bar, to_bar: c.to_bar ?? c.from_bar }), from = p.bars[a].start + Math.round(((c.from_quarter || 1) - 1) * Q), to = c.to_quarter ? p.bars[b].start + Math.round((c.to_quarter - 1) * Q) : p.bars[b].end;
      if (!(from < to) || from >= p.bars[a].end || to > p.bars[b].end) throw new Problem(`There is nothing from quarter ${c.from_quarter || 1} of bar ${a + 1} to ${c.to_quarter ? `quarter ${c.to_quarter}` : "the end"} of bar ${b + 1}.`);
      if (c.chord === undefined && c.key === undefined) throw new Problem("Give a chord or a key for each correction.");
      first = Math.min(first, a); last = Math.max(last, b);
      return { from, to, ...(c.chord === undefined ? {} : { chord: c.chord === "auto" ? null : chordOf(c.chord) }), ...(c.key === undefined ? {} : { key: c.key === "auto" ? null : (({ tonic, mode }) => ({ tonic, mode }))(keyOf(c.key)) }) };
    });
    const get = () => plain(Settings.readings()), put = v => { Settings.changeReadings(JSON.parse(v)); Numerals.update(); }, was = get();
    Numerals.correct(list);
    const now = get(), where = range("bar", first + 1, last + 1);
    if (now === was) return "Nothing changed: Ravel reads it like that already.";
    return done(`corrected the harmony in ${where}`, [swap(get, put, was, now)]) + (read("harmonybar") ? "" : " The user sees chords only while Roman numerals are on, in change_settings.") + "\n" + await harmony({ from_bar: first + 1, to_bar: last + 1 });
  }

  // ---- Ideas ----

  async function board() {
    if (!Ideas.loaded) await Ideas.load();
    if (!Ideas.loaded) throw new Problem("The board of ideas couldn't be opened.");
  }
  async function ideaAt(name) {
    await board();
    const all = Ideas.all(), same = all.filter(i => i.id === name), named = same.length ? same : all.filter(i => i.name.toLowerCase() === String(name).trim().toLowerCase());
    if (!named.length) throw new Problem(`There is no idea called "${name}". Use look_at_ideas for the names.`);
    if (named.length > 1) throw new Problem(`Several ideas are called "${name}". Use one of these ids: ${named.map(i => i.id).join(", ")}.`);
    return named[0];
  }
  const laidAs = idea => meta && Laid.list().find(x => x.id === idea.id);
  const needsPiece = async () => { const p = await piece(); if (!Editor.attached()) throw new Problem("Ravel shows a pasted score, and ideas can't lie over that."); return p; };

  // A folder by its name, or "Songs › Slow ones" where several have the same one. "top" is the board itself.
  const wayTo = f => Ideas.shelves.path(f.id).map(o => o.name).join(" › ");
  function folderAt(name) {
    const want = String(name).trim().toLowerCase(), all = Ideas.shelves.all(), found = all.filter(f => f.id === name || wayTo(f).toLowerCase() === want), named = found.length ? found : all.filter(f => f.name.toLowerCase() === want);
    if (!named.length && want === "top") return null;
    if (!named.length) throw new Problem(`There is no folder called "${name}". Use look_at_ideas for the names, or "top" for the board itself.`);
    if (named.length > 1) throw new Problem(`Several folders are called "${name}". Use one of these: ${named.map(f => `${wayTo(f)} (id ${f.id})`).join(", ")}.`);
    return named[0];
  }
  async function look_at_ideas() {
    await board();
    const all = [...Ideas.all()].sort((a, b) => a.made < b.made ? 1 : -1), places = Ideas.places(), texts = Ideas.texts(), at = p => p ? `, at ${Math.round(p[0])}, ${Math.round(p[1])}` : "";
    const shelves = Ideas.shelves, within = id => { const f = shelves.at(shelves.home(id)); return f ? `, in the folder "${wayTo(f)}"` : ""; };
    const out = [`The board of ideas, newest first. It belongs to the user and is shared by all pieces.`];
    for (const i of all) {
      const ms = Score.buildMeasures(i.meters, i.length - 1), x = laidAs(i), twins = all.filter(o => o.name === i.name).length > 1, other = i.used.filter(u => !meta || u.piece !== scoreTitle());
      out.push(`"${i.name}"${twins ? ` (id ${i.id})` : ""}: ${i.free ? `${number(Math.round(i.length / 960))} seconds, played freely, so it has no beats or bars yet` : `${plural(ms.length, "bar")} of ${i.meters[0][1]}/${i.meters[0][2]}, ${Math.round(i.bpm)} quarters a minute`}, ${Score.KEYS[i.key]} major or its relative minor, ${{ score: "kept from a score", voice: "sung", piano: "played on the piano" }[i.source]}`
        + (i.made ? " on " + i.made.slice(0, 10) : "") + (i.recording ? ", with a recording that only the user can hear" : "") + (i.directions.length ? `, ${plural(i.directions.length, "direction")}` : "")
        + (x ? `, lies over this score from bar ${barAt(bigEnough(Math.ceil(x.to / Q)), x.at) + 1}` : "") + (other.length ? `, used in ${listed(other.map(u => `${u.piece}, bar ${u.bar}`))}` : "") + at(places[i.id]) + within(i.id));
    }
    if (!all.length) out.push("There are no ideas yet.");
    if (shelves.all().length) out.push("", "Folders. Each has a board of its own, and places count from its top left:", ...shelves.all().map(f => `"${wayTo(f)}": ${plural(all.filter(i => shelves.home(i.id) === f.id).length, "idea")}${at(places[f.id])}`));
    if (texts.length) out.push("", "Headings and notes between them:", ...texts.map((t, k) => `${k + 1}. ${t.kind}: ${t.text}${at([t.x, t.y])}${t.in ? `, in the folder "${wayTo(shelves.at(t.in))}"` : ""}`));
    return out.join("\n");
  }

  // A whole idea, in bars of its own.
  async function readBoard(args) {
    const idea = await ideaAt(args.idea);
    if (idea.free) return readLoose(idea, args);
    const ms = Score.buildMeasures(idea.meters, idea.length - 1), a = Math.max(0, (args.from_bar || 1) - 1), b = Math.min(ms.length, args.to_bar || Infinity) - 1, levels = {};
    if (a > b) throw new Problem(`The idea has ${plural(ms.length, "bar")}.`);
    const inBar = split(idea.notes, ms, a, b), out = [`Idea "${idea.name}" as it is on the board, in bars of its own, ${Score.KEYS[idea.key]} major or its relative minor:`];
    let size = 0;
    for (let k = a; k <= b; k++) {
      const text = `Bar ${k + 1}: ` + (inBar[k].length ? bar(inBar[k], ms[k], idea.key, idea.id, levels) : "silent");
      if (size && size + text.length > LONG) { out.push(`Stopped before bar ${k + 1}, as this is long. Read on with from_bar ${k + 1}.`); break; }
      size += text.length; out.push(text);
    }
    const at = t => barAt(ms, t) + 1;
    if (idea.directions.length) out.push("The user's directions for it:", ...idea.directions.map(d => `${range("Bar", at(d.from), at(d.to - 1))}: ${d.text}`));
    return out.join("\n");
  }

  // One without beats, in seconds from its first note. Chords, whose notes never begin quite together, are in one line.
  function readLoose(idea, { from_second = 0 }) {
    const out = [`Idea "${idea.name}" as it was ${idea.source === "piano" ? "played" : "sung"}, in seconds: when notes begin, then each note and how long it lasts. It has no beats or bars yet. set_idea_beats finds them, or the user can tap them.`];
    let size = 0, at = -1, line = [];
    const flush = () => { if (line.length) { const text = `${at.toFixed(2)}: ${line.join(", ")}`; size += text.length; out.push(text); } line = []; };
    for (const [start, end, p] of idea.notes.map(n => [n[0] / 960, n[1] / 960, n[2]])) {
      if (start < from_second) continue;
      if (!line.length || start - at > 0.05) { flush(); if (size > LONG) { out.push(`Stopped before second ${start.toFixed(2)}, as this is long. Read on with from_second.`); return out.join("\n"); } at = start; }
      line.push(`${pitch([0, 1, p], idea.key)} ${(end - start).toFixed(2)}`);
    }
    flush();
    return out.join("\n");
  }
  async function set_idea_beats({ idea: which, seconds, speed, meter }) {
    const idea = await ideaAt(which), m = /^(\d{1,2})\/(2|4|8|16)$/.exec(meter ?? (speed ? idea.meters[0].slice(1).join("/") : "4/4"));
    free();
    if (!Ideas.canTime(idea)) throw new Problem("Only an idea that was played or sung can get other beats.");
    if (seconds && speed) throw new Problem("Give seconds or speed, not both.");
    if (seconds && !idea.free) throw new Problem("This idea has beats already. Leave out seconds to find them again, or give speed. The user can also tap them, or undo.");
    if (speed && (idea.free || ![0.5, 2].includes(speed))) throw new Problem("speed must be 0.5 or 2, and the idea must have beats already.");
    if (!m || !+m[1]) throw new Problem('meter must be written like "3/4".');
    if (seconds && (!Array.isArray(seconds) || seconds.length < 2 || !seconds.every((s, k) => Number.isFinite(s) && (!k || s > seconds[k - 1])))) throw new Problem("seconds must be at least two times, each later than the one before.");
    const was = Ideas.timing(idea.id);
    const at = [+m[1], +m[2]];
    if (!await (seconds ? Ideas.timeIt(idea, seconds, at) : Ideas.findBeats(idea, at, speed))) throw new Problem(seconds || speed ? "The notes couldn't be written down with these beats." : "Ravel found no beat in these notes. Give the seconds, or ask the user to tap the beats.");
    const now = Ideas.timing(idea.id);
    return done(titled("found the beats of", idea), [swap(() => Ideas.timing(idea.id), v => Ideas.setTiming(idea.id, v), was, now)]) + ` It is written at ${idea.bpm} quarters a minute.` + " Read it with read_idea to see whether the rhythm is plausible.";
  }

  const titled = (word, idea) => `${word} the idea “${idea.name}”`;
  // Ideas can go and come back while a step waits to be undone.
  const gone = idea => !Ideas.get(idea.id);
  const comes = idea => () => { if (!gone(idea)) return null; Ideas.bring(idea); return goes(idea); };
  const goes = idea => () => { if (gone(idea)) return null; Ideas.erase(idea); return comes(idea); };

  async function keep_idea({ from_bar, to_bar, tracks: list, name }) {
    const p = await needsPiece(), [a, b] = barsOf(p, { from_bar, to_bar }); await board(); free();
    const idea = await Ideas.keepPart(list && list.length ? list.map(trackAt) : order(), p.bars[a].start, p.bars[b].end, String(name || "").trim().slice(0, 80));
    if (!idea) throw new Problem("There are no notes in these bars to keep, or the idea couldn't be saved.");
    return done(titled("kept", idea), [goes(idea)]) + ` It is called "${idea.name}" on the board.`;
  }

  async function change_idea({ idea: which, name, delete: remove }) {
    const idea = await ideaAt(which); free();
    if (remove) { if (!await Ideas.erase(idea)) throw new Problem("The idea couldn't be deleted."); return done(titled("deleted", idea), [comes(idea)]); }
    const to = String(name || "").trim().slice(0, 80), was = idea.name, get = () => gone(idea) ? null : Ideas.get(idea.id).name, put = v => Ideas.rename(idea.id, v);
    if (!to) throw new Problem("Give a new name, or delete it.");
    if (to === was) return "It has that name already.";
    put(to);
    return done(`renamed the idea “${was}” to “${to}”`, [swap(get, put, was, to)]);
  }

  // Everything about where ideas lie over the score, as one value.
  const laidNow = () => plain(Settings.ideas());
  const layAll = v => Laid.restore(JSON.parse(v));

  async function lay_idea({ idea: which, bar: k, beat, semitones, speed, idea_from_bar, idea_to_bar, off }) {
    const p = await needsPiece(), idea = await ideaAt(which), x = laidAs(idea), was = laidNow(); free();
    if (idea.free) throw new Problem("This idea was played freely and has no bars yet. set_idea_beats finds its beats, or the user can tap them on the board.");
    if (off) {
      if (!x) throw new Problem("It doesn't lie over the score.");
      layAll(JSON.stringify(Settings.ideas().filter(o => o.id !== idea.id)));
      return done(titled("took off", idea), [swap(laidNow, layAll, was, laidNow())]) + " It is still on the board.";
    }
    if (!x && k === undefined) throw new Problem("Say at which bar of the score it should begin.");
    const what = {};
    if (k !== undefined || beat !== undefined) {
      const n = k === undefined ? barAt(p.bars, x.at) : k - 1;
      if (!Number.isInteger(n) || n < 0 || n > 1998) throw new Problem("bar must be a whole number from 1.");
      const m = bigEnough(n)[n];
      if (beat !== undefined && !(Number.isInteger(beat) && beat >= 1 && beat <= m.num)) throw new Problem(`beat must be from 1 to ${m.num}.`);
      what.at = m.start + ((beat || 1) - 1) * 3840 / m.den;
    }
    if (semitones !== undefined) { if (!Number.isInteger(semitones) || Math.abs(semitones) > 24) throw new Problem("semitones must be a whole number from -24 to 24."); what.shift = semitones; }
    if (speed !== undefined) { if (![0.5, 1, 2].includes(speed)) throw new Problem("speed must be 0.5, 1 or 2."); what.speed = speed; }
    if (idea_from_bar !== undefined || idea_to_bar !== undefined) {
      const all = Score.buildMeasures(idea.meters, idea.length - 1).length, a = (idea_from_bar || 1) - 1, b = Math.min(all, idea_to_bar || all);
      if (!(a >= 0 && a < b)) throw new Problem(`The idea has ${plural(all, "bar")}.`);
      what.part = b - a < all ? [a, b - a] : undefined;
    }
    if (Ideas.shown) Ideas.open(false);
    lay("panorama"); // ideas lie only there
    const problem = Laid.arrange(idea.id, what);
    if (problem) throw new Problem(problem);
    const now = laidNow(), y = laidAs(idea);
    if (now === was) return "Nothing changed: it lies like that already.";
    const ms = bigEnough(Math.ceil(y.to / Q)), [a, b, all] = y.idea.bars;
    return done(titled(x ? "changed how the score shows" : "laid", idea) + (x ? "" : " over the score"), [swap(laidNow, layAll, was, now)])
      + ` It lies over ${range("bar", barAt(ms, y.at) + 1, barAt(ms, y.to - 1) + 1)}, ${y.shift ? `moved ${y.shift > 0 ? "up" : "down"} ${plural(Math.abs(y.shift), "semitone")}` : "at its own pitch"}, at speed ${y.speed}` + (b - a < all ? `, showing its bars ${a + 1} to ${b} of ${all}` : "") + ".";
  }

  async function direct_idea({ idea: which, directions }) {
    await needsPiece(); const idea = await ideaAt(which), x = laidAs(idea); free();
    if (!x) throw new Problem("Lay the idea over the score first, as directions are for bars of the score.");
    const list = (directions || []).map(d => {
      const text = String(d.text || "").trim().replace(/\s+/g, " ").slice(0, 500), ms = bigEnough(Math.max(d.to_bar ?? d.from_bar, 1) + 1), a = ms[d.from_bar - 1], b = ms[(d.to_bar ?? d.from_bar) - 1];
      if (!text) throw new Problem("Each direction needs a text.");
      if (!a || !b || b.end <= x.at || a.start >= x.to || b.end <= a.start) throw new Problem(`The idea doesn't lie over ${range("bar", d.from_bar, d.to_bar ?? d.from_bar)}.`);
      return { from: a.start, to: b.end, text };
    });
    const get = () => gone(idea) ? null : plain(Ideas.get(idea.id).directions), put = v => Laid.direct(idea.id, JSON.parse(v)), was = get();
    put(JSON.stringify(Laid.directionsOf(x, list)));
    return get() === was ? "Nothing changed." : done(titled("wrote directions for", idea), [swap(get, put, was, get())]);
  }

  async function copy_idea({ idea: which, track, line = "all" }) {
    await needsPiece(); const idea = await ideaAt(which), x = laidAs(idea), i = trackAt(track);
    if (!x) throw new Problem("Lay the idea over the score first. It is copied as it lies there.");
    if (!["all", "top", "bottom"].includes(line)) throw new Problem("line must be all, top or bottom.");
    const title = titled("copied", idea) + ` to ${nameOf(i).replace(/^\d+\. /, "")}`;
    return told(await Editor.propose(title, () => [[i, Editor.replacing(i, x.at, x.to, Laid.written(x, line === "bottom" ? "low" : line))]]), []);
  }

  async function arrange_board({ add = [], change = [], remove = [], move = [] }) {
    await board(); free();
    const texts = Ideas.texts(), textAt = k => { if (!texts[k - 1]) throw new Problem(`There is no heading or note ${k}. Use the numbers from look_at_ideas.`); return texts[k - 1].id; };
    const spot = o => { if (!(o.x >= 0 && o.y >= 0 && o.x < 20000 && o.y < 20000)) throw new Problem("x and y must be from 0 to 20000."); return [Math.round(o.x), Math.round(o.y)]; };
    const say = t => { const s = String(t || "").trim().slice(0, 2000); if (!s) throw new Problem("A heading or note needs a text."); return s; };
    const plan = { add: add.map(t => { if (!["heading", "note"].includes(t.kind)) throw new Problem("kind must be heading or note."); return { kind: t.kind, text: say(t.text), in: t.folder === undefined ? null : folderAt(t.folder)?.id ?? null, at: t.x === undefined ? null : spot(t) }; }),
      change: change.map(t => [textAt(t.number), say(t.text)]), remove: remove.map(textAt), move: [] };
    for (const m of move) plan.move.push([m.folder !== undefined ? { idea: (folderAt(m.folder) || bad("Name the folder to move.")).id } : m.idea !== undefined ? { idea: (await ideaAt(m.idea)).id } : { text: textAt(m.number) }, spot(m)]);
    if (!Object.values(plan).some(l => l.length)) throw new Problem("Say what to add, change, remove or move.");
    const was = Ideas.layout();
    Ideas.arrange(plan);
    const now = Ideas.layout();
    return now === was ? "Nothing changed." : done("arranged the board of ideas", [swap(Ideas.layout, Ideas.setLayout, was, now)]) + "\n" + await look_at_ideas();
  }

  const bad = text => { throw new Problem(text); };
  async function arrange_folders({ add = [], rename = [], move = [], remove = [] }) {
    await board(); free();
    if (![add, rename, move, remove].some(l => l.length)) bad("Say what to add, rename, move or remove.");
    const shelves = Ideas.shelves, was = Ideas.layout(), texts = [...Ideas.texts()];
    const say = t => String(t || "").trim().slice(0, 80) || bad("A folder needs a name."), one = name => folderAt(name) || bad("The top of the board isn't a folder.");
    try {
      for (const f of add) shelves.make(say(f.name), f.in === undefined ? null : folderAt(f.in)?.id ?? null);
      for (const f of rename) one(f.folder).name = say(f.name);
      for (const m of move) {
        const to = folderAt(m.to), id = m.idea !== undefined ? (await ideaAt(m.idea)).id : m.folder !== undefined ? one(m.folder).id : (texts[m.number - 1] || bad(`There is no heading or note ${m.number}. Use the numbers from look_at_ideas.`)).id;
        if (to && shelves.path(to.id).some(f => f.id === id)) bad("A folder can't go into itself.");
        shelves.move(id, to ? to.id : null);
      }
      for (const name of remove) shelves.drop(one(name));
    } catch (e) { Ideas.setLayout(was); throw e; } // all of it or nothing
    const now = Ideas.layout();
    if (now === was) return "Nothing changed.";
    shelves.redraw();
    return done("arranged the folders of ideas", [swap(Ideas.layout, Ideas.setLayout, was, Ideas.layout())]) + "\n" + await look_at_ideas();
  }

  async function show_ideas({ idea, folder }) {
    if (folder !== undefined && idea === undefined) { await board(); const f = folderAt(folder); Ideas.shelves.go(f ? f.id : null); return f ? `The user sees the folder "${f.name}".` : "The user sees the board of ideas."; }
    const found = idea === undefined ? null : await ideaAt(idea);
    if (!found) await board();
    if (found) Ideas.open(true, found.id); else Ideas.shelves.go(null);
    if (found && !found.free && Sketch.id !== found.id) throw new Problem(Editor.drafting ? Editor.WAITING : "The user is recording or changing something. Try again in a moment.");
    return found ? `The user sees the idea "${found.name}".` + (found.free ? "" : " It is open like a score of its own: look_at_piece, read_music, write_music, mark_music, play and the others are about it now, until show_music with score.") : "The user sees the board of ideas.";
  }

  async function print_score() {
    await piece(); free();
    if (!view) throw new Problem("There is nothing to print yet.");
    if (Ideas.shown) Ideas.open(false);
    $("b-print").click();
    return "The print window is open. The user chooses the printer there, or saves a PDF.";
  }

  async function export_score() {
    await piece();
    const problem = nothing();
    if (problem) throw new Problem(problem);
    exportScore();
    return "Ravel is asking the user where to save the MusicXML file. Nothing is saved until they choose a place.";
  }

  async function refresh() {
    await piece();
    if (connection !== "clipboard") return "Ravel is live with Instrument X, so the score is up to date.";
    Transport.ask("refresh"); await new Promise(ok => setTimeout(ok, 1500));
    return "Refreshed. Read the music again.";
  }

  return { tools: { change_settings, correct_harmony, look_at_ideas, set_idea_beats, keep_idea, change_idea, lay_idea, direct_idea, copy_idea, arrange_board, arrange_folders, show_ideas, print_score, export_score, refresh },
    readBoard, hearIdea: async name => { const i = await ideaAt(name); Sound.play(i.notes, i.bpm); return i; } };
};
