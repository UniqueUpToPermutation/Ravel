// The harmony staves: every track on one grand staff, lined up with the score. Each chord is
// written once, in the colors of the instruments that play it. Dissonances are ringed in orange or
// red, with arrows to where they resolve. What to show comes from Reduction. In panorama they stay under the harmony bar; in pages each line has its own.
const Staves = (() => {
  const GAP = 7.75, NS = "http://www.w3.org/2000/svg"; // GAP: between staff lines, as abcjs draws them at 100%
  const MIN = 0.55, MAX = 1.25, BETWEEN = 5.5, MIDDLE = 60;
  const SIGN = { "-2": "𝄫", "-1": "♭", 0: "", 1: "♯", 2: "𝄪" }, ACCIDENTAL = { "-2": "dblflat", "-1": "flat", 0: "nat", 1: "sharp", 2: "dblsharp" };
  const KINDS = { passing: "Passing tone", neighbor: "Neighbor tone", suspension: "Suspension", retardation: "Retardation", appoggiatura: "Appoggiatura",
    anticipation: "Anticipation", pedal: "Pedal tone", escape: "Escape tone", free: "Outside the chord", seventh: "Seventh of the chord", ninth: "Ninth of the chord",
    tritone: "Tritone", augmented: "Augmented fifth" };
  // One for each staff of the score, in order. None is near the orange and red of dissonances, and any two
  // can be told apart, also by the color-blind. A ninth starts over, which puts it far from its double.
  const COLORS = ["#0050b0", "#b09000", "#900080", "#0090b0", "#307000", "#f040b0", "#8020f0", "#a080f0"], MOST = 4;
  const el = id => document.getElementById(id), box = el("staves"), stage = el("stage"), card = el("dissonance"), list = el("harmonytracks");
  let colors = new Map(), reduced = null, from = null, who = "", shapes = null, heads = [], wide = 1; // wide: the paper, when they were drawn

  const included = () => meta.tracks.map((t, i) => i).filter(i => Harmony.pitched(meta.tracks[i]) && !Settings.apart(i));
  const on = () => el("staveson").checked;
  const pinned = () => el("panorama").checked && !printing;
  const stepOf = s => s.octave * 7 + "CDEFGAB".indexOf(s.letter);
  const spell = (p, alter) => Score.spell(p, view.key, alter);
  const nameOf = (p, alter) => { const s = spell(p, alter); return s.letter + SIGN[s.alter] + s.octave; };
  const trackName = i => meta.tracks[i].name || "Track " + (i + 1);
  const make = (tag, attributes, parent) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attributes) e.setAttribute(k, attributes[k]);
    if (parent) parent.append(e);
    return e;
  };

  // Instruments that share a staff share a color, whichever tracks are shown.
  function choose() {
    const all = order().filter(i => tracks[i] && Harmony.pitched(meta.tracks[i])), named = all.map(i => ({ name: meta.tracks[i].name || "", notes: tracks[i], clef: Settings.clef(i), id: i }));
    const groups = el("combine").checked ? Score.group(named) : named.map((t, k) => [k]);
    colors = new Map(groups.flatMap((list, n) => list.map(k => [all[k], n % COLORS.length])));
  }
  const colorOf = i => on() && colors.has(i) && !Settings.apart(i) ? COLORS[colors.get(i)] : null;
  // A note of several instruments is striped. With more than four the stripes would be too thin, so it is black.
  function paint(of) {
    const mix = [...new Set(of.map(o => colors.get(o.track)))].filter(n => n !== undefined).sort((a, b) => a - b);
    if (!mix.length || mix.length > MOST) return "";
    if (mix.length === 1) return COLORS[mix[0]];
    const id = "mix-" + mix.join("-");
    if (!el(id)) {
      const g = make("linearGradient", { id }, shapes.defs);
      mix.forEach((n, k) => [k, k + 1].forEach(x => make("stop", { offset: x / mix.length, "stop-color": COLORS[n] }, g)));
    }
    return `url(#${id})`;
  }
  // A swatch at the start of each staff, and on the names that stay while the score scrolls.
  function swatches() {
    stage.querySelectorAll(".swatch").forEach(e => e.remove());
    if (!on() || !view) return;
    for (const { voice, staff } of Editor.staffs()) {
      const color = colorOf(view.voices[voice].tracks[0]);
      if (!color) continue;
      const e = document.createElement("div"), h = staff.bottom - staff.top, w = h * 0.17, brace = view.voices[voice].staves > 1 ? h * 0.36 : 0;
      e.className = "swatch";
      const left = staff.left - w * 1.6 - brace;
      Object.assign(e.style, { left: left + "px", top: staff.top + "px", transformOrigin: `${-left}px ${-staff.top}px`, width: w + "px", height: h + "px", background: color });
      stage.append(e);
    }
  }

  // How far the music goes above and below the staves, in gaps.
  function reach() {
    let low = 43, high = 77;
    for (const i of included()) for (const n of tracks[i] || []) { low = Math.min(low, n[2]); high = Math.max(high, n[2]); }
    return { above: Math.max(2, (stepOf(spell(high)) - 38) / 2 + 1) + 2, below: Math.max(1, (18 - stepOf(spell(low))) / 2) + 1.5 };
  }
  // Their height at 100%.
  function units() {
    if (!on() || !view) return 0;
    const r = reach();
    return (r.above + 4 + BETWEEN + 4 + r.below) * GAP;
  }

  // In panorama the staves are as large as the score, within reason. Returns the zoom at
  // which both fit in the window, as each takes room from the other.
  const sizeAt = zoom => Math.max(MIN, Math.min(MAX, zoom));
  function fit(natural, room) {
    const own = pinned() ? units() : 0, both = room / (natural + own);
    return own && both < MIN ? (room - own * MIN) / natural : both;
  }
  function resize(zoom) {
    box.hidden = !on() || !view || !pinned();
    box.style.height = units() * sizeAt(zoom) + "px";
  }

  // The shapes of clefs, noteheads and accidentals, taken from abcjs once, with a gap of 1.
  function learn() {
    const div = document.createElement("div");
    div.style.cssText = "position:absolute;visibility:hidden;width:900px";
    document.body.append(div);
    ABCJS.renderAbc(div, "X:1\nL:1/4\n%%score {A B}\nK:C\nV:A clef=treble\nV:B clef=bass\n[V:A] ^B _B =B ^^B | __B x3 | B4 |\n[V:B] x4 | x4 | x4 |", { add_classes: true, staffwidth: 800 });
    const staves = [...div.querySelectorAll(".abcjs-staff")].map(s => s.getBBox()).filter(b => b.width).sort((a, b) => a.y - b.y), gap = staves[0].height / 4;
    shapes = { width: {} };
    const defs = shapes.defs = make("defs", {}, make("svg", { width: 0, height: 0, style: "position:absolute", "aria-hidden": "true" }, document.body));
    const take = (id, part, staff, side) => {
      const b = part.getBBox(), paths = part.tagName === "path" ? [part] : [...part.querySelectorAll("path")];
      const g = make("g", { id: "shape-" + id }, defs), x = b.x + b.width * side;
      for (const p of paths) make("path", { d: p.getAttribute("d"), transform: `scale(${1 / gap}) translate(${-x} ${-(staff.y + staff.height / 2)})` }, g);
      shapes.width[id] = b.width / gap;
    };
    const named = name => div.querySelector(`[data-name="${name}"]`), notes = [...div.querySelectorAll(".abcjs-notehead")];
    take("treble", named("clefs.G"), staves[0], 0); take("bass", named("clefs.F"), staves[1], 0);
    take("black", notes[0], staves[0], 0.5); take("whole", notes[notes.length - 1], staves[0], 0.5);
    for (const a in ACCIDENTAL) take("sign" + a, named("accidentals." + ACCIDENTAL[a]), staves[0], 1);
    div.remove();
  }

  function draw() {
    box.replaceChildren(); stage.querySelectorAll(".staves").forEach(e => e.remove());
    heads = []; if (on() && view) choose();
    swatches(); wide = Editor.paperWidth();
    if (!on() || !view) { mark(); reduced = from = null; return; }
    if (!shapes) learn();
    const found = Numerals.found, now = included().join();
    if (!found || !found.chords.length) reduced = from = null;
    else if (found !== from || now !== who) {
      from = found; who = now;
      reduced = Reduction.reduce({ tracks: included().map(i => ({ id: i, name: meta.tracks[i].name, notes: tracks[i] || [] })), meters: meta.meters,
        grid: +el("grid").value, triplets: el("triplets").checked, chords: found.chords });
    }
    const ratio = stage.clientWidth / (document.querySelector("#paper svg").viewBox.baseVal.width || stage.clientWidth);
    for (const [n, line] of Editor.lines().entries()) {
      const gap = (pinned() ? sizeAt(scale) : ratio) * GAP, svg = write(line, gap);
      if (pinned()) { box.append(svg, label(), playhead()); break; }
      svg.style.top = Numerals.topOf(n) * ratio + "px";
      stage.append(svg);
    }
    follow(); mark();
  }

  // While zooming: in pages what is drawn grows with the paper. In panorama the notes
  // have their own size, so those in sight are written again. Once the zoom settles,
  // everything is drawn again.
  function zoom() {
    if (!on() || !view) return;
    const grown = `scale(${Editor.paperWidth() / wide})`;
    stage.querySelectorAll(".swatch").forEach(e => e.style.transform = grown);
    if (!pinned()) {
      const ratio = stage.clientWidth / (document.querySelector("#paper svg").viewBox.baseVal.width || stage.clientWidth);
      stage.querySelectorAll(".staves").forEach((svg, n) => { svg.style.top = Numerals.topOf(n) * ratio + "px"; svg.style.transform = grown; });
      return;
    }
    const line = Editor.grownLines()[0], old = box.querySelector(".staves");
    if (!line || !old) return;
    const x = stage.getBoundingClientRect().left, near = 150, timeAt = (x, last) => (last ? line.line.findLast(p => p[1] <= x) : line.line.find(p => p[1] >= x) || [line.to])?.[0] ?? line.from;
    const a = timeAt(-near - x, true), b = timeAt(innerWidth + near - x, false), bar = view.measures.find(m => a < m.end); // whole bars, as accidentals last that long
    heads = [];
    old.replaceWith(write({ ...line, from: bar ? Math.max(line.from, bar.start) : line.from, to: b, cut: !!bar && bar.start > line.from }, sizeAt(scale) * GAP));
    follow(); mark();
  }
  function label() {
    const e = document.createElement("div");
    e.className = "label"; e.textContent = "Harmony";
    return e;
  }

  // Shows the moment being played. In pages the score's own playhead is near enough.
  let head = null;
  function play(x) { head = x; follow(); }
  function playhead() {
    const e = document.createElement("div");
    e.className = "playing";
    return e;
  }

  // One line of music.
  function write(line, g) {
    const r = reach(), treble = r.above * g, bass = treble + (4 + BETWEEN) * g, right = line.staff.right, left = line.staff.left;
    const svg = make("svg", { class: "staves", width: right + 12, height: (r.above + 8 + BETWEEN + r.below) * g, role: "group", "aria-label": "Harmony staves" });
    const yOf = (step, upper) => upper ? treble + (38 - step) * g / 2 : bass + (26 - step) * g / 2;
    const lines = make("g", { class: "lines" }, svg), rule = (x1, y1, x2, y2, w = 0.09) => make("path", { d: `M${x1} ${y1}L${x2} ${y2}`, "stroke-width": w * g }, lines);
    for (const top of [treble, bass]) for (let k = 0; k < 5; k++) rule(left, top + k * g, right, top + k * g);
    const bottom = bass + 4 * g, mid = (treble + bottom) / 2, b = left - 0.35 * g;
    for (const x of [left, ...line.staff.bars]) rule(x, treble, x, bottom);
    make("path", { class: "brace", d: `M${b} ${treble}C${b - 2.2 * g} ${treble + 3 * g} ${b + 0.6 * g} ${mid - 2.5 * g} ${b - 1.3 * g} ${mid}C${b + 0.6 * g} ${mid + 2.5 * g} ${b - 2.2 * g} ${bottom - 3 * g} ${b} ${bottom}C${b - 1.5 * g} ${bottom - 3 * g} ${b + 1.2 * g} ${mid + 2 * g} ${b - 1.3 * g} ${mid}C${b + 1.2 * g} ${mid - 2 * g} ${b - 1.5 * g} ${treble + 3 * g} ${b} ${treble}Z` }, svg);
    const put = (shape, x, y, parent = svg, size = g) => make("use", { href: "#shape-" + shape, transform: `translate(${x} ${y}) scale(${size})` }, parent);
    put("treble", left + 0.8 * g, treble + 2 * g); put("bass", left + 0.8 * g, bass + 2 * g);
    const order = view.key > 0 ? [38, 35, 39, 36, 33, 37, 34] : [34, 37, 33, 36, 32, 35, 31], sign = Math.sign(view.key);
    order.slice(0, Math.abs(view.key)).forEach((step, k) => { for (const up of [true, false]) put("sign" + sign, left + (4.9 + k * 1.05) * g, yOf(up ? step : step - 14, up)); });
    if (!reduced) return svg;

    // What goes where, by time: the chord, and after it what moves.
    const shown = el("dissonances").checked, own = new Map(), plain = d => ({ t: d.t, p: d.p, alter: d.alter, of: d.of });
    for (const d of reduced.dissonances) if (d.inside) { if (!own.has(d.t)) own.set(d.t, []); own.get(d.t).push(shown ? d : plain(d)); }
    const odd = shown ? reduced.dissonances : [], arrows = odd.length && el("resolutions").checked, every = el("everynote").checked;
    const known = new Map(reduced.rest.map(h => [h.t + "/" + h.p, h]));
    const inside = t => t >= line.from && t < line.to;
    function gather(from, to) {
      const spots = new Map(), spot = t => { if (!spots.has(t)) spots.set(t, { chord: [], moving: [], held: false }); return spots.get(t); };
      const inside = t => t >= from && t < to, has = (s, p) => [...s.chord, ...s.moving].some(h => h.p === p);
      for (const c of reduced.chords) if (c.to > from && c.from < to) {
        const pulling = own.get(c.from) || [], all = [...pulling, ...c.heads.filter(h => !pulling.some(d => d.p === h.p))];
        if (all.length) { const s = spot(Math.max(c.from, from)); s.chord.push(...all); s.held = c.from < from; }
      }
      for (const d of odd) if (!d.inside && inside(d.t)) spot(d.t).moving.push(d);
      for (const d of odd) for (const w of d.arrows) if (inside(w.t) && !has(spot(w.t), w.p)) spot(w.t).moving.push(known.get(w.t + "/" + w.p) || { t: w.t, p: w.p, alter: null, of: [] });
      if (every) for (const h of shown ? reduced.rest : [...reduced.rest, ...reduced.dissonances.map(plain)]) if (inside(h.t) && !has(spot(h.t), h.p)) spot(h.t).moving.push({ ...h, plain: true });
      return [...spots].sort((a, b) => a[0] - b[0]);
    }
    const spots = gather(line.from, line.to);

    // Accidentals follow the rules of the score. They depend on the bar before as well, which may be out of sight.
    const signs = new Map(), barAt = t => view.measures.findIndex(m => t < m.end), first = barAt(line.from);
    const note = (list, cut) => { for (const [t, s] of list) for (const h of [...(s.held && cut ? [] : s.chord), ...s.moving]) signs.set(h, { ...spell(h.p, h.alter), t, bar: barAt(t), voice: 0, upper: h.p >= MIDDLE }); };
    if (first > 0) note(gather(view.measures[first - 1].start, line.from), true);
    note(spots, line.cut); // a chord held from out of sight isn't written again there
    for (const upper of [true, false]) Score.setSigns([...signs.values()].filter(h => h.upper === upper), view.key);

    const marks = make("g", {}, svg), places = new Map(), under = make("g", { class: "arrows" }, svg); // the notes come over them
    for (const [t, s] of spots) {
      const x = Numerals.xOf(line, t);
      let edge = column(s.chord, x, "whole");
      // A dissonance on a chord's own beat stands right beside it.
      if (s.chord.length) edge = join(t, edge);
      column(s.moving, s.chord.length ? edge + 0.95 * g : x, "black", s.chord.length);
      if (!s.chord.length || s.moving.length) join(t, 0, s.moving);

      function column(list, x, shape, beside) {
        let edge = x;
        const placed = list.map(h => { const s = spell(h.p, h.alter), step = stepOf(s); return { h, s, step, upper: h.p >= MIDDLE, sign: signs.has(h) && signs.get(h).sign }; }).sort((a, b) => a.step - b.step || a.h.p - b.h.p);
        const wide = shapes.width[shape] * g, accidentals = [];
        for (const q of placed) {
          if (!q.sign) continue;
          q.col = 0; // accidentals too close to stand above each other go side by side
          while (accidentals.some(a => a.col === q.col && Math.abs(a.step - q.step) < 6)) q.col++;
          accidentals.push(q);
        }
        if (beside) x += Math.max(0, ...accidentals.map(q => q.col + 1)) * 1.15 * g;
        placed.forEach((q, k) => {
          const last = placed[k - 1], y = yOf(q.step, q.upper);
          q.over = !!last && last.upper === q.upper && q.step - last.step <= 1 && !last.over;
          const at = x + (q.over ? wide * 0.95 : 0), d = q.h;
          for (let l = q.upper ? 40 : 28; l <= q.step; l += 2) ledger(at, yOf(l, q.upper), wide);
          for (let l = q.upper ? 28 : 16; l >= q.step; l -= 2) ledger(at, yOf(l, q.upper), wide);
          const e = make("g", { class: "head" + (d.kind ? d.resolved ? " odd" : " odd open" : d.plain ? " plain" : "") }, svg);
          if (d.kind) make("ellipse", { class: d.resolved ? "odd" : "open", cx: at, cy: y, rx: wide / 2 + 0.42 * g, ry: 0.86 * g, "stroke-width": 0.17 * g, ...(d.resolved ? {} : { "stroke-dasharray": `${0.4 * g} ${0.27 * g}` }) }, marks);
          const note = put(shape, at, y, e), color = paint(d.of);
          if (color) note.setAttribute("fill", color);
          make("rect", { class: "touch", x: at - wide / 2 - 2, y: y - g / 2, width: wide + 4, height: g }, e);
          let start = at - wide / 2;
          if (q.sign) {
            const ax = x - wide / 2 - (0.25 + q.col * 1.15) * g;
            put("sign" + q.s.alter, ax, y, e);
            start = ax - shapes.width["sign" + q.s.alter] * g;
          }
          make("title", {}, e).textContent = nameOf(d.p, d.alter) + (d.kind ? ", " + KINDS[d.kind].toLowerCase() : "") + (d.of.length ? "\n" + players(d.of) : "");
          e.dataset.head = heads.length;
          heads.push({ h: d, e, keys: d.of.map(o => keyOf(o.track, o.raw)) });
          const ring = d.kind ? 0.42 * g : 0;
          places.set(t + "/" + d.p, { x: at, y, start: Math.min(start, at - wide / 2 - ring), end: at + wide / 2 + ring });
          edge = Math.max(edge, at + wide / 2 + ring);
        });
        return edge;
      }
    }
    // A bracket beside the two notes of a clash. Arrows start outside it.
    function join(t, edge, among) {
      if (!shown) return edge;
      for (const c of reduced.clashes) {
        const a = places.get(t + "/" + c.low), b = places.get(t + "/" + c.high);
        if (c.t !== t || !a || !b || a.joined || among && !among.some(h => h.p === c.low)) continue;
        const from = Math.max(edge, a.end, b.end) + 0.3 * g, x = from + 0.45 * g;
        make("path", { class: "clash", d: `M${from} ${b.y}H${x}V${a.y}H${from}`, "stroke-width": 0.19 * g }, svg);
        a.joined = b.joined = true; a.end = b.end = x + 0.25 * g; edge = x;
      }
      return edge;
    }
    function ledger(x, y, wide) { rule(x - wide / 2 - 0.35 * g, y, x + wide / 2 + 0.35 * g, y); }

    if (arrows) for (const d of odd) {
      const a = places.get(d.t + "/" + d.p);
      if (!a || !inside(d.t)) continue;
      for (const w of d.arrows) {
        const s = spell(w.p), to = inside(w.t) ? places.get(w.t + "/" + w.p) : { y: yOf(stepOf(s), w.p >= MIDDLE), start: right };
        if (to) arrow(under, a, to, g / GAP, d.p > w.p ? -1 : 1, w.other !== null);
      }
    }
    return svg;
  }

  // From just after one note to just before another, so that neither is covered.
  function arrow(parent, a, b, k, side, dashed) {
    const room = b.start - a.end, tight = room < 24 * k, x1 = a.end + (tight ? 0.8 : 1.5) * k, x2 = b.start - (tight ? 1.2 : 3) * k, w = x2 - x1;
    if (w < 2 * k) return;
    const y1 = a.y + (tight ? 0 : side * 1.5 * k), y2 = b.y, bow = tight ? 0 : side * Math.min(20 * k, 5 * k + w * 0.11);
    const c1 = tight ? [x1 + w * 0.3, y1 + (y2 - y1) * 0.3] : [x1 + w * 0.25, y1 + bow];
    const c2 = tight ? [x1 + w * 0.6, y1 + (y2 - y1) * 0.6] : [x2 - Math.max(7 * k, w * 0.28), y2 + bow * 0.9];
    const length = Math.hypot(x2 - c2[0], y2 - c2[1]) || 1, ux = (x2 - c2[0]) / length, uy = (y2 - c2[1]) / length;
    const tip = Math.min(w, (tight ? 5 : 6.5) * k), half = (tight ? 2.5 : 2.9) * k, bx = x2 - ux * tip, by = y2 - uy * tip;
    const d = `M${x1} ${y1}C${c1} ${c2} ${bx + ux * k} ${by + uy * k}`, g = make("g", dashed ? { class: "elsewhere" } : {}, parent);
    if (!tight) make("path", { class: "halo", d, "stroke-width": 4 * k }, g); // keeps it apart from the staff lines
    make("path", { class: "shaft", d, "stroke-width": 1.5 * k, ...(dashed ? { "stroke-dasharray": `${4 * k} ${3 * k}` } : {}) }, g);
    make("path", { class: "tip", d: `M${x2} ${y2}L${bx - uy * half} ${by + ux * half}L${bx + uy * half} ${by - ux * half}Z` }, g);
  }

  // Moves the pinned staves along with the paper.
  function follow() {
    const svg = box.firstChild;
    if (!svg) return;
    const x = stage.getBoundingClientRect().left;
    svg.style.transform = `translateX(${x}px)`;
    const tag = box.querySelector(".label"), gap = GAP * sizeAt(scale);
    tag.style.top = (reach().above + 4 + BETWEEN / 2) * gap + "px";
    tag.style.left = Math.max(8, x) + "px"; tag.style.fontSize = Math.max(9, Math.min(14, gap * 1.8)) + "px";
    const line = box.querySelector(".playing");
    line.hidden = head === null;
    if (head !== null) line.style.transform = `translateX(${x + head}px)`;
  }

  // ---- Selecting ----

  const keyOf = (track, n) => [track, n[0], n[1], n[2]].join();
  // Marks the notes that are selected in the score.
  function mark() {
    const chosen = new Set(Editor.selected().flatMap(p => p.sel.map(n => keyOf(p.track, n))));
    for (const { e, keys } of heads) e.classList.toggle("chosen", chosen.size > 0 && keys.some(k => chosen.has(k)));
    for (const e of el("names").children) { const color = view && colorOf(+e.dataset.track); e.style.borderLeft = color ? "5px solid " + color : ""; }
  }

  function press(event) {
    const e = event.target.closest && event.target.closest("[data-head]");
    event.stopPropagation(); // in pages they lie on the score, where a click would write a note
    if (!e) return;
    const { h } = heads[e.dataset.head];
    Editor.select(h.of);
    if (h.kind) open(h);
  }
  for (const where of [box, stage]) for (const type of ["mousedown", "click"])
    where.addEventListener(type, event => { if (event.target.closest && event.target.closest(".staves") && !event.button) type === "click" ? press(event) : event.stopPropagation(); }, true);

  const plural = list => list.length < 3 ? list.join(" and ") : list.slice(0, -1).join(", ") + " and " + list[list.length - 1];
  const players = of => plural([...new Set(of.map(o => trackName(o.track)))]);
  const swatch = i => { const e = document.createElement("span"); e.className = "chip"; e.style.background = colorOf(i) || "transparent"; return e; };
  // Says what a dissonance is and how it goes on.
  function open(h) {
    // Selecting may have drawn everything again.
    const place = heads.find(x => x.h.kind && x.h.t === h.t && x.h.p === h.p);
    if (!place) return;
    const add = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; e.textContent = text; card.append(e); };
    card.replaceChildren();
    add("h3", "", nameOf(h.p, h.alter) + " · " + players(h.of));
    card.firstChild.prepend(...[...new Map(h.of.map(o => [colors.get(o.track), swatch(o.track)])).values()]);
    const way = h.ways[0];
    add("p", h.resolved ? "odd" : "open", KINDS[h.kind] + (h.kind === "tritone" || h.kind === "augmented" ? " with " + nameOf(h.against) : "") + (h.resolved ? way.other !== null ? ", resolved by " + trackName(way.other) : "" : ", not resolved"));
    add("p", "", tell(h, way));
    card.showPopover();
    const r = place.e.getBoundingClientRect(), below = pinned() ? box.getBoundingClientRect().bottom + 6 : r.bottom + 14;
    card.style.left = Math.max(8, Math.min(r.left - 30, innerWidth - card.offsetWidth - 8)) + "px";
    card.style.top = Math.min(below, innerHeight - card.offsetHeight - 8) + "px";
  }
  const close = () => { if (card.matches(":popover-open")) card.hidePopover(); };

  // Why it counts as what it is, in words.
  function tell(h, w) {
    const near = (a, b) => Math.abs(a - b) <= 2, name = p => nameOf(p), against = Numerals.nameOf(h.chord), from = w.before, to = w.t !== null ? w.p : w.after;
    const start = h.kind === "tritone" || h.kind === "augmented" ? `Both are in ${against}.`
      : h.kind === "seventh" || h.kind === "ninth" ? (against ? `Part of ${against}, and pulls down by a step.` : "") + (h.against !== undefined ? ` A tritone from ${name(h.against)}.` : "")
      : against ? `Against ${against}.` : "No chord is clear here, and this clashes with another note.";
    const came = from === null ? "" : from === h.p ? "Kept from before" : `Reached by ${near(from, h.p) ? "step" : "leap"} from ${name(from)}`;
    const went = w.t !== null ? w.p === h.p ? "the harmony changes and takes it in" : w.other !== null ? `${trackName(w.other)} goes on to ${name(w.p)}` : `goes by step to ${name(w.p)}`
      : to === null ? "then the line stops" : to === h.p ? "then is repeated" : `then ${near(to, h.p) ? "moves" : "leaps"} ${to < h.p ? "down" : "up"} to ${name(to)}`;
    const whole = came ? came + ", " + (w.t !== null ? "then " + went : went) : went;
    return [start, whole[0].toUpperCase() + whole.slice(1) + "."].filter(Boolean).join(" ");
  }

  // Which tracks the staves combine.
  list.addEventListener("beforetoggle", e => {
    if (e.newState !== "open") return;
    list.replaceChildren(...(meta ? meta.tracks : []).map((t, i) => {
      const label = document.createElement("label"), tick = document.createElement("input");
      tick.type = "checkbox"; tick.checked = !Settings.apart(i) && Harmony.pitched(t); tick.disabled = !Harmony.pitched(t);
      tick.onchange = () => { Settings.setApart(i, !tick.checked); render(); label.querySelector(".chip").replaceWith(swatch(i)); };
      label.append(tick, swatch(i), trackName(i) + (tick.disabled ? " (no pitch)" : ""));
      return label;
    }));
    const r = el("choosetracks").getBoundingClientRect();
    list.style.left = Math.max(8, Math.min(r.left, innerWidth - 240)) + "px"; list.style.top = r.bottom + 6 + "px";
  });

  document.addEventListener("selection", mark);
  return { on, draw, zoom, units, fit, resize, follow, play, close, get reduced() { return reduced; }, get heads() { return heads; } };
})();
