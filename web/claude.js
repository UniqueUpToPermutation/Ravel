// Answers what Claude asks about the score, as text, and makes its changes, while the Claude switch is on.
// The switch is off each time the app opens, by request: what Claude reads leaves Ravel.
// src/claude_tools.json tells Claude about the tools and how notes are written.
const Claude = (() => {
  const Q = 960, LONG = 40000; // as many characters as an answer may have
  const button = document.getElementById("claude");
  let on = false, calm = null;

  const { Problem, tidy } = Writing;

  function show() {
    button.setAttribute("aria-checked", on);
    button.title = on ? "Claude can read and change this score. What it reads is kept with your conversation. Click to stop."
      : "Let Claude read and change the score that is open here. What it reads is kept with your conversation.";
  }
  button.onclick = () => { button.blur(); on = !on; show(); document.dispatchEvent(new Event("claude")); };
  show();

  const sleep = ms => new Promise(done => setTimeout(done, ms));
  const number = x => String(Math.round(x * 1000) / 1000);
  const range = (word, a, b) => a === b ? `${word} ${a}` : `${word}s ${a} to ${b}`;
  const nameOf = i => `${i + 1}. ${meta.tracks[i].name || "Track " + (i + 1)}`;

  // ---- The piece ----

  async function piece() {
    if (!Sketch.on && (!meta || connection === "opening" || connection === "closed"))
      throw new Problem("Ravel has no score yet. Ask the user to open the project in Instrument X and click its scripts tab.");
    if (Editor.outdated()) throw new Problem(Editor.RESCAN);
    for (let i = 0; meta.tracks.some((t, k) => !tracks[k]); i++) { // they arrive one at a time
      if (i === 40) throw new Problem("Ravel is still loading the tracks. Try again in a moment.");
      await sleep(250);
    }
    const all = meta.tracks.map((t, i) => tracks[i]);
    const end = all.reduce((m, notes) => notes.reduce((x, n) => Math.max(x, n[1]), m), 0);
    const bars = end ? Score.buildMeasures(meta.meters, Math.max(tidy(end) - 60, 1)) : [];
    const key = $("key").value !== "auto" ? +$("key").value : Score.detectKey(all.flat());
    return { all, bars, key };
  }

  function barsOf({ bars }, args) {
    const a = args.from_bar, b = args.to_bar;
    if (!bars.length) throw new Problem("The piece has no notes yet.");
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < a) throw new Problem("from_bar and to_bar must be whole numbers from 1, in order.");
    if (a > bars.length) throw new Problem(`The piece ends at bar ${bars.length}.`);
    return [a - 1, Math.min(b, bars.length) - 1];
  }

  const barAt = (bars, t) => { const k = bars.findIndex(m => t < m.end); return k < 0 ? bars.length - 1 : k; };
  const pitch = (n, key) => { const s = Score.spell(n[2], key, n[8]); return s.letter + (s.alter < 0 ? "b" : "#").repeat(Math.abs(s.alter)) + s.octave; };
  // What Claude must not mix up: an idea that is open by itself has bars and tracks of its own.
  const old = () => Sketch.on ? `\nThis is the user's idea "${Sketch.name}", open by itself, not the score. show_music with score goes back to the score.` : connection === "clipboard" ? "\nThis is the score as Ravel last saw it. If the user changed it in Instrument X since, ask them to click Refresh in Ravel." : "";

  // ---- What Claude has seen ----

  // Claude rewrites whole bars, so it must know what is in them now. This keeps each bar as Claude
  // last saw it. "met" is whether Claude has looked at this project, with its tracks as they are.
  let met = false, seen = new Map();
  const startingIn = (notes, m) => notes.filter(n => tidy(n[0]) >= m.start && tidy(n[0]) < m.end);
  const remember = (i, k, m) => seen.set(i + "|" + k, JSON.stringify(startingIn(tracks[i], m)));
  // What a conversation has read, by a number that it gives back, as several may go on at once. Begins anywhere,
  // so that a number from before Ravel was opened again means nothing.
  const readings = new Map();
  let reading = 1000 + Math.floor(Math.random() * 8000);
  const forget = () => { met = false; seen = new Map(); readings.clear(); };
  const acquainted = () => { if (!met) throw new Problem("Use look_at_piece first: the user opened another project, or its tracks changed, since you last looked."); };

  const levelsNow = () => Object.fromEntries(Object.entries(meta.levels || Score.LEVELS).sort((a, b) => a[1] - b[1])); // softest first, for lists
  const titleOf = args => { const t = String(args.title || "").trim().replace(/\s+/g, " ").replace(/^Claude /, "").replace(/\.$/, ""); if (!t) throw new Problem("Give the change a title."); return t.length > 90 ? t.slice(0, 89) + "…" : t; };
  const trackAt = n => { if (!Number.isInteger(n) || !meta.tracks[n - 1]) throw new Problem(`There is no track ${n}. Use the numbers from look_at_piece.`); return n - 1; };

  // What became of a change, with the bars as the host holds them now.
  async function told(result, before) {
    if (result.problem) throw new Problem(result.sent ? result.problem + " Read the bars again before you try again, as some of it may have arrived." : result.problem);
    if (!result.count) return "Nothing changed: the score is like that already.";
    const all = result.change.where.flatMap(w => w.bars), a = Math.min(...all), b = Math.max(...all), list = result.change.where.map(w => w.track);
    const out = [result.errors.length ? `Instrument X refused ${result.errors.length} of ${result.count} changes: ${[...new Set(result.errors)].slice(0, 3).join("; ")}. Tell the user, or read the bars and try another way.`
      : "Done. The user sees it marked in the score, can play it, and can keep or undo it."];
    const p = await piece();
    for (const key of before) { const [i, k] = key.split("|").map(Number); if (p.bars[k]) remember(i, k, p.bars[k]); else seen.delete(key); }
    if (b - a < 12 && a < p.bars.length) out.push("These bars now:", music(p, list, a, Math.min(b, p.bars.length - 1)).text);
    return out.join("\n");
  }

  const listed = names => new Intl.ListFormat("en").format(names);
  const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

  function listTracks({ all, bars, key }) {
    if (!all.length) return ["Tracks: none yet"];
    const silent = Instruments.silent();
    return ["Tracks:", ...order().map(i => {
      const by = all[i].slice().sort((a, b) => a[2] - b[2]);
      return nameOf(i) + (by.length ? `: ${by.length} notes, ${pitch(by[0], key)} to ${pitch(by[by.length - 1], key)}, ${passages(by, bars)}` : ": no notes")
        + (silent.includes(meta.tracks[i].name) ? ", no sound chosen yet" : "");
    })];
  }

  // After tracks came, went or got other names.
  async function nowTracks(said, title, { problem, count }) {
    if (!count) throw new Problem(problem || "Nothing changed.");
    const p = await piece(), silent = Instruments.silent(); met = true;
    changedElsewhere(title);
    return [problem ? `Only a part was done, as this went wrong: ${problem}` : said, "",
      ...listTracks(p), "Track numbers may differ from before, and bars must be read again before you write over notes.",
      ...(silent.length ? [`${listed(silent)} can't be heard until the user chooses the sound in Instrument X, as Ravel has no way to do that. choose_sound opens the track there.`] : [])].join("\n");
  }

  // On the board of ideas the strip with Undo can't be seen, so it is offered there as well.
  function changedElsewhere(title) {
    if (Ideas.shown) Ideas.say(`Claude ${title}.`, "Undo", () => Editor.takeBack());
  }

  const ready = level => { const problem = Instruments.missing(level); if (problem) throw new Problem(problem); };
  const wait = async good => { for (let k = 0; k < 40 && !good(); k++) await sleep(50); return good(); };

  // ---- The tools ----

  // For what is done already and can be put back by "backs", as in Editor.proposeDone.
  function done(title, backs) {
    Editor.proposeDone(title, backs); changedElsewhere(title);
    return "Done. The user can keep or undo it.";
  }

  const more = Conducting({ Problem, piece, old, number, range, listed, plural, trackAt, nameOf, barsOf, barAt, bigEnough, split, bar, pitch, told, done, LONG, Q, harmony: args => TOOLS.read_harmony(args) });

  const TOOLS = {
    ...more.tools,

    async look_at_piece() {
      const p = await piece(), { bars, key } = p; met = true;
      const out = [`${Sketch.on ? "Idea" : "Title"}: ${scoreTitle()}`, `Tempo: ${number(meta.bpm)} at the start`];
      out.push("Meter: " + meta.meters.map(([bar, a, b]) => `${a}/${b}` + (bar ? ` from bar ${bar + 1}` : "")).join(", "));
      out.push(`Key signature: ${Score.KEYS[key]} major or its relative minor` + ($("key").value === "auto" ? ", as Ravel guesses" : ", chosen by the user"));
      out.push("Length: " + (bars.length ? `${bars.length} ${bars.length === 1 ? "bar" : "bars"}` : "no notes yet"));
      out.push("", ...listTracks(p));
      const { bars: whole, notes } = Editor.selection();
      out.push("", "Selected in Ravel: " + (whole ? `${range("bar", whole.from + 1, whole.to + 1)} of ${whole.tracks.map(nameOf).join(", ")}`
        : notes.length ? notes.map(({ track, notes: sel }) => `${sel.length} ${sel.length === 1 ? "note" : "notes"} of ${nameOf(track)}, `
          + range("bar", barAt(bars, sel[0][0]) + 1, barAt(bars, sel[sel.length - 1][0]) + 1)).join("; ") : "nothing"));
      const chosen = whole ? { tracks: whole.tracks, a: whole.from, b: Math.min(whole.to, bars.length - 1) }
        : notes.length ? { tracks: notes.map(x => x.track), a: Math.min(...notes.map(x => barAt(bars, x.notes[0][0]))), b: Math.max(...notes.map(x => barAt(bars, x.notes[x.notes.length - 1][0]))) } : null;
      if (chosen && chosen.a <= chosen.b && chosen.b - chosen.a < 16) { // saves Claude a step, as the question is mostly about these
        const before = new Map(seen), { text } = music(p, chosen.tracks, chosen.a, chosen.b);
        if (text.length < 8000) out.push("These bars, as read_music gives them:", text, ""); else seen = before;
      }
      for (const x of Laid.list()) out.push(`An idea of the user, "${x.idea.name}", lies over ${over(x)}. Read it${x.idea.directions.length ? " and the user's directions" : ""} with read_idea. If you don't have that tool, ask the user to add Ravel to the Claude app again, in Ravel's Ask Claude panel.`);
      if (pos) out.push(`Playhead: bar ${barAt(bars.length ? bars : [{ end: Infinity }], pos.at) + 1}` + (pos.playing ? ", playing" : ""));
      const { undo, redo } = Editor.steps();
      if (undo || redo) out.push(`Can be undone: ${plural(undo, "step")}; redone: ${redo}`);
      if (stale) out.push("", "This connection is from another version of Ravel, so some tools may be missing. Tell the user to click Ask Claude in Ravel, then Add Ravel to the Claude app, to install it again, and then to start a new chat.");
      return out.join("\n") + old();
    },

    async add_instruments({ names = [] }) {
      names = names.map(n => String(n).trim().replace(/\s+/g, " ")).filter(Boolean);
      if (!names.length || names.some(n => n.length > 60)) throw new Problem("Give the names of the instruments to add, such as Flute.");
      if (names.length > 24) throw new Problem("Add up to 24 at a time.");
      await piece(); ready(2);
      const made = [], title = () => "added " + listed(made.map(m => m.name));
      const result = await Editor.proposeTracks(title, names.map(n => async () => { const m = await Instruments.create(n); if (!m.problem) made.push(m); return m.problem; }));
      const other = made.filter(m => m.rename).map(m => `${m.rename.was} is now ${m.rename.to}`), like = made.filter(m => !m.quiet).map(m => `${m.name} has the sound of ${m.from}`);
      return nowTracks([title().replace("a", "A") + ".", ...other.map(x => x + "."), ...like.map(x => x + ".")].join(" "), title(), result);
    },

    async remove_instruments({ tracks: list = [] }) {
      await piece(); ready(2); acquainted();
      const on = [...new Set(list.map(trackAt))].sort((a, b) => b - a); // the last first, so that the numbers stay right
      if (!on.length) throw new Problem("Say which tracks to remove.");
      if (on.length === meta.tracks.length) throw new Problem("A project needs at least one track, so one has to stay.");
      const names = on.map(i => meta.tracks[i].name || "Track " + (i + 1)).reverse(), title = "removed " + listed(names);
      return nowTracks(`Removed ${listed(names)}, with all notes. Undo brings them back.`, title, await Editor.proposeTracks(() => title, on.map(i => () => Editor.removeTrack(i))));
    },

    async rename_instrument({ track, name }) {
      await piece(); ready(3); acquainted();
      const i = trackAt(track), was = meta.tracks[i].name, to = String(name || "").trim().replace(/\s+/g, " ");
      if (!to || to.length > 60) throw new Problem("Give a name of up to 60 letters.");
      if (to === was) return "It has that name already.";
      const title = `renamed ${was || "track " + track} to ${to}`;
      return nowTracks(`Renamed ${was || "track " + track} to ${to}. Its sound stays as it was.`, title, await Editor.proposeTracks(() => title, [() => Editor.renameTrack(i, to)]));
    },

    async choose_sound({ track }) {
      await piece(); ready(0);
      const i = trackAt(track), result = await Transport.edit([{ k: "open", i, name: meta.tracks[i].name }]);
      if (!result.ok || result.errors.length) throw new Problem(result.errors[0] || result.reason || "Instrument X didn't answer.");
      Transport.ask("show");
      return `Opened ${nameOf(i)} in Instrument X and brought that window to the front. The user now chooses the instrument there, as Ravel can't.`;
    },

    async play({ action = "play", bar, quarter = 1, idea }) {
      if (idea !== undefined) return `Playing the idea "${(await more.hearIdea(idea)).name}" in Ravel, by itself.`;
      if (action === "stop" && Sound.on) { Sound.stop(); if (!(pos && pos.playing)) return "Stopped."; }
      await piece();
      const k = bar === undefined ? null : bar - 1;
      if (k !== null && (!Number.isInteger(k) || k < 0 || k > 1998)) throw new Problem("bar must be a whole number from 1.");
      if (action === "move" && k === null) throw new Problem("Say which bar to move the playhead to.");
      const m = k === null ? null : bigEnough(k)[k], at = m && m.start + Math.round((quarter - 1) * Q);
      if (m && !(at >= m.start && at < m.end)) throw new Problem(`quarter must lie in the bar, which is ${number((m.end - m.start) / Q)} quarters long.`);
      const problem = await Editor.control(action, at);
      if (problem) throw new Problem(problem);
      if (action === "move") return `The playhead is at bar ${bar}.`;
      if (!pos) return "Done. Ravel can't see whether it plays, as it isn't live with Instrument X.";
      if (!await wait(() => pos.playing === (action === "play"))) throw new Problem(action === "play" ? "Instrument X didn't start to play." : "Instrument X didn't stop.");
      return action === "play" ? "Playing" + (bar ? ` from bar ${bar}.` : " from the playhead.") + " You can't hear it; the user can." : "Stopped.";
    },

    // Selecting leaves the score as it is. It is how the user is shown something.
    async show_music(args) {
      if (args.score && (Sketch.on || Ideas.shown)) backToScore();
      if (args.score && args.from_bar === undefined && !args.chord && args.only === undefined) return "The user sees the score.";
      const p = await piece();
      if (args.only !== undefined) {
        const to = args.only === "all" || args.only === "open" ? { all: "all", open: "current" }[args.only] : String(trackAt(+args.only));
        if ($("part").value !== to) { $("part").value = to; $("part").dispatchEvent(new Event("change")); }
      }
      if (args.chord) {
        const [a] = barsOf(p, { from_bar: args.chord.bar, to_bar: args.chord.bar }), m = view.measures[a];
        if (!$("harmonybar").checked) throw new Problem("The user sees chords only while Roman numerals are on, in change_settings.");
        if (Ideas.shown) Ideas.open(false);
        for (let i = 0; i < 100 && !Numerals.found; i++) await new Promise(r => setTimeout(r, 50));
        if (!Numerals.found) throw new Problem("Ravel is still looking for chords. Try again in a moment.");
        const t = m.start + ((args.chord.quarter ?? 1) - 1) * Q, c = Numerals.found.chords.find(c => t >= c.from && t < c.to);
        if (!(t >= m.start && t < m.end)) throw new Problem(`Bar ${a + 1} has no quarter ${args.chord.quarter}.`);
        if (!c || c.silent) throw new Problem("Nothing sounds there.");
        Numerals.select(c.from); Numerals.reveal();
        if (args.from_bar === undefined) return `The user sees the music of ${Numerals.placeOf(c).replace(/^B/, "b")} in the color of its chord` + (c.root === null ? "." : `, ${Numerals.chordName(c, Numerals.found.keys[c.key])}.`);
      }
      if (args.from_bar === undefined) { if (args.only === undefined) throw new Problem("Say which bars to show, or which track."); return "Done."; }
      const [a, b] = barsOf(p, { from_bar: args.from_bar, to_bar: args.to_bar ?? args.from_bar }), list = (args.tracks || []).map(trackAt);
      if (Ideas.shown) Ideas.open(false);
      if (list.some(i => !view || !view.ids.includes(i))) { $("part").value = "all"; $("part").dispatchEvent(new Event("change")); }
      if (Editor.drafting) throw new Problem(Editor.WAITING);
      Editor.selectBars(a, b, list.length ? list : null);
      return `The user sees ${range("bar", a + 1, b + 1)}` + (list.length ? " of " + listed(list.map(nameOf)) : "") + ", selected.";
    },

    async undo({ steps = 1, redo = false }) {
      if (Editor.drafting) throw new Problem(Editor.WAITING);
      let n = 0;
      for (; n < Math.min(50, Math.max(1, steps)); n++) {
        if (!Editor.steps()[redo ? "redo" : "undo"]) break;
        const problem = await (redo ? Editor.redo() : Editor.undo()) || await Editor.rest();
        if (problem) throw new Problem((n ? `${plural(n, "step")} went through, then: ` : "") + problem);
      }
      if (!n) throw new Problem(`There is nothing to ${redo ? "redo" : "undo"} in Ravel. Instrument X has an Undo of its own.`);
      return `${redo ? "Redid" : "Undid"} ${plural(n, "step")}. Look at the piece and read the bars again before you change more.`;
    },

    async keep_changes() {
      const list = Editor.changes().map(c => c.title);
      if (!list.length) throw new Problem("There is nothing to keep: your changes are kept or undone already.");
      Editor.keepChanges();
      return `Kept: ${list.join("; ")}. They are no longer marked, and Undo in the Home tab still takes them back.`;
    },

    // Ideas that lie over the score, or with "idea" one from the board. Recordings stay with the user.
    async read_idea(args = {}) {
      if (args.idea !== undefined) return more.readBoard(args);
      const list = Laid.list(), { key } = await piece(), signature = view ? view.key : key;
      if (!list.length) throw new Problem("No idea lies over the score. lay_idea puts one there, and look_at_ideas lists them.");
      const first = (args.from_bar || 1) - 1, last = (args.to_bar || Infinity) - 1;
      let size = 0;
      const out = ["These are the user's own sketches. They lie over the score but aren't part of it: no instrument plays them."];
      for (const x of list) {
        const [a, b] = span(x), bars = bigEnough(b), inBar = split(Laid.notesOf(x), bars, a, b), levels = {};
        out.push("", `Idea "${x.idea.name}", over ${over(x)}` + (x.shift ? `, moved ${x.shift > 0 ? "up" : "down"} ${Math.abs(x.shift)} semitones from how it was made` : "") + (x.idea.bars[1] - x.idea.bars[0] < x.idea.bars[2] ? `. These are bars ${x.idea.bars[0] + 1} to ${x.idea.bars[1]} of its ${x.idea.bars[2]}, which the user chose to show` : "") + ":");
        for (let k = Math.max(a, first); k <= Math.min(b, last); k++) {
          const text = `Bar ${k + 1}: ` + (inBar[k].length ? bar(inBar[k], bars[k], signature, x.id, levels) : "silent");
          if (size && size + text.length > LONG) { out.push(`Stopped before bar ${k + 1}, as this is long. Read on with from_bar ${k + 1}.`); break; }
          size += text.length; out.push(text);
        }
        const said = x.idea.directions.map(d => { const [c, e] = Laid.barsIn(x, d); return `${range("Bar", c + 1, e + 1)}: ${d.text}`; });
        out.push(...(said.length ? ["The user's directions for it:", ...said] : ["The user wrote no directions for it."]));
      }
      return out.join("\n") + old();
    },

    async read_music(args) {
      const p = await piece(), [a, b] = barsOf(p, args);
      met = true;
      const was = args.since === undefined ? null : readings.get(args.since);
      const { text, now } = music(p, args.tracks && args.tracks.length ? [...new Set(args.tracks.map(trackAt))] : order(), a, b, was);
      readings.set(++reading, now);
      if (readings.size > 40) readings.delete(readings.keys().next().value);
      return (args.since !== undefined && !was ? "Ravel no longer knows that reading, so here is everything.\n" : "") + text
        + (stale ? "" : `\n\nThis is reading ${reading}. Give it as "since" the next time you read.`) + old();
    },

    // Claude gives the whole new content of some bars of some tracks.
    async write_music(args) {
      const title = titleOf(args), list = args.bars;
      if (!Array.isArray(list) || !list.length) throw new Problem("Give at least one bar to write.");
      const { key } = await piece(), levels = levelsNow();
      let touched = [];
      const result = await Editor.propose(title, () => {
        acquainted();
        const work = new Map(), known = { key, levels, articulations: new Set([...Editor.articulations, ...Object.values(tracks).flatMap(t => t.flatMap(n => n[4]))]) };
        for (const x of list) {
          const i = trackAt(x.track), k = x.bar - 1;
          if (!Number.isInteger(k) || k < 0 || k > 1998) throw new Problem("bar must be a whole number from 1.");
          if (typeof x.notes !== "string") throw new Problem('notes must be text, such as "1 D4 2; 3 A4 2", or "silent".');
          if (!work.has(i)) work.set(i, new Map());
          if (work.get(i).has(k)) throw new Problem(`Bar ${k + 1} of track ${i + 1} is there twice.`);
          work.get(i).set(k, x.notes);
        }
        const last = Math.max(...[...work.values()].flatMap(m => [...m.keys()])), ms = [...bigEnough(last)], out = [], fresh = [];
        touched = [];
        for (const [i, bars] of work) {
          let after = tracks[i].slice(), carried = { level: null, fresh: false };
          for (const k of [...bars.keys()].sort((a, b) => a - b)) {
            const m = ms[k], were = startingIn(tracks[i], m), id = i + "|" + k, where = `Bar ${k + 1} of ${nameOf(i)}`;
            if (were.length && seen.get(id) !== JSON.stringify(were))
              throw new Problem(`${where} ${seen.has(id) ? "has changed since you read it" : "has notes that you haven't read"}, so nothing was written. Read it first, then write it with what should stay.`);
            const prior = after.filter(n => tidy(n[0]) < m.start).reduce((a, n) => !a || n[0] >= a[0] ? n : a, null);
            const done = Writing.notes(Writing.parse(bars.get(k), m, known, where), were, prior, carried, known, where);
            carried = done.carried; touched.push(id);
            after = after.filter(n => !were.includes(n)).concat(done.made);
          }
          const clash = Writing.collide(after, tracks[i]);
          if (clash) throw new Problem(`${nameOf(i)}: ${pitch(clash.n, key)} in bar ${barAt(ms, clash.n[0]) + 1} would sound twice at once, as the same note already sounds then. Shorten or leave out one of them.`);
          fresh.push(...after.filter(n => !tracks[i].includes(n)));
          out.push([i, after]);
        }
        const grid = Writing.finest(fresh, ms);
        if (grid < +$("grid").value) Settings.change("grid", String(grid));
        return out;
      });
      return told(result, touched);
    },

    // Markings on the notes that are there.
    async mark_music(args) {
      const title = titleOf(args), p = await piece(), [a, b] = barsOf(p, args), levels = levelsNow();
      acquainted();
      if (!Array.isArray(args.tracks) || !args.tracks.length) throw new Problem("Say which tracks.");
      const list = [...new Set(args.tracks.map(trackAt))], add = args.add || [], remove = args.remove || [];
      const names = new Set([...Editor.articulations, ...Object.values(tracks).flatMap(t => t.flatMap(n => n[4]))]), odd = [...add, ...remove].find(x => !names.has(x));
      if (odd) throw new Problem(`Ravel doesn't know "${odd}". It knows ${[...names].join(", ")}.`);
      for (const d of [args.dynamic, args.dynamic_to]) if (d !== undefined && !(d in levels)) throw new Problem(`dynamic must be one of ${Object.keys(levels).join(", ")}.`);
      if (args.dynamic_to && !args.dynamic) throw new Problem("dynamic_to needs dynamic, the level to start from.");
      if (!add.length && !remove.length && !args.dynamic) throw new Problem("Say what to add or remove, or give a dynamic.");
      const from = p.bars[a].start + Math.round(((args.from_quarter || 1) - 1) * Q), to = args.to_quarter ? p.bars[b].start + Math.round((args.to_quarter - 1) * Q) + 1 : p.bars[b].end;
      let touched = [];
      const result = await Editor.propose(title, () => {
        const inside = n => tidy(n[0]) >= from && tidy(n[0]) < to, times = list.flatMap(i => tracks[i].filter(inside).map(n => tidy(n[0])));
        if (!times.length) throw new Problem("No notes start there.");
        const first = Math.min(...times), span = Math.max(...times) - first, low = levels[args.dynamic], high = levels[args.dynamic_to || args.dynamic];
        touched = list.flatMap(i => p.bars.slice(a, b + 1).map((m, k) => [i, a + k, m])).filter(([i, k, m]) => seen.get(i + "|" + k) === JSON.stringify(startingIn(tracks[i], m))).map(([i, k]) => i + "|" + k);
        return list.map(i => [i, tracks[i].map(n => {
          if (!inside(n)) return n;
          const c = n.slice();
          c[4] = [...new Set([...n[4].filter(x => !remove.includes(x)), ...add])];
          if (args.dynamic) c[6] = Math.round((low + (span ? (high - low) * (tidy(n[0]) - first) / span : 0)) * 1000) / 1000;
          return c;
        })]);
      });
      return told(result, touched);
    },

    async take_back() {
      const r = await Editor.takeBack();
      if (r.problem) throw new Problem(r.problem);
      return `Took back: ${r.change.title}.` + (r.left ? ` ${r.left} ${r.left === 1 ? "note stays" : "notes stay"}, as the user changed the music there since.` : "") + (r.errors.length ? " Instrument X refused a part: " + r.errors[0] : "") + (r.change.where.length ? " Read those bars again before you write in them." : " Look at the piece again before you change more.");
    },

    async read_harmony(args) {
      const p = await piece(), [a, b] = barsOf(p, args), from = p.bars[a].start, to = p.bars[b].end;
      const { chords, keys } = await analyze(), at = t => { const k = barAt(p.bars, t); return [k + 1, number((t - p.bars[k].start) / Q + 1)]; };
      if (!chords.length) throw new Problem("There are no pitched notes to find chords in.");
      const inside = x => x.to > from && x.from < to, out = ["Keys:"];
      for (const k of keys.filter(inside)) out.push(`${range("Bar", at(k.from)[0], at(k.to - 1)[0])}: ${Numerals.keyName(k)}` + (k.chosen ? " (chosen by the user)" : k.sure < 0.5 ? " (unsure)" : ""));
      out.push("", "Chords, by bar and the quarter note where each starts:");
      for (const c of chords.filter(inside)) {
        const key = keys[c.key], [bar, beat] = at(c.from), name = x => Numerals.chordName({ inversion: 0, ...x }, key);
        const others = c.others.map(name).join(", ");
        const roman = c.numeral && c.numeral.base + c.numeral.figure + (c.numeral.of ? "/" + c.numeral.of : "");
        out.push(`Bar ${bar}, ${beat}: ` + (c.silent ? "silence" : c.root === null ? "no clear chord" + (others ? ` (perhaps ${others})` : "")
          : `${name(c)}, ${roman}` + (c.chosen ? " (chosen by the user" + (c.stale ? ", but the notes changed since)" : ")") : c.sure < 0.5 ? ` (unsure; other readings: ${others})` : "")));
      }
      return out.join("\n") + old();
    }
  };

  // The measures up to bar k, also past the end of the piece.
  function bigEnough(k) {
    let end = 4 * Q, ms;
    while ((ms = Score.buildMeasures(meta.meters, end)).length <= k) end *= 2;
    return ms;
  }

  const span = x => { const bars = bigEnough(Math.ceil(x.to / Q)); return [barAt(bars, x.at), barAt(bars, x.to - 1)]; };
  const over = x => { const [a, b] = span(x); return range("bar", a + 1, b + 1); };

  // The notes of each bar from a to b. One held from before comes as { from, n }.
  function split(notes, bars, a, b) {
    const out = bars.map(() => []);
    for (const raw of notes) {
      const n = raw.slice(); n[0] = tidy(n[0]); n[1] = tidy(n[1]);
      const first = barAt(bars, n[0]), last = barAt(bars, n[1] - 1);
      for (let k = Math.max(a, first); k <= Math.min(b, last); k++) out[k].push(k === first ? n : { from: first, n });
    }
    return out;
  }

  // Some bars of some tracks, in words. "was" is what this conversation has read already, from "readings": what is
  // still the same is then only named. Returns the text, and what has been read now.
  function music(p, wanted, a, b, was = null) {
    const inBar = new Map(wanted.map(i => [i, split(p.all[i], p.bars, a, b)])), levels = {}, now = new Map(was || []), before = {}, first = {};
    const out = ["Tracks: " + wanted.map(nameOf).join(", "), was ? "Only what is new or has changed since that reading follows; all else is as you read it." : "A track that isn't listed in a bar is silent there."];
    let size = 0, meter = "", silent = null, same = [];
    const hush = () => { if (silent) out.push(`\n${range("Bar", silent[0] + 1, silent[1] + 1)}${silent[2]}\nsilent`); silent = null; };
    for (const i of wanted) before[i] = p.all[i].reduce((m, n) => tidy(n[0]) < p.bars[a].start && (!m || n[0] >= m[0]) ? n : m, null)?.[6];
    for (let k = a; k <= b; k++) {
      const m = p.bars[k], length = number((m.end - m.start) / Q), lines = [], read = [];
      let kept = 0;
      for (const i of wanted) {
        const here = inBar.get(i)[k], id = i + "|" + k, text = here.length ? bar(here, m, p.key, i, levels) : "";
        // A bar without a dynamic goes on as loud as before, so a change of that is a change here too.
        const print = JSON.stringify([length, p.key, $("lyrics").checked, here.length ? before[i] : null, here]);
        const last = here.filter(Array.isArray).reduce((m, n) => !m || n[0] >= m[0] ? n : m, null);
        if (last) before[i] = last[6];
        read.push([id, print]);
        if (was && was.get(id) === print) { kept++; continue; }
        const twin = first[i + text]; // an ostinato is written out once
        if (text) lines.push(`${i + 1}: ` + (twin !== undefined && text.length > 24 ? `as in bar ${twin + 1}` : text));
        else if (was && was.has(id)) lines.push(`${i + 1}: silent now`);
        else if (was) lines.push(`${i + 1}: silent`);
        if (twin === undefined) first[i + text] = k;
      }
      const long = length !== meter ? ` (${length} quarters long)` : "", text = `\nBar ${k + 1}${long}\n` + lines.join("\n");
      if (size && size + text.length > LONG) { hush(); out.push(`\nStopped before bar ${k + 1}, as this is long. Read on from there.`); break; }
      for (const [id, print] of read) now.set(id, print);
      wanted.forEach(i => remember(i, k, m));
      if (kept === wanted.length) { hush(); same.push(k); continue; }
      if (long || lines.length) hush();
      meter = length;
      if (!lines.length) { silent ? silent[1] = k : silent = [k, k, long]; continue; }
      out.push(text); size += text.length;
    }
    hush();
    if (same.length) out.push("\nUnchanged: " + runs(same).map(([a, b]) => range("bar", a + 1, b + 1)).join(", "));
    return { text: out.join("\n"), now };
  }

  // Numbers in order, as runs of them: [1, 2, 3, 7] gives [[1, 3], [7, 7]].
  const runs = list => list.reduce((out, k) => { const last = out[out.length - 1]; last && last[1] === k - 1 ? last[1] = k : out.push([k, k]); return out; }, []);

  // Where a track plays. Rests of a bar don't count, and of more than six passages the closest are joined.
  function passages(notes, bars) {
    const on = new Set();
    for (const n of notes) for (let k = barAt(bars, tidy(n[0])); k < bars.length && bars[k].start < tidy(n[1]); k++) on.add(k);
    const out = runs([...on].sort((a, b) => a - b));
    for (;;) {
      let at = 0, least = Infinity;
      for (let x = 1; x < out.length; x++) { const gap = out[x][0] - out[x - 1][1] - 1; if (gap < least) { least = gap; at = x; } }
      if (!at || (least > 1 && out.length <= 6)) break;
      out.splice(at - 1, 2, [out[at - 1][0], out[at][1]]);
    }
    return out.length === 1 && !out[0][0] && out[0][1] === bars.length - 1 ? "throughout" : out.map(([a, b]) => range("bar", a + 1, b + 1)).join(", ");
  }

  // One track's bar on a line, such as "1 D4+F#4 2 [mf, slur]; 3 A4 2".
  function bar(here, m, key, track, levels) {
    const groups = [], held = here.filter(x => !Array.isArray(x));
    for (const n of here.filter(Array.isArray).sort((x, y) => x[0] - y[0] || x[2] - y[2])) {
      const about = n[4].slice();
      let level = null;
      if (typeof n[6] === "number") {
        level = Score.levelOf(n[6], meta.levels, levels[track]);
        if (level === levels[track]) level = null; else levels[track] = level; // only where it changes, as on the page
      }
      if (n[7]) about.push("swell " + n[7].map(v => Math.round(v)).join("/") + " dB");
      if (n[9]) about.push("voice " + n[9]);
      const sung = $("lyrics").checked && Score.cleanLyric(n[3]).replace(/~/g, " ");
      if (sung) about.push(`lyric "${sung}"`);
      const marks = about.join(), same = groups.find(g => g.on === n[0] && g.off === n[1] && g.about === marks && !level);
      if (same) same.pitches.push(pitch(n, key)); else groups.push({ on: n[0], off: n[1], pitches: [pitch(n, key)], about: marks, text: (level ? [level, ...about] : about).join(", ") });
    }
    const first = held.length ? [`held from before: ${held.map(({ n }) => `${pitch(n, key)} until ${n[1] >= m.end ? "the end" : number((n[1] - m.start) / Q + 1)}`).join(", ")}`] : [];
    return first.concat(groups.map(g => `${number((g.on - m.start) / Q + 1)} ${g.pitches.join("+")} ${number((g.off - g.on) / Q)}` + (g.text ? ` [${g.text}]` : ""))).join("; ");
  }

  // A little at a time, so that the page stays quick. Hidden pages get few turns, so those do more in each.
  async function analyze() {
    for (const work = Harmony.steps(Numerals.options());;) {
      const until = performance.now() + (document.hidden ? 500 : 12);
      do { const r = work.next(); if (r.done) return r.value; } while (performance.now() < until);
      await sleep(0);
    }
  }

  let stale = false; // whether Claude reached this page through another version of Ravel, which knows other tools
  // What these do can only be seen in the score.
  const ONSCORE = new Set(["write_music", "mark_music", "add_instruments", "remove_instruments", "rename_instrument", "change_settings", "correct_harmony", "copy_idea", "direct_idea"]);
  // What an idea that is open by itself can't do, as it is about the score.
  const ONLYSCORE = new Set(["add_instruments", "remove_instruments", "rename_instrument", "choose_sound", "lay_idea", "copy_idea", "direct_idea"]);
  function backToScore() { if (!Ideas.open(false)) throw new Problem(Editor.drafting ? Editor.WAITING : "The user is busy in this idea. Try again in a moment."); }
  async function answer({ id, tool, args, current = true }) {
    stale = !current;
    if (!on) return Transport.answer(id, false, "The Claude switch in Ravel is off. Ask the user to turn it on, at the top right of Ravel's window.");
    button.classList.add("reading");
    clearTimeout(calm); calm = setTimeout(() => button.classList.remove("reading"), 1200);
    try {
      if (!Object.hasOwn(TOOLS, tool)) throw new Problem("This version of Ravel can't do that. Ask the user to update Ravel.");
      if (ONSCORE.has(tool) && Object.keys(args || {}).length && Ideas.shown) Ideas.open(false);
      if (Sketch.on && ONLYSCORE.has(tool)) backToScore();
      const text = await TOOLS[tool](args || {});
      // The user may have switched it off in the meantime.
      on ? Transport.answer(id, true, text) : Transport.answer(id, false, "The user turned the Claude switch off.");
    } catch (e) {
      Transport.answer(id, false, e instanceof Problem ? e.message : "Something went wrong in Ravel: " + e.message);
    }
  }

  // ---- The strip under the score, while there are changes to keep or take back ----

  const strip = document.getElementById("strip"), [text, play, back, keep] = strip.querySelectorAll("button");
  function showStrip() {
    const list = Editor.changes(), last = list[list.length - 1];
    strip.hidden = !last;
    if (!last) return;
    text.replaceChildren(Object.assign(document.createElement("b"), { textContent: "Claude" }), " " + last.title + (list.length > 1 ? `, and ${list.length - 1} more` : ""));
    text.title = last.title; play.hidden = !last.where.length;
  }
  document.addEventListener("changes", showStrip);
  text.onclick = () => { text.blur(); Editor.showChange(); };
  play.onclick = () => {
    play.blur();
    const last = Editor.changes().slice(-1)[0], first = Math.min(...last.where.flatMap(w => w.bars));
    Editor.playFrom(bigEnough(first)[first].start);
  };
  back.onclick = async () => {
    back.blur(); back.disabled = true;
    const r = await Editor.takeBack();
    back.disabled = false;
    if (r.problem) Editor.message(r.problem);
    else if (r.left) Editor.message(`${r.left} ${r.left === 1 ? "note of this change stays" : "notes of this change stay"}, as you changed the music there since.`);
  };
  keep.onclick = () => { keep.blur(); Editor.keepChanges(); };

  return { forget, answer, pitch, nameOf, get on() { return on; } };
})();
