// Answers what Claude asks about the score, as text, while the Claude switch is on.
// The switch is off each time the app opens, by request: what Claude reads leaves Ravel.
// src/claude_tools.json tells Claude about the tools and how notes are written.
const Claude = (() => {
  const Q = 960, LONG = 40000; // as many characters as an answer may have
  const button = document.getElementById("claude");
  let on = false, calm = null;

  class Problem extends Error {} // something Claude can act on or pass on

  function show() {
    button.setAttribute("aria-checked", on);
    button.title = on ? "Claude can read this score. What it reads is kept with your conversation. Click to stop."
      : "Let Claude read the score that is open here. What it reads is kept with your conversation.";
  }
  button.onclick = () => { button.blur(); on = !on; show(); document.dispatchEvent(new Event("claude")); };
  show();

  const sleep = ms => new Promise(done => setTimeout(done, ms));
  const number = x => String(Math.round(x * 1000) / 1000);
  const range = (word, a, b) => a === b ? `${word} ${a}` : `${word}s ${a} to ${b}`;
  const nameOf = i => `${i + 1}. ${meta.tracks[i].name || "Track " + (i + 1)}`;

  // ---- The piece ----

  // Times played by hand land near the beat; the small difference isn't music to read.
  const tidy = t => { const near = Math.round(t / 40) * 40; return Math.abs(near - t) <= 12 ? near : t; };

  async function piece() {
    if (!meta || connection === "opening" || connection === "closed")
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
  const old = () => connection === "clipboard" ? "\nThis is the score as Ravel last saw it. If the user changed it in Instrument X since, ask them to click Refresh in Ravel." : "";

  // ---- The tools ----

  const TOOLS = {
    async look_at_piece() {
      const p = await piece(), { bars, key } = p, out = [`Title: ${scoreTitle()}`, `Tempo: ${number(meta.bpm)} at the start`];
      out.push("Meter: " + meta.meters.map(([bar, a, b]) => `${a}/${b}` + (bar ? ` from bar ${bar + 1}` : "")).join(", "));
      out.push(`Key signature: ${Score.KEYS[key]} major or its relative minor` + ($("key").value === "auto" ? ", as Ravel guesses" : ", chosen by the user"));
      out.push("Length: " + (bars.length ? `${bars.length} ${bars.length === 1 ? "bar" : "bars"}` : "no notes yet"));
      out.push("", "Tracks:");
      for (const i of order()) {
        const notes = p.all[i], by = notes.slice().sort((a, b) => a[2] - b[2]);
        out.push(nameOf(i) + (notes.length ? `: ${notes.length} notes, ${pitch(by[0], key)} to ${pitch(by[by.length - 1], key)}` : ": no notes"));
      }
      const { bars: whole, notes } = Editor.selection();
      out.push("", "Selected in Ravel: " + (whole ? `${range("bar", whole.from + 1, whole.to + 1)} of ${whole.tracks.map(nameOf).join(", ")}`
        : notes.length ? notes.map(({ track, notes: sel }) => `${sel.length} ${sel.length === 1 ? "note" : "notes"} of ${nameOf(track)}, `
          + range("bar", barAt(bars, sel[0][0]) + 1, barAt(bars, sel[sel.length - 1][0]) + 1)).join("; ") : "nothing"));
      if (pos) out.push(`Playhead: bar ${barAt(bars.length ? bars : [{ end: Infinity }], pos.at) + 1}` + (pos.playing ? ", playing" : ""));
      return out.join("\n") + old();
    },

    async read_music(args) {
      const p = await piece(), [a, b] = barsOf(p, args);
      const wanted = args.tracks && args.tracks.length ? args.tracks.map(n => n - 1) : order();
      const wrong = wanted.find(i => !meta.tracks[i]);
      if (wrong !== undefined) throw new Problem(`There is no track ${wrong + 1}. Use the numbers from look_at_piece.`);
      const inBar = new Map(wanted.map(i => [i, p.bars.map(() => [])])), levels = {};
      for (const i of wanted) for (const raw of p.all[i]) {
        const n = raw.slice(); n[0] = tidy(n[0]); n[1] = tidy(n[1]);
        const first = barAt(p.bars, n[0]), last = barAt(p.bars, n[1] - 1);
        for (let k = Math.max(a, first); k <= Math.min(b, last); k++) inBar.get(i)[k].push(k === first ? n : { from: first, n });
      }
      const out = ["Tracks: " + wanted.map(nameOf).join(", "), "A track that isn't listed in a bar is silent there."];
      let size = 0, meter = "";
      for (let k = a; k <= b; k++) {
        const m = p.bars[k], length = number((m.end - m.start) / Q), lines = [];
        for (const i of wanted) {
          const here = inBar.get(i)[k];
          if (here.length) lines.push(`${i + 1}: ` + bar(here, m, p.key, i, levels));
        }
        const text = `\nBar ${k + 1}` + (length !== meter ? ` (${length} quarters long)` : "") + "\n" + (lines.join("\n") || "silent");
        if (size && size + text.length > LONG) { out.push(`\nStopped before bar ${k + 1}, as this is long. Read on from there.`); break; }
        out.push(text); size += text.length; meter = length;
      }
      return out.join("\n") + old();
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

  async function answer({ id, tool, args }) {
    if (!on) return Transport.answer(id, false, "The Claude switch in Ravel is off. Ask the user to turn it on, at the top right of Ravel's window.");
    button.classList.add("reading");
    clearTimeout(calm); calm = setTimeout(() => button.classList.remove("reading"), 1200);
    try {
      if (!Object.hasOwn(TOOLS, tool)) throw new Problem("This version of Ravel can't do that. Ask the user to update Ravel.");
      const text = await TOOLS[tool](args || {});
      // The user may have switched it off in the meantime.
      on ? Transport.answer(id, true, text) : Transport.answer(id, false, "The user turned the Claude switch off.");
    } catch (e) {
      Transport.answer(id, false, e instanceof Problem ? e.message : "Something went wrong in Ravel: " + e.message);
    }
  }

  return { answer, pitch, nameOf, get on() { return on; } };
})();
