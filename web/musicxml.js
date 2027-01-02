// Writes a piece as MusicXML 4.0, for other notation programs. It takes the score as Score.toABC lays it out, so
// rhythm, voices, spelling and markings are those on the page. Times are in ticks, 960 per quarter.
// Every track becomes a part of its own, also those that share a staff on the page: other programs expect one
// for each player. Pure, and also loads in Node.
(function(root) {
  const Score = root.Score || require("./score.js").Score;
  const Q = 960;
  const TYPES = [[8, "breve"], [4, "whole"], [2, "half"], [1, "quarter"], [1 / 2, "eighth"], [1 / 4, "16th"], [1 / 8, "32nd"], [1 / 16, "64th"]];
  const FLAGS = { "eighth": 1, "16th": 2, "32nd": 3, "64th": 4 };
  const CLEFS = { treble: ["G", 2], bass: ["F", 4], alto: ["C", 3], tenor: ["C", 4] };
  const ACCIDENTALS = { "-2": "flat-flat", "-1": "flat", 0: "natural", 1: "sharp", 2: "double-sharp" };
  // By what Score writes for each: where it goes among a note's notations, and its name there.
  const MARKS = { ".": ["articulations", "<staccato/>"], "!tenuto!": ["articulations", "<tenuto/>"], "!accent!": ["articulations", "<accent/>"],
    "!breath!": ["articulations", "<breath-mark/>"], "!trill!": ["ornaments", "<trill-mark/>"], "!///!": ["ornaments", '<tremolo type="single">3</tremolo>'],
    "!open!": ["technical", "<harmonic/>"], "!+!": ["technical", "<stopped/>"] };
  const GESTURES = { scoop: "<scoop/>", doit: "<doit/>", fall: "<falloff/>" };
  // General MIDI sounds, so that a part isn't a piano when another program plays it.
  const SOUNDS = [[/piccolo(?! trumpet)/, 73], [/flute/, 74], [/recorder/, 75], [/english horn|cor anglais/, 70], [/oboe/, 69], [/clarinet|basset/, 72], [/bassoon/, 71],
    [/soprano sax/, 65], [/tenor sax/, 67], [/bari\w* sax/, 68], [/sax/, 66], [/\bhorns?\b/, 61], [/trumpet|cornet|fl[uü]gel/, 57], [/trombone/, 58], [/tuba|euphonium/, 59], [/brass/, 62],
    [/timpani/, 48], [/glockenspiel/, 10], [/vibraphone/, 12], [/marimba/, 13], [/xylophone/, 14], [/celesta/, 9], [/harpsichord/, 7], [/harp/, 47], [/organ/, 20], [/bass guitar|electric bass/, 34], [/guitar|lute|mandolin/, 25], [/piano|keyboard/, 1],
    [/violin/, 41], [/viola/, 42], [/cello/, 43], [/bass\b|contrabass|kontrabass/, 44], [/soprano|mezzo|\balto\b|\btenor\b|choir|chorus|voice|vocal/, 53], [/string/, 49]];

  const safe = s => String(s).replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const group = (list, key) => list.reduce((m, x) => m.set(key(x), [...(m.get(key(x)) || []), x]), new Map());

  // The written value of a length, with its dots.
  function valueOf(ticks) {
    for (const [quarters, type] of TYPES) for (const [dots, much] of [[0, 1], [1, 1.5], [2, 1.75]])
      if (Math.abs(quarters * Q * much - ticks) < 0.5) return { type, dots };
    return null;
  }

  // Which of the notes of one voice in a bar are joined by beams, as on the page: within a beat, up to the next rest.
  function beams(pieces, m) {
    const runs = [];
    let run = [];
    pieces.forEach(p => {
      const beat = p.trip ? Q : m.beat, flags = p.notes.length && p.value ? FLAGS[p.value.type] || 0 : 0;
      if (!flags || (p.a - m.start) % beat === 0) run = [];
      if (flags) { if (!run.length) runs.push(run); run.push({ p, flags }); }
    });
    for (const r of runs) if (r.length > 1) r.forEach(({ p, flags }, i) => {
      for (let level = 1; level <= flags; level++) {
        const before = i > 0 && r[i - 1].flags >= level, after = i + 1 < r.length && r[i + 1].flags >= level;
        p.beams.push(before && after ? "continue" : before ? "end" : after ? "begin" : i ? "backward hook" : "forward hook");
      }
    });
  }

  // Brackets for triplets: one for each beat that has them.
  function triplets(pieces, m) {
    for (const list of group(pieces.filter(p => p.trip), p => Math.floor((p.a - m.start) / Q)).values()) {
      if (list.every(p => p.hidden)) continue;
      list.forEach(p => p.whole = true); // also what is hidden, as other programs want every triplet complete
      list[0].tuplet = "start"; list[list.length - 1].tuplet = "stop";
    }
  }

  // What stands over and under a staff: words, dynamics and hairpins, each at its time. "late" ones belong to the end
  // of what comes before. Those at the same time are in the order in which they must be read.
  function directionsOf(v, number, dynamics, numbered, barOf, last) {
    const out = [], levels = new Set(Object.keys(Score.LEVELS));
    const add = (t, rank, where, what, sound = "", late = false) => out.push({ t, rank, late, xml:
      `<direction placement="${where}"><direction-type>${what}</direction-type><staff>${number}</staff>${sound}</direction>` });
    const hairpins = [], wedge = (from, to, sign, late) => hairpins.push({ from, to, sign, late });
    const draw = ({ from, to, sign, late, n }) => {
      add(from, 3, "below", `<wedge type="${sign === "<" ? "crescendo" : "diminuendo"}" number="${n}"/>`);
      add(to, 0, "below", `<wedge type="stop" number="${n}"/>`, "", late);
    };
    for (const s of v.data.signs) {
      if (s.kind === "text" && !GESTURES[s.label]) add(s.on, 1, "above", `<words font-style="italic">${safe(s.label)}</words>`,
        /^(pizz\.|arco)$/.test(s.label) ? `<sound pizzicato="${s.label === "arco" ? "no" : "yes"}"/>` : "");
      if (s.kind === "dynamic") add(s.on, 2, "below", `<dynamics>${levels.has(s.label) ? `<${s.label}/>` : `<other-dynamics>${safe(s.label)}</other-dynamics>`}</dynamics>`);
    }
    if (!dynamics) return out;
    for (const h of v.data.hairpins) wedge(h.on, h.to, h.sign, false);
    const seen = new Set();
    for (const n of v.notes) { // hairpins inside one note
      const shape = Score.shapeOf(n.raw[7]), mid = Math.round((n.on + n.off) / 2);
      if (!shape || seen.has(n.on)) continue;
      seen.add(n.on);
      if (shape === "Crescendo" || shape === "Diminuendo") wedge(n.on, n.off, shape === "Crescendo" ? "<" : ">", true);
      else { const up = shape === "Swell"; wedge(n.on, mid, up ? "<" : ">", true); wedge(mid, n.off, up ? ">" : "<", true); }
    }
    // Those that are open at once need different numbers, also on the other staves of the part, which are written a bar
    // at a time. Two that only meet get different ones as well.
    for (const h of hairpins) {
      // Snapped to the grid, the last note can reach a little past the last bar. Nothing is written there.
      if (h.from >= last) continue;
      if (h.to >= last) Object.assign(h, { to: last, late: true });
      Object.assign(h, { number, first: barOf(h.from), last: barOf(h.to) });
      const taken = new Set(numbered.filter(o => o.number === number ? o.from <= h.to && h.from <= o.to : o.first <= h.last && h.first <= o.last).map(o => o.n));
      h.n = 1;
      while (taken.has(h.n)) h.n++;
      if (h.n > 16) continue; // more than the format allows
      numbered.push(h); draw(h);
    }
    return out;
  }

  // parts: [{ name, notes, clef }], one for each track, from the top of the score. opts as for Score.toABC.
  function write(parts, opts) {
    const view = Score.toABC(parts, { ...opts, panorama: true }), { key, measures } = view;
    const out = ['<?xml version="1.0" encoding="UTF-8" standalone="no"?>',
      '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">', '<score-partwise version="4.0">'];
    out.push(`<work><work-title>${safe(opts.title || "")}</work-title></work>`, "<identification><encoding><software>Ravel</software>"
      + '<supports element="accidental" type="yes"/><supports element="beam" type="yes"/></encoding></identification>', "<part-list>");
    parts.forEach((p, i) => {
      const id = "P" + (i + 1), what = Score.instrument(p.name) || "", sound = SOUNDS.find(([like]) => like.test(what));
      out.push(`<score-part id="${id}"><part-name>${safe(p.name)}</part-name><score-instrument id="${id}-I1"><instrument-name>${safe(p.name)}</instrument-name></score-instrument>`
        + (sound ? `<midi-instrument id="${id}-I1"><midi-channel>${[1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16][i % 15]}</midi-channel><midi-program>${sound[1]}</midi-program></midi-instrument>` : "") + "</score-part>");
    });
    out.push("</part-list>");
    parts.forEach((p, i) => {
      out.push(`<part id="P${i + 1}">`);
      writePart(out, view.voices.filter(v => v.part === i), measures, key, { ...opts, first: !i });
      out.push("</part>");
    });
    out.push("</score-partwise>");
    return out.join("\n") + "\n";
  }

  function writePart(out, staves, measures, key, opts) {
    const raised = staves[0].octave, all = [], last = measures[measures.length - 1].end, open = new Map(); // open: the slurs that haven't ended, with their numbers
    staves.forEach((v, s) => {
      const signs = group(v.data.signs.filter(x => x.kind === "mark" || x.kind === "slur"), x => x.on);
      v.data.layers.forEach((layer, k) => all.push({ staff: s, number: all.length + 1, layer, at: v.data.slots[k], signs, open, last, slurs: v.data.signs.filter(x => x.kind === "slur" && x.layer === v.data.slots[k]) }));
    });
    const directions = [], numbered = [], barOf = t => { const k = measures.findIndex(m => t < m.end); return k < 0 ? measures.length : k; };
    staves.forEach((v, s) => directions.push(directionsOf(v, s + 1, opts.dynamics, numbered, barOf, last)));
    measures.forEach((m, k) => {
      const before = measures[k - 1], long = m.end - m.start;
      out.push(`<measure number="${k + 1}">`);
      const meter = !before || before.num !== m.num || before.den !== m.den;
      if (meter) out.push("<attributes>" + (k ? "" : `<divisions>${Q}</divisions><key><fifths>${key}</fifths></key>`)
        + `<time><beats>${m.num}</beats><beat-type>${m.den}</beat-type></time>`
        + (k ? "" : (staves.length > 1 ? `<staves>${staves.length}</staves>` : "")
          + staves.map((v, s) => `<clef number="${s + 1}"><sign>${CLEFS[v.clef][0]}</sign><line>${CLEFS[v.clef][1]}</line></clef>`).join("")
          + (raised ? `<transpose><diatonic>0</diatonic><chromatic>0</chromatic><octave-change>${-raised}</octave-change></transpose>` : "")) + "</attributes>");
      if (!k && opts.first && opts.bpm) out.push(`<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${Math.round(opts.bpm)}</per-minute></metronome></direction-type><sound tempo="${+opts.bpm.toFixed(3)}"/></direction>`);

      let started = false;
      staves.forEach((v, s) => {
        // The first voice that is written takes along what stands over and under the staff.
        const acc = {}, sounding = all.filter(x => x.staff === s && x.layer[k].marks.some(p => !p.hidden));
        const todo = directions[s].filter(d => d.late ? d.t > m.start && d.t <= m.end : d.t >= m.start && d.t < m.end)
          .sort((a, b) => a.t - b.t || a.rank - b.rank);
        // Signs depend on all voices of the staff, in the order of time, so they are found first.
        const pieces = new Map(sounding.map(x => [x, x.layer[k].marks.map(p => ({ ...p, beams: [], value: valueOf(p.trip ? (p.b - p.a) * 1.5 : p.b - p.a) }))]));
        const heads = [...pieces.values()].flat().sort((a, b) => a.a - b.a);
        for (const p of heads) p.heads = p.notes.slice().sort((a, b) => a.p - b.p).filter((n, j, list) => !j || list[j - 1].p !== n.p).map(n => {
          const same = p.notes.filter(x => x.p === n.p); // two in one voice are one note here, as on the page
          const s = Score.spell(n.p, key, n.raw[8]), octave = s.octave + raised, id = s.letter + octave, tied = same.some(x => x.on < p.a);
          const show = !tied && s.alter !== (id in acc ? acc[id] : Score.keyAlter(s.letter, key));
          if (show) acc[id] = s.alter;
          return { n, letter: s.letter, alter: s.alter, octave, tied, on: p.b < last && same.some(x => x.off > p.b), show };
        });
        for (const [x, list] of pieces) {
          if (started) out.push(`<backup><duration>${long}</duration></backup>`);
          started = true;
          const words = x === sounding[0] ? todo : [], silent = list.every(p => !p.notes.length);
          if (!silent) { beams(list, m); triplets(list, m); }
          const shown = silent ? [{ a: m.start, b: m.end, heads: [], notes: [], bar: true }] : list;
          shown.forEach(p => {
            while (words.length && !words[0].late && words[0].t <= p.a) out.push(words.shift().xml);
            if (p.hidden && !p.whole) out.push(`<forward><duration>${p.b - p.a}</duration><voice>${x.number}</voice><staff>${s + 1}</staff></forward>`);
            else writeNotes(out, p, x, s + 1, staves.length > 1, sounding.length > 1 ? x.layer[k].stem : "auto", opts);
            // What belongs inside a note comes after it, with a step back in time: not every program reads <offset>.
            let now = p.b;
            const move = t => { if (t !== now) out.push(`<${t < now ? "backup" : "forward"}><duration>${Math.abs(t - now)}</duration></${t < now ? "backup" : "forward"}>`); now = t; };
            while (words.length && (words[0].late ? words[0].t <= p.b : words[0].t < p.b)) { move(words[0].t); out.push(words.shift().xml); }
            move(p.b);
          });
        }
      });
      if (k === measures.length - 1) out.push('<barline location="right"><bar-style>light-heavy</bar-style></barline>');
      out.push("</measure>");
    });
  }

  // One rest, note or chord of a voice, in the order in which MusicXML wants its details.
  function writeNotes(out, p, voice, staff, several, stem, { lyrics }) {
    const place = `<voice>${voice.number}</voice>`, type = p.value && !p.bar ? `<type>${p.value.type}</type>` + "<dot/>".repeat(p.value.dots) : "";
    const ratio = p.trip ? "<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes><normal-type>eighth</normal-type></time-modification>" : "";
    const where = several ? `<staff>${staff}</staff>` : "", bracket = p.tuplet ? `<tuplet type="${p.tuplet}"${p.tuplet === "start" ? ' bracket="yes"' : ""}/>` : "";
    const duration = `<duration>${p.b - p.a}</duration>`;
    if (!p.heads.length) return out.push((p.hidden ? '<note print-object="no">' : "<note>") + (p.bar ? '<rest measure="yes"/>' : "<rest/>") + duration + place + type + ratio + where
      + (bracket ? `<notations>${bracket}</notations>` : "") + "</note>");
    const fresh = p.heads.some(h => !h.tied), own = fresh && (voice.signs.get(p.a) || []).filter(x => x.layer === voice.at) || [];
    const inside = { ornaments: "", technical: "", articulations: "" };
    for (const x of own) if (MARKS[x.label]) inside[MARKS[x.label][0]] += MARKS[x.label][1];
    for (const a in GESTURES) if (p.notes.some(n => n.on === p.a && n.arts.includes(a))) inside.articulations += GESTURES[a];
    // A slur ends where the last of the notes under it does. Until then its number is taken.
    let slur = "";
    for (const x of voice.slurs) if (voice.open.has(x) && p.heads.some(h => h.n.on === x.to) && p.b >= Math.min(voice.last, Math.max(...p.heads.filter(h => h.n.on === x.to).map(h => h.n.off)))) {
      slur += `<slur type="stop" number="${voice.open.get(x)}"/>`; voice.open.delete(x);
    }
    for (const x of own) if (x.kind === "slur" && x.to < voice.last) {
      const taken = [...voice.open.values()], free = [1, 2, 3, 4, 5, 6].find(n => !taken.includes(n));
      if (free) { voice.open.set(x, free); slur += `<slur type="start" number="${free}"/>`; }
    }
    const sung = lyrics && p.notes.filter(n => n.on === p.a).map(n => Score.cleanLyric(n.lyric || "")).find(Boolean);
    p.heads.forEach((h, j) => {
      const ties = (h.tied ? ["stop"] : []).concat(h.on ? ["start"] : []);
      const notations = ties.map(t => `<tied type="${t}"/>`).join("") + (j ? "" : slur + bracket + Object.entries(inside).map(([name, xml]) => xml && `<${name}>${xml}</${name}>`).join(""));
      out.push("<note>" + (j ? "<chord/>" : "") + `<pitch><step>${h.letter}</step>${h.alter ? `<alter>${h.alter}</alter>` : ""}<octave>${h.octave}</octave></pitch>` + duration
        + ties.map(t => `<tie type="${t}"/>`).join("") + place + type + (h.show ? `<accidental>${ACCIDENTALS[h.alter]}</accidental>` : "") + ratio
        + (stem !== "auto" ? `<stem>${stem}</stem>` : "") + where + (j ? "" : p.beams.map((b, l) => `<beam number="${l + 1}">${b}</beam>`).join(""))
        + (notations ? `<notations>${notations}</notations>` : "") + (sung && !j ? `<lyric><syllabic>single</syllabic><text>${safe(sung.replace(/~/g, " "))}</text></lyric>` : "") + "</note>");
    });
  }

  root.MusicXML = { write };
})(typeof module === "object" ? module.exports : window);
