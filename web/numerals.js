// The harmony bar: keys and Roman numerals over the score, from what Harmony finds.
// In panorama it stays under the ribbon; in pages each line of music has a strip of its own.
const Numerals = (() => {
  const PITCHES = ["C", "D", "E", "F", "G", "A", "B"], SEMITONES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const QUALITY = { major: ["", "major"], minor: ["m", "minor"], diminished: ["°", "diminished"], augmented: ["+", "augmented"], dominant7: ["7", "seventh"],
    major7: ["maj7", "major seventh"], minor7: ["m7", "minor seventh"], "half-diminished7": ["ø7", "half-diminished seventh"],
    diminished7: ["°7", "diminished seventh"], dominant9: ["9", "ninth"] };
  const SIGN = { "-2": "𝄫", "-1": "♭", 0: "", 1: "♯", 2: "𝄪" };
  const bar = document.getElementById("harmony"), stage = document.getElementById("stage"), menu = document.getElementById("reading");
  let found = null, was = "", job = 0, chosen = null, picked = null; // picked: a moment in the chord whose music is colored

  const on = () => document.getElementById("harmonybar").checked;
  const pitchName = (pc, sharps) => { const s = Score.spell(60 + pc, sharps); return s.letter + SIGN[s.alter]; };
  const keyName = k => pitchName(k.tonic, k.sharps) + " " + k.mode;
  const chordName = (c, k) => pitchName(c.root, k.sharps) + QUALITY[c.quality][0] + (c.inversion ? "/" + pitchName(c.bass, k.sharps) : "");
  const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

  // A numeral with its figures raised, one above the other when there are two.
  function write(into, n, small) {
    into.append(n.base);
    if (n.figure && !small) {
      const f = make("span", "figure" + (/^\d\d$/.test(n.figure) ? " two" : ""));
      if (/^\d\d$/.test(n.figure)) f.append(make("i", "", n.figure[0]), make("i", "", n.figure[1])); else f.textContent = n.figure === "M7" ? "maj7" : n.figure;
      into.append(f);
    }
    if (n.of) into.append("/" + n.of);
    return into;
  }

  // What the analysis starts from: every track, also those not shown.
  function options() {
    const all = meta.tracks.map((t, i) => ({ name: t.name, notes: tracks[i] || [] }));
    return { tracks: all, meters: meta.meters, grid: +$("grid").value, triplets: $("triplets").checked,
      key: $("key").value !== "auto" ? +$("key").value : null, readings: Settings.readings() };
  }

  // Looks at the notes again if anything changed, a little at a time so that
  // editing stays quick. What was found before stays until then.
  function update() {
    if (!on() && !Staves.on() || !view) { job++; was = ""; if (!view) found = null; return draw(); }
    const what = options();
    const now = JSON.stringify([meta.file, what.meters, what.grid, what.triplets, what.key, what.readings, what.tracks.map(t => [t.name, Harmony.sum([t], 0, Infinity), t.notes.length])]);
    if (now !== was) {
      was = now;
      const mine = ++job, work = Harmony.steps(what);
      const go = () => {
        if (mine !== job) return;
        const until = performance.now() + 12;
        do {
          const r = work.next();
          if (r.done) { found = r.value; job++; return draw(); }
        } while (performance.now() < until);
        setTimeout(go);
      };
      go();
    }
    draw();
  }

  // Another project: nothing found in the last one applies to it.
  function opened() { job++; found = null; was = ""; picked = null; close(); draw(); }

  // For pages: moves the lines of music apart, so that each has a strip
  // and the harmony staves above its highest note.
  const ROOM = 64;
  let tops = [];
  function makeRoom(svg) {
    const lines = [...svg.querySelectorAll(".abcjs-staff-wrapper")], boxes = lines.map(g => g.getBBox());
    const room = (on() ? ROOM : 0) + Staves.units();
    if (!room) return;
    lines.forEach((g, i) => g.setAttribute("transform", `translate(0 ${(i + 1) * room})`));
    tops = boxes.map((b, i) => b.y + i * room);
    const [x, y, w, h] = svg.getAttribute("viewBox").split(" ").map(Number), taller = h + lines.length * room;
    svg.setAttribute("viewBox", [x, y, w, taller].join(" "));
    svg.parentNode.style.paddingBottom = taller / w * 100 + "%"; // abcjs keeps the shape of the page this way
  }

  // The key signature around a moment, or null if nothing was found or looked for.
  const keyAt = t => { const k = view && found && found.keys.find(k => t >= k.from && t < k.to); return k ? k.sharps : null; };

  const shown = () => on() && view && found && found.chords.length;

  function draw() { drawBar(); Staves.draw(); color(); }

  // While zooming: what is drawn moves and grows with the paper. Everything is
  // drawn again once the zoom settles.
  function zoom() {
    if (!strips.length) return;
    place(Editor.grownLines());
    const near = innerWidth / 2, boxes = strips.flatMap(s => s.blocks.filter(b => b.e.dataset.i).map(b => [b.e, b.e.getBoundingClientRect()]));
    fitText(boxes.filter(([, r]) => r.right > -near && r.left < innerWidth + near && r.bottom > 0 && r.top < innerHeight).map(([e]) => e));
    follow(); color(true);
  }

  // Puts every key and chord where its time falls on these lines of music.
  let strips = [];
  function place(lines) {
    const ratio = isPinned() ? 1 : stage.clientWidth / (document.querySelector("#paper svg").viewBox.baseVal.width || stage.clientWidth), size = Math.min(1, ratio), edge = 7 * size;
    for (const { strip, n, blocks } of strips) {
      const line = lines[n];
      if (!line) continue;
      if (!isPinned()) { strip.style.top = (tops[n] + 4) * ratio + "px"; strip.style.setProperty("--size", size); }
      for (const { e, from, to } of blocks) {
        const left = xOf(line, Math.max(from, line.from)) - edge, end = Math.min(to, line.to);
        e.style.left = left + "px"; e.style.width = Math.max(2, (end < line.to ? xOf(line, end) : line.staff.right + 4) - edge - left - 3) + "px";
      }
    }
  }
  const isPinned = () => $("panorama").checked && !printing;

  function drawBar() {
    stage.querySelectorAll(".harmony").forEach(e => e.remove());
    bar.replaceChildren(); strips = [];
    if (!shown()) return;
    const lines = Editor.lines();
    for (const [n, line] of lines.entries()) {
      const strip = make("div", "harmony"), blocks = [];
      const put = (e, from, to) => { blocks.push({ e, from, to }); strip.append(e); };
      for (const k of found.keys) if (k.to > line.from && k.from < line.to) {
        const e = make("div", "key");
        e.append(make("span", "", keyName(k)));
        put(e, k.from, k.to);
      }
      found.chords.forEach((c, i) => { if (c.to > line.from && c.from < line.to && !c.silent) block(c, i, put); });
      strips.push({ strip, n, blocks });
      if (isPinned()) { bar.append(strip); break; } // panorama is a single line
      stage.append(strip);
    }
    place(lines);
    fitText([...document.querySelectorAll(".harmony .chord")]);
    follow(); mark();
  }

  function block(c, i, put) {
    const key = found.keys[c.key], e = make("button", "chord " + (c.root === null ? "unclear" : c.sure < 0.5 ? "unsure " + c.family : c.family));
    e.type = "button"; e.tabIndex = -1; e.dataset.i = i;
    if (c.chromatic) e.classList.add("outside");
    if (c.chosen) e.classList.add("chosen");
    if (c.stale) e.classList.add("stale");
    e.title = (c.root === null ? "No clear chord" : chordName(c, key) + " in " + keyName(key)) + (c.stale ? ". The notes changed since you chose this." : c.chosen ? ". Chosen by you." : c.sure < 0.5 ? ". Ravel isn’t sure." : "");
    e.setAttribute("aria-label", placeOf(c) + ": " + e.title);
    e.onclick = () => { e.blur(); open(c, e); };
    put(e, c.from, c.to);
  }

  // Writes as much as there is room for: everything, no figures, or nothing. The color
  // stays, and pointing at a block tells the rest.
  function fitText(list) {
    for (const [size, brief] of [[1], [0.75], [1, true], [0.75, true]]) {
      for (const e of list) {
        const c = found.chords[e.dataset.i], more = c.stale ? " !" : c.sure < 0.5 && c.root !== null ? " ?" : "", text = make("span", "numeral");
        if (c.root === null || more && brief) text.append(more.trim() || "?"); else write(text, c.numeral, brief).append(more);
        text.style.fontSize = size + "em";
        e.replaceChildren(text);
      }
      list = list.filter(e => e.firstChild.offsetWidth > e.clientWidth - 2); // all at once: changes make measuring slow
    }
    list.forEach(e => e.replaceChildren());
  }

  function xOf(line, t) {
    const p = line.line;
    let lo = 0, hi = p.length - 1;
    while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (p[mid][0] <= t) lo = mid; else hi = mid; }
    const [a, x] = p[lo], [b, y] = p[hi];
    return x + (y - x) * Math.max(0, Math.min(1, (t - a) / (b - a || 1)));
  }

  // Moves the pinned bar along with the paper, and keeps the key in sight.
  function follow() {
    const strip = bar.firstChild;
    if (!strip) return;
    const x = stage.getBoundingClientRect().left;
    strip.style.transform = `translateX(${x}px)`;
    const band = $("staves").querySelector(".tint");
    if (band) band.style.transform = strip.style.transform;
    for (const e of strip.querySelectorAll(".key")) {
      const left = parseFloat(e.style.left), room = parseFloat(e.style.width) - e.firstChild.offsetWidth - 8;
      e.firstChild.style.transform = `translateX(${Math.max(0, Math.min(room, -x - left + 4))}px)`;
    }
  }

  // Shows which chord is sounding.
  let sounding = -1;
  function play(t) {
    const i = t === null || !shown() ? -1 : found.chords.findIndex(c => t < c.to);
    if (i !== sounding) { sounding = i; mark(); }
  }
  const mark = () => {
    const mine = pickedAt();
    document.querySelectorAll(".harmony .chord").forEach(e => { e.classList.toggle("now", +e.dataset.i === sounding); e.classList.toggle("picked", +e.dataset.i === mine); });
  };

  // The chord that was clicked last: the music under it takes its color, in the harmony staves and
  // in the score, until a click in the score or Escape. It is known by its time, as chords change.
  const pickedAt = () => picked === null || !shown() ? -1 : found.chords.findIndex(c => picked >= c.from && picked < c.to);
  function select(t) { picked = t; mark(); color(); }
  function color(growing) {
    document.querySelectorAll(".tint").forEach(e => e.remove());
    const c = found && found.chords[pickedAt()];
    if (!c || c.silent) return;
    const lines = growing ? Editor.grownLines() : Editor.lines(), pinned = isPinned(), ratio = pinned ? 1 : stage.clientWidth / (document.querySelector("#paper svg").viewBox.baseVal.width || stage.clientWidth);
    for (const { n, blocks } of strips) {
      const b = blocks.find(b => b.e.dataset.i && found.chords[b.e.dataset.i] === c), line = lines[n];
      if (!b || !line) continue;
      const band = () => { const e = make("div", "tint " + (c.root === null || c.sure < 0.5 ? "unsure" : c.family)); e.style.left = b.e.style.left; e.style.width = b.e.style.width; return e; };
      const e = band(), h = line.staff.bottom - line.staff.top;
      if (pinned) { // all the way down, as there is only one line
        e.style.top = 0; e.style.bottom = 0; stage.insertBefore(e, $("names"));
        if (!$("staves").hidden) $("staves").insertBefore(band(), $("staves").querySelector(".label"));
      } else {
        const top = (tops[n] + ROOM) * ratio, end = Math.min(line.bottom + h * 0.8, n + 1 < tops.length ? tops[n + 1] * ratio : Infinity);
        e.style.top = top + "px"; e.style.height = end - top + "px"; stage.append(e);
      }
    }
    follow();
  }
  function reveal() {
    const e = document.querySelector(".harmony .picked");
    if (!e) return;
    const { left, right } = e.getBoundingClientRect(), mid = innerHeight / 2;
    Editor.reveal(isPinned() ? { getBoundingClientRect: () => ({ left, right, top: mid, bottom: mid }) } : e);
  }
  // The click that closes the menu leaves the color, so that the music can be looked at.
  addEventListener("pointerdown", e => {
    if (picked !== null && !e.button && !menu.matches(":popover-open") && e.target.closest("#desk, #staves") && !e.target.closest(".harmony")) select(null);
  }, true);
  addEventListener("keydown", e => { if (e.key === "Escape" && picked !== null && !menu.matches(":popover-open")) select(null); }, true);

  // "Bar 3, beat 2" or "Bars 3 to 4".
  function placeOf(c) {
    const at = t => view.measures.findIndex(m => t < m.end), a = at(c.from), b = at(c.to - 1) < 0 ? view.measures.length - 1 : at(c.to - 1);
    if (a < 0) return "";
    if (a !== b) return `Bars ${a + 1} to ${b + 1}`;
    const m = view.measures[a], beat = t => Math.floor((t - m.start) / m.beat) + 1, x = beat(c.from), y = beat(c.to - 1);
    return `Bar ${a + 1}` + (c.from === m.start && c.to >= m.end ? "" : x === y ? `, beat ${x}` : `, beats ${x} to ${y}`);
  }

  // The menu for one chord: other readings, any chord, and the key.
  function open(c, e) {
    const key = found.keys[c.key], readings = Settings.readings();
    chosen = c;
    menu.replaceChildren(make("h3", "", placeOf(c)), make("p", "", c.stale ? "The notes here changed since you chose this chord." : c.chosen ? "You chose this reading."
      : c.root === null ? "No chord explains these notes well." : c.sure < 0.5 ? "Ravel isn’t sure about this one." : "Choose another reading if you hear it differently."));
    const pick = (label, hint, is, run) => {
      const b = make("button", "option"); b.type = "button"; b.setAttribute("aria-pressed", is);
      b.append(label, make("span", "hint", hint)); b.onclick = () => { close(); run(); };
      menu.append(b); return b;
    };
    const say = x => pitchName(x.root, key.sharps) + " " + QUALITY[x.quality][1];
    const list = (c.root === null ? [] : [{ root: c.root, quality: c.quality, inversion: c.inversion }]).concat(c.others);
    for (const x of list) pick(write(make("span", "numeral"), Harmony.numeral(key, x, x.inversion || 0).numeral), say(x), x.root === c.root, () => choose({ root: x.root, quality: x.quality }));
    pick("No clear chord", "", c.root === null, () => choose({ none: true }));

    const roots = make("select"), kinds = make("select"), row = make("div", "row"), use = make("button", "outlined", "Use");
    for (let i = 0; i < 12; i++) roots.add(new Option(pitchName((key.tonic + i) % 12, key.sharps), (key.tonic + i) % 12));
    for (const q in QUALITY) kinds.add(new Option(QUALITY[q][1], q));
    roots.value = c.root ?? key.tonic; kinds.value = c.quality || "major";
    roots.setAttribute("aria-label", "Root of the chord"); kinds.setAttribute("aria-label", "Kind of chord");
    use.type = "button"; use.onclick = () => { close(); choose({ root: +roots.value, quality: kinds.value }); };
    row.append(roots, kinds, use); menu.append(row);

    const keys = make("select"), label = make("label", "row", "Key of this section");
    keys.add(new Option("Auto", "auto"));
    for (const mode in Harmony.MODES) {
      const group = make("optgroup"); group.label = mode[0].toUpperCase() + mode.slice(1);
      for (let t = 0; t < 12; t++) group.append(new Option(usual(t, mode) + " " + mode, t + " " + mode));
      keys.append(group);
    }
    keys.value = key.chosen ? key.tonic + " " + key.mode : "auto";
    if (!key.chosen) keys.options[0].text = `Auto (${keyName(key)})`;
    keys.onchange = () => { close(); chooseKey(key, keys.value); };
    label.append(keys); menu.append(label);

    pick("Ask Claude about this chord", "", false, () => Chat.about(placeOf(c),
      `the chord in ${placeOf(c).replace(/^B/, "b")}, ` + (c.root === null ? "which Ravel can't name" : `which Ravel reads as ${chordName(c, key)} (${c.numeral.base + c.numeral.figure + (c.numeral.of ? "/" + c.numeral.of : "")}) in ${keyName(key)}`)));
    if (c.chosen) pick("Let Ravel decide again", "", false, () => keep(readings.filter(r => r.mode || r.to <= c.from || r.from >= c.to)));
    select(c.from);
    menu.showPopover();
    const r = e.getBoundingClientRect();
    // Beside the chord, so that its music stays in sight, or else below it.
    const w = menu.offsetWidth, left = r.right + 8 + w < innerWidth ? r.right + 8 : r.left - 8 - w > 0 ? r.left - 8 - w : Math.max(8, Math.min(r.left, innerWidth - w - 8));
    menu.style.left = left + "px";
    menu.style.top = (r.bottom + 8 + menu.offsetHeight < innerHeight ? r.bottom + 8 : Math.max(8, r.top - menu.offsetHeight - 8)) + "px";
    menu.querySelector(".option").focus({ preventScroll: true });
  }
  const close = () => { if (menu.matches(":popover-open")) menu.hidePopover(); };
  menu.addEventListener("keydown", e => {
    e.stopPropagation(); // not an editing shortcut
    const all = [...menu.querySelectorAll(".option")], i = all.indexOf(document.activeElement);
    if (i >= 0 && /^Arrow(Up|Down)$/.test(e.key)) { e.preventDefault(); all[(i + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length].focus(); }
  });

  // The key's usual name: as few sharps or flats as possible.
  const usual = (tonic, mode) => { const n = (tonic * 7 + Harmony.MODES[mode] + 5) % 12 - 5; return pitchName(tonic, n); };

  // A new choice takes the place of older ones in the same stretch.
  const keep = list => { Settings.changeReadings(list.sort((a, b) => a.from - b.from)); update(); };
  const choose = chord => correct([{ from: chosen.from, to: chosen.to, chord }]);
  function chooseKey({ from, to }, value) {
    const [tonic, mode] = value.split(" ");
    correct([{ from, to, key: value === "auto" ? null : { tonic: +tonic, mode } }]);
  }
  // Each has a chord, a key or both for a stretch of time, as in readings; null lets Ravel decide there.
  function correct(list) {
    const all = meta.tracks.map((t, i) => ({ name: t.name, notes: tracks[i] || [] }));
    let now = Settings.readings();
    for (const { from, to, chord, key } of list) {
      if (chord !== undefined) now = cut(r => !r.mode, from, to, now).concat(chord ? { from, to, ...chord, sum: Harmony.sum(all, from, to) } : []);
      if (key !== undefined) now = cut(r => r.mode, from, to, now).concat(key ? { from, to, ...key } : []);
    }
    keep(now);
  }
  // The readings there are, without that kind of one between two times.
  const cut = (kind, from, to, list) => list.flatMap(r => !kind(r) || r.to <= from || r.from >= to ? [r]
    : r.mode ? [{ ...r, to: from }, { ...r, from: to }].filter(x => x.from < x.to) : []);

  // For the staves below the bar: where theirs begin on each line of a page, and a chord in words.
  const topOf = n => tops[n] + (on() ? ROOM : 0);
  const nameOf = i => { const c = found && found.chords[i]; return c && c.root !== null ? pitchName(c.root, found.keys[c.key].sharps) + " " + QUALITY[c.quality][1] + " (" + c.numeral.base + (c.numeral.of ? "/" + c.numeral.of : "") + ")" : ""; };

  return { select, reveal, get selected() { return found && found.chords[pickedAt()]; }, placeOf, correct, keyAt, options, keyName, chordName, xOf, topOf, nameOf, update, draw, zoom, makeRoom, opened, follow, play, close, get found() { return found; } };
})();
