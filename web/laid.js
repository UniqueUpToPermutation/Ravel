// Ideas that lie over the score, from a bar on. They are drawn by abcjs on staves of their own at the top, so that
// their notes stand over the beats of the score, but they are no track: the host doesn't know them. Which ones, and
// where, is in the piece's settings, by id alone: { id, at: tick, shift: semitones, speed, part: [bar, count] }. "part" says which
// bars of the idea are shown, as it may last for minutes; without it, all are. Only in panorama.
const Laid = (() => {
  const el = id => document.getElementById(id), stage = el("stage"), strip = el("laid"), pop = el("laidmenu");
  const make = (tag, cls, ...inside) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...inside); if (tag === "button") e.type = "button"; return e; };
  const button = (text, cls, run) => { const b = make("button", cls, text); b.onclick = () => run(b); return b; };
  let chosen = null, placing = null, drag = null;

  // Those that can be shown, as some may have been deleted, or made on another computer.
  // "idea" is only the part that is shown, with its notes from tick 0 and "start" as where it begins in the whole idea.
  const list = () => !meta ? [] : Settings.ideas().map(x => ({ ...x, idea: partOf(Ideas.get(x.id), x.part) })).filter(x => x.idea && !x.idea.free).map(x => ({ ...x, to: x.at + Math.round(x.idea.length / x.speed) })).sort((a, b) => a.at - b.at);
  const picked = () => list().find(x => x.id === chosen);
  const BEGIN = 16; // bars that are shown of a long idea until the user chooses others
  const cut = new Map();
  const measuresOf = idea => Score.buildMeasures(idea.meters, idea.length - 1);
  function partOf(whole, part) {
    if (!whole) return null;
    let c = cut.get(whole.id);
    if (!c || c.notes !== whole.notes || c.part !== String(part)) {
      const ms = measuresOf(whole), a = part ? Math.max(0, Math.min(ms.length - 1, part[0])) : 0, b = part ? Math.min(ms.length, a + Math.max(1, part[1])) : ms.length, from = ms[a].start, to = ms[b - 1].end;
      c = { notes: whole.notes, part: String(part), bars: [a, b, ms.length], start: from, length: to - from, meters: [[0, ms[a].num, ms[a].den]],
        shown: b - a === ms.length ? whole.notes : whole.notes.filter(n => n[0] < to && n[1] > from).map(n => [Math.max(0, n[0] - from), Math.min(n[1], to) - from, ...n.slice(2)]) };
      cut.set(whole.id, c);
    }
    return { ...whole, whole, notes: c.shown, start: c.start, length: c.length, bars: c.bars, meters: c.meters, directions: whole.directions.filter(d => d.from < c.start + c.length && d.to > c.start) };
  }
  // As it lies over the score, or as it would.
  const asLaid = id => { const x = list().find(x => x.id === id), idea = Ideas.get(id); return x ? x.idea : idea && partOf(idea, beginning(idea)); };
  const beginning = idea => measuresOf(idea).length > BEGIN ? [0, BEGIN] : undefined;
  const showing = () => !!(view && view.over);
  const barOf = (t, ms = view ? view.measures : Score.buildMeasures(meta.meters, t + 1)) => Math.max(0, ms.findIndex(m => t < m.end));

  // An idea's notes where they lie over the score. A spelling only holds in the key it was made for.
  const notesOf = x => x.idea.notes.map(n => [x.at + Math.round(n[0] / x.speed), x.at + Math.max(Math.round(n[0] / x.speed) + 1, Math.round(n[1] / x.speed)), Math.max(0, Math.min(127, n[2] + x.shift)),
    "", n[4], -1, n[6], n[7], x.shift ? null : n[8], null]);

  // For Score.toABC: all of them on one pair of staves, as they never overlap.
  function part() {
    const all = list().map(x => ({ notes: notesOf(x), from: x.idea.notes, staves: Score.splitStaves("", x.idea.notes) }));
    if (!all.length) return null;
    const notes = all.flatMap(x => x.notes).sort((a, b) => a[0] - b[0] || a[2] - b[2]), clefs = new Set(all.flatMap(x => x.staves.map(s => s.clef)));
    if (clefs.size === 1) return { name: "", idea: true, clef: [...clefs][0], notes };
    // In another key, each hand keeps its notes.
    const low = new Set(all.flatMap(x => { const own = new Set(x.staves.filter(s => s.clef === "bass").flatMap(s => s.notes)); return x.notes.filter((_, k) => own.has(x.from[k])); }));
    return { name: "", idea: true, notes, low };
  }
  const key = () => JSON.stringify(list().map(x => [x.id, x.at, x.to, x.part]));

  // ---- The staves, in the finished drawing ----

  // Leaves only the bars where an idea lies, and a clef before each.
  function dress() {
    if (!showing()) return;
    const svg = el("paper").querySelector("svg"), NS = "http://www.w3.org/2000/svg", lines = view.over.lines;
    const all = [...svg.querySelectorAll(".abcjs-staff")].map(e => ({ e, b: e.getBBox() })).filter(s => s.b.width).sort((a, b) => a.b.y - b.b.y);
    const over = all.slice(0, view.over.staves), first = all[view.over.staves], low = over[over.length - 1].b, unit = low.height / 4, bottom = low.y + low.height;
    const own = s => [...Array(lines).keys()].flatMap(k => [...svg.querySelectorAll(s + ".abcjs-v" + k)]);
    const bars = [...new Set(own(".abcjs-bar").map(e => { const b = e.getBBox(); return Math.round(b.x + b.width / 2); }))].sort((a, b) => a - b).filter((x, i, l) => !i || x - l[i - 1] > 4);
    const heads = own(".abcjs-staff-extra").map(e => ({ e, b: e.getBBox() })), headed = heads.filter(h => h.b.x < bars[0]);
    const signs = headed.filter(h => !h.e.matches(".abcjs-time-signature")), start = Math.min(...signs.map(h => h.b.x)) - unit, wide = Math.max(...signs.map(h => h.b.x + h.b.width)) + unit - start;
    const spans = [], last = barOf(0);
    for (const x of list()) {
      const a = barOf(x.at), b = barOf(x.to - 1), left = a > last ? bars[a - 1] : start, right = bars[b] ?? low.x + low.width, before = spans[spans.length - 1];
      if (before && left - before.right < 2) { before.right = right; before.b = b; } else spans.push({ a, b, left, right, lead: a > last });
    }
    const inside = b => spans.some(s => b.x + b.width / 2 > s.left - 1 && b.x + b.width / 2 < s.right + 1);
    for (const kind of [".abcjs-note", ".abcjs-slur", ".abcjs-beam-elem", ".abcjs-dynamics"]) for (const e of own(kind)) e.classList.add("idea");
    for (const e of own(".abcjs-rest")) if (inside(e.getBBox())) e.classList.add("idea"); else e.remove();
    for (const e of own(".abcjs-bar")) if (!inside(e.getBBox())) e.remove();
    for (const h of heads) if (inside(h.b)) h.e.classList.add("idea"); else h.e.style.visibility = "hidden"; // still measured
    // What joins the staves at the left, and barlines that run down, begin at the score's first staff.
    for (const e of svg.querySelectorAll("path")) {
      if (e.closest(".abcjs-staff, .abcjs-note, .abcjs-staff-extra, .abcjs-slur, .abcjs-beam-elem, defs")) continue;
      const b = e.getBBox();
      if (b.width > unit * 2 || b.height < unit * 3 || first && b.y > first.b.y - unit) continue;
      if (b.y + b.height <= bottom + unit * 0.5) { if (!inside(b) || b.x < over[0].b.x + unit) e.remove(); continue; }
      if (first) clip(e, "below", [[b.x - 9, first.b.y - 0.5, b.width + 18, b.height + 99]]);
    }
    for (const s of spans) if (s.lead) {
      const room = s.left - wide;
      for (const h of signs) {
        const copy = h.e.cloneNode(true); copy.removeAttribute("class"); copy.style.visibility = ""; copy.setAttribute("transform", `translate(${room - start} 0)`);
        copy.classList.add("idea"); svg.append(copy);
      }
      s.left = room;
    }
    for (const s of over) clip(s.e, "lines", spans.map(p => [p.left, 0, p.right - p.left, bottom + 99]));
    function clip(e, name, boxes) {
      const id = "idea-" + name + svg.querySelectorAll("clipPath").length, c = document.createElementNS(NS, "clipPath");
      c.id = id;
      for (const [x, y, w, h] of boxes) { const r = document.createElementNS(NS, "rect"); for (const [k, v] of [["x", x], ["y", y], ["width", w], ["height", h]]) r.setAttribute(k, v); c.append(r); }
      svg.append(c); e.setAttribute("clip-path", `url(#${id})`);
    }
    // Where the lanes lie, as the drawing counts, for draw().
    const ink = own(".abcjs-note").concat(own(".abcjs-dynamics")).map(e => e.getBBox()).concat(over.map(s => s.b));
    frame = { top: Math.min(...ink.map(b => b.y)) - unit, bottom: Math.max(...ink.map(b => b.y + b.height)) + unit, bars, start, tempo: svg.querySelector(".abcjs-tempo")?.getBBox() };
  }
  let frame = null;

  // ---- Lanes and name tags, over the drawing ----

  function draw() {
    const box = el("lanes"), svg = el("paper").querySelector("svg");
    box.replaceChildren(); stage.style.marginTop = "";
    if (chosen && !picked()) chosen = null;
    showStrip();
    if (!showing() || !svg || !frame) return;
    const k = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
    let room = 0;
    for (const x of list()) {
      const a = barOf(x.at), b = barOf(x.to - 1), left = (a ? frame.bars[a - 1] : frame.start) * k, right = frame.bars[b] * k;
      const lane = make("div", "lane" + (x.id === chosen ? " chosen" : "")), tag = button(x.idea.name, "tag", () => choose(x.id));
      Object.assign(lane.style, { left: left + "px", top: frame.top * k + "px", width: right - left + "px", height: (frame.bottom - frame.top) * k + "px" });
      tag.title = "Drag it to another bar"; tag.style.maxWidth = Math.max(60, right - left) + "px";
      lane.append(tag);
      // Over the lane, from below: the tempo, the directions, each over its bars, and the name.
      let high = !a && frame.tempo ? Math.max(3, (frame.top - frame.tempo.y) * k + 3) : 3;
      const taken = [];
      for (const d of x.idea.directions) {
        const [c, e] = barsIn(x, d), from = (c > a ? frame.bars[c - 1] * k : left) - left, to = frame.bars[e] * k - left;
        let row = 0;
        while (taken.some(t => t.row === row && from < t.to - 1 && to > t.from + 1)) row++;
        taken.push({ row, from, to });
        const chip = button(d.text, "direction", () => { choose(x.id); open(chip, directMenu, d); });
        chip.title = d.text; Object.assign(chip.style, { left: from + "px", width: to - from - 3 + "px", bottom: `calc(100% + ${high + row * 28}px)` });
        lane.append(chip);
      }
      high += taken.length ? (Math.max(...taken.map(t => t.row)) + 1) * 28 : 0;
      tag.style.bottom = `calc(100% + ${high}px)`; room = Math.max(room, high + 24 - frame.top * k);
      lane.dataset.id = x.id; box.append(lane);
    }
    stage.style.marginTop = Math.max(0, room - 8) + "px"; // the paper has a margin of its own
  }

  // The bars of the score, from 0, where a direction lies.
  const barsIn = (x, d) => [barOf(x.at + Math.round(Math.max(0, d.from - x.idea.start) / x.speed)), barOf(Math.min(x.to, x.at + Math.round((d.to - x.idea.start) / x.speed)) - 1)];

  function choose(id) {
    if (chosen !== id) pop.matches(":popover-open") && pop.hidePopover();
    chosen = id; draw();
  }

  // ---- Putting one there ----

  // Asks for the bar. From the board, or after choosing one in the list.
  function place(id) {
    const idea = Ideas.get(id);
    if (!idea) return;
    if (idea.free) { Ideas.open(true, id); return Editor.message(NOBEATS); }
    if (!meta) return Editor.message("Open a project in Instrument X first. Then choose Lay over score again.");
    if (!Editor.attached()) return Editor.message("Ravel shows a pasted score, and ideas can’t lie over that.");
    if (!el("panorama").checked) el("panorama").click();
    if (!view) return lay(id, 0); // no bars to choose from yet
    chosen = null; draw();
    placing = id; document.body.classList.add("placing");
    el("where").replaceChildren(make("span", "", "Click the bar where ", make("b", "", idea.name), " should begin"), button("Cancel", "outlined", cancel));
    el("where").hidden = false;
  }
  function cancel() { placing = null; document.body.classList.remove("placing"); el("where").hidden = true; aim(null); }

  // The semitones, the short way, that take an idea from its key signature to the one around a moment.
  function fitting(idea, at) {
    const there = Numerals.keyAt(at) ?? (view ? view.key : el("key").value !== "auto" ? +el("key").value : idea.key);
    const up = ((there - idea.key) * 7 % 12 + 12) % 12;
    return up > 6 ? up - 12 : up;
  }

  const clashing = (id, at, to) => list().find(x => x.id !== id && at < x.to && to > x.at);
  const NOBEATS = "Open this idea and choose Find the beats first, so that Ravel knows its bars. Then you can lay it over your score.";
  function lay(id, at) {
    if (Ideas.get(id).free) return place(id);
    const idea = asLaid(id), before = list().find(x => x.id === id), other = clashing(id, at, at + idea.length / (before ? before.speed : 1));
    cancel();
    if (other) return Editor.message(`“${other.idea.name}” already lies there. Take it off first, or choose another bar.`);
    change(id, { at, shift: fitting(idea, at), ...(before ? { speed: before.speed } : { speed: 1, part: beginning(idea.whole) }) });
    chosen = id; draw();
    const lane = el("lanes").querySelector(".lane.chosen");
    if (lane) { const r = lane.getBoundingClientRect(); if (r.left < 30 || r.right > desk.clientWidth) scrollDesk(r.left - desk.clientWidth * 0.2, 0); if (r.top < desk.getBoundingClientRect().top + 30) desk.scrollTop = around.y; }
  }
  function change(id, what) {
    const all = Settings.ideas(), old = all.find(x => x.id === id);
    Settings.changeIdeas(old ? all.map(x => x === old ? { ...x, ...what } : x) : [...all, { id, at: 0, shift: 0, speed: 1, ...what }]);
    render();
    const x = list().find(x => x.id === id);
    if (x && (!old || old.at !== x.at)) Ideas.note(id, barOf(x.at) + 1);
  }
  // The same without the pointer, for Claude. "what" may have at, shift, speed and part, and the rest stays as it is,
  // or is as for a new one. Resolves to what went wrong, or "".
  function arrange(id, what) {
    const whole = Ideas.get(id), now = list().find(x => x.id === id);
    const to = { at: now ? now.at : 0, speed: now ? now.speed : 1, part: now ? now.part : beginning(whole), ...what }, idea = partOf(whole, to.part);
    if (to.shift === undefined) to.shift = now && to.at === now.at ? now.shift : fitting(idea, to.at);
    const other = clashing(id, to.at, to.at + Math.round(idea.length / to.speed));
    if (other) return `“${other.idea.name}” already lies there, and ideas can't overlap.`;
    cancel(); change(id, to); draw();
    return "";
  }
  // Puts all of them back as they were.
  function restore(all) {
    const ids = new Set([...Settings.ideas(), ...all].map(x => x.id)), before = new Map(Settings.ideas().map(x => [x.id, x.at]));
    chosen = null; Settings.changeIdeas(all); render(); draw();
    for (const id of ids) { const x = all.find(x => x.id === id); if (!x || before.get(id) !== x.at) Ideas.note(id, x ? barOf(x.at) + 1 : null); }
  }

  function takeOff(x) {
    const was = Settings.ideas().find(o => o.id === x.id);
    Sound.stop(); chosen = null;
    Settings.changeIdeas(Settings.ideas().filter(o => o.id !== x.id)); render(); draw();
    Ideas.note(x.id, null);
    Ideas.say(`Took “${x.idea.name}” off the score. It is still on the board.`, "Undo", () => { if (!clashing(x.id, was.at, x.to)) change(x.id, was); choose(x.id); });
  }

  // Shows which bars an idea would cover, at the pointer.
  function aim(e, id = placing) {
    el("aim").hidden = true;
    const bar = e && Editor.measureAt(e.clientX, e.clientY), idea = bar && asLaid(id);
    if (!idea) return null;
    const x = list().find(x => x.id === id), lines = Editor.lines()[0], end = bar.start + idea.length / (x ? x.speed : 1) - 1;
    const a = view.measures.indexOf(bar), b = Math.min(view.measures.length - 1, end >= view.measures[view.measures.length - 1].end ? Infinity : barOf(end)), s = lines.staff;
    const left = a ? s.bars[a - 1] : s.left, right = s.bars[b] ?? s.right, all = Editor._layout().map(e => e.staff);
    Object.assign(el("aim").style, { left: left + "px", width: right - left + "px", top: Math.min(...all.map(s => s.top)) - 22 + "px", height: Math.max(...all.map(s => s.bottom)) - Math.min(...all.map(s => s.top)) + 44 + "px" });
    el("aim").hidden = false;
    return bar;
  }

  addEventListener("mousemove", e => {
    if (placing) return aim(e);
    if (!drag) return;
    if (!(e.buttons & 1)) { drag = null; return aim(null); }
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
    drag.moved = true; drag.bar = aim(e, drag.id);
  });
  // While placing, a click on the score is only that.
  for (const type of ["mousedown", "mouseup", "click"]) el("desk").addEventListener(type, e => {
    if (!placing || e.button) return;
    e.stopPropagation(); e.preventDefault();
    if (type !== "click") return;
    const bar = aim(e);
    if (bar) lay(placing, bar.start);
  }, true);
  for (const type of ["mousedown", "click"]) el("lanes").addEventListener(type, e => {
    if (e.button) return;
    e.stopPropagation();
    const id = e.target.closest(".lane").dataset.id;
    if (type === "mousedown") drag = { id, x: e.clientX, y: e.clientY, moved: false }; else if (!e.target.closest(".tag")) choose(id);
  });
  addEventListener("mouseup", e => {
    if (!drag || e.button) return;
    const was = drag; drag = null; aim(null);
    const x = list().find(x => x.id === was.id);
    if (was.moved && was.bar && x && was.bar.start !== x.at) lay(was.id, was.bar.start);
  });
  addEventListener("mousedown", e => { if (chosen && !e.button && el("desk").contains(e.target) && !el("lanes").contains(e.target)) choose(null); }, true);
  addEventListener("keydown", e => {
    if (Ideas.shown || document.querySelector("dialog[open]") || e.target.matches("input, select, textarea")) return;
    const x = picked();
    if (e.key === "Escape" && (placing || x)) { if (placing) cancel(); else if (pop.matches(":popover-open")) pop.hidePopover(); else choose(null); }
    else if (/^(Delete|Backspace)$/.test(e.key) && x && !e.metaKey) takeOff(x);
    else return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);

  // ---- The strip for the chosen one ----

  const keyName = k => k ? `${Math.abs(k)}${k > 0 ? "♯" : "♭"}` : "no sharps or flats";
  const moved = s => s ? `moved ${s > 0 ? "up" : "down"} ${Math.abs(s) === 12 ? "an octave" : Math.abs(s) + " semitone" + (Math.abs(s) > 1 ? "s" : "")}` : "as you made it";
  const PACE = { 0.5: "half as fast", 1: "", 2: "twice as fast" };
  let telling = "";
  function showStrip() {
    const x = showing() && picked();
    strip.hidden = !x; stage.classList.toggle("laidon", !!x);
    if (!x) { telling = ""; if (pop.matches(":popover-open")) pop.hidePopover(); return; }
    const now = JSON.stringify([x.id, x.at, x.shift, x.speed, x.part, x.idea.name]);
    if (now === telling) return;
    telling = now;
    const bar = barOf(x.at), m = view.measures[bar], own = x.idea.meters[0], other = own[1] * m.den !== m.num * own[2] ? `its ${own[1]}/${own[2]} runs on over ${m.num}/${m.den}` : "";
    const [a, b, all] = x.idea.bars, some = b - a < all ? `${b - a === 1 ? "bar " + b : `bars ${a + 1}–${b}`} of ${all}` : "";
    strip.replaceChildren(make("span", "what", make("b", "", x.idea.name), ` from bar ${bar + 1}`, make("span", "soft", " · " + [some, moved(x.shift), PACE[x.speed], other].filter(Boolean).join(" · "))),
      button("Hear it", "outlined", b => Ideas.hearing(b, done => Sound.play(notesOf(x).map(n => [n[0] - x.at, n[1] - x.at, ...n.slice(2)]), meta.bpm, done))),
      ...(all > 1 ? [button("Bars", "outlined", b => open(b, partMenu))] : []), button("Key and speed", "outlined", b => open(b, fitMenu)), button("Copy to instrument…", "outlined", b => open(b, copyMenu)), button("Directions for Claude", "main", b => open(b, directMenu, null)), button("✕", "off", () => takeOff(x)));
    strip.lastChild.title = "Take it off the score"; strip.lastChild.setAttribute("aria-label", "Take it off the score");
  }

  // A small window over the strip, or anywhere else.
  function open(from, fill, ...more) {
    const by = fill.name + JSON.stringify(more);
    if (pop.matches(":popover-open")) { pop.hidePopover(); if (pop.dataset.by === by) return; }
    pop.dataset.by = by; anchor = from;
    fill(...more); pop.showPopover(); settle();
    const words = pop.querySelector("textarea");
    if (words) words.focus({ preventScroll: true });
  }
  let anchor = null;
  function settle() {
    if (anchor.isConnected === false) anchor = strip; // drawn again since
    const r = anchor.getBoundingClientRect(), up = r.top > innerHeight / 2;
    pop.style.left = Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, r.left + r.width / 2 - pop.offsetWidth / 2)) + "px";
    pop.style.top = Math.max(8, up ? r.top - pop.offsetHeight - 12 : Math.min(innerHeight - pop.offsetHeight - 8, r.bottom + 8)) + "px";
  }
  addEventListener("mousedown", e => { if (pop.matches(":popover-open") && !pop.contains(e.target) && !strip.contains(e.target)) pop.hidePopover(); }, true);

  // Which bars of the idea are shown.
  function partMenu() {
    const x = picked(), [a, b, all] = x.idea.bars, n = b - a, field = (v, label) => Object.assign(make("input"), { type: "number", min: 1, max: all, value: v, ariaLabel: label });
    const from = field(a + 1, "First bar"), to = field(b, "Last bar"), ms = measuresOf(x.idea.whole);
    for (const e of [from, to]) e.onkeydown = k => { k.stopPropagation(); if (k.key === "Escape") pop.hidePopover(); else if (k.key === "Enter") e.blur(); };
    const set = (a, b) => {
      a = Math.max(0, Math.min(all - 1, a || 0)); b = Math.max(a + 1, Math.min(all, b || 0));
      const other = clashing(x.id, x.at, x.at + (ms[b - 1].end - ms[a].start) / x.speed);
      if (other) { Editor.message(`There is no room for that before “${other.idea.name}”.`); return partMenu(); }
      change(x.id, { part: b - a < all ? [a, b - a] : undefined }); draw(); partMenu(); settle();
    };
    from.onchange = () => set(from.value - 1, Math.max(from.value, from.value - 1 + n)); to.onchange = () => set(a, +to.value);
    const back = button("← Earlier", "outlined", () => set(Math.max(0, a - n), Math.max(0, a - n) + n)), on = button("Later →", "outlined", () => set(Math.min(a + n, all - n), Math.min(a + n, all - n) + n));
    back.disabled = !a; on.disabled = b === all;
    pop.replaceChildren(make("h3", "", `Which of its ${all} bars`), make("div", "row", make("span", "soft", "Bars"), from, make("span", "soft", "to"), to), make("div", "row", back, on),
      ...(n < all ? [make("p", "soft", "The whole idea stays on the board.")] : []));
  }

  function fitMenu() {
    const x = picked(), fit = fitting(x.idea, x.at), m = view.measures[barOf(x.at)], beat = 3840 / m.den;
    const set = what => {
      const to = { ...x, ...what }, other = clashing(x.id, to.at, to.at + x.idea.length / to.speed);
      if (other) return Editor.message(`There is no room for that before “${other.idea.name}”.`);
      change(x.id, what); draw(); fitMenu();
    };
    const option = (name, hint, on, run) => { const b = make("button", "option", name, make("span", "soft", hint)); b.onclick = run; b.setAttribute("aria-pressed", on); return b; };
    const step = (name, by, label) => { const b = button(name, "outlined", () => set({ shift: x.shift + by })); b.disabled = Math.abs(x.shift + by) > 24; b.setAttribute("aria-label", label); b.title = label; return b; };
    const choice = (name, options, value, run) => { const s = make("select"); for (const [v, t] of options) s.add(new Option(t, v)); s.value = value; s.onchange = () => run(+s.value); return make("label", "", name, s); };
    pop.replaceChildren(make("h3", "", "Key"), option("In the score’s key", keyName(x.idea.key + 0) === keyName(view.key) ? "the same as yours" : moved(fit), x.shift === fit, () => set({ shift: fit })),
      ...(fit ? [option("As you made it", keyName(x.idea.key), !x.shift, () => set({ shift: 0 }))] : []),
      make("div", "row", step("− Octave", -12, "An octave lower"), step("−", -1, "A semitone lower"), step("+", 1, "A semitone higher"), step("+ Octave", 12, "An octave higher")),
      make("h3", "", "Time"), choice("Speed", [[0.5, "Half as fast"], [1, "As you made it"], [2, "Twice as fast"]], x.speed, speed => set({ speed })),
      choice("Begins on beat", Array.from({ length: m.num }, (_, k) => [k, k + 1]), Math.round((x.at - m.start) / beat), k => set({ at: m.start + k * beat })));
  }

  // ---- Writing it into a track ----

  let voice = "all";
  // The highest or lowest note at each moment, each until the next.
  function line(notes, which) {
    if (which === "all") return notes;
    const at = new Map();
    for (const n of notes) { const o = at.get(n[0]); if (!o || (which === "top" ? n[2] > o[2] : n[2] < o[2])) at.set(n[0], n); }
    // A chord note under one that is still held isn't part of the line.
    const all = [...at.values()].filter(n => !notes.some(o => o[0] < n[0] && o[1] > n[0] && (which === "top" ? o[2] > n[2] : o[2] < n[2])));
    return all.map((n, k) => all[k + 1] ? [n[0], Math.min(n[1], all[k + 1][0]), ...n.slice(2)] : n);
  }
  const written = (x, which) => line(notesOf(x), which).map(n => [n[0], n[1], n[2], "", n[4].filter(a => a === "slur" || a === "staccato" || a === "accent" || a === "tenuto"), -1, n[6], null, n[8], null]);
  function copyMenu() {
    const x = picked(), ticks = make("div", "choices"), rows = make("div", "rows");
    for (const [v, name] of [["all", "All notes"], ["top", "Top line"], ["low", "Bottom line"]]) { const b = button(name, "outlined", () => { voice = v; copyMenu(); }); b.setAttribute("aria-pressed", voice === v); ticks.append(b); }
    for (const i of order().filter(i => tracks[i])) {
      const there = tracks[i].filter(n => n[0] >= x.at && n[0] < x.to).length, b = make("button", "option", meta.tracks[i].name || "Track " + (i + 1), make("span", "soft", there ? `replaces ${there} note${there > 1 ? "s" : ""}` : "empty there"));
      b.onclick = async () => {
        pop.hidePopover(); Editor.message("");
        const problem = await Editor.put(i, x.at, x.to, written(x, voice));
        if (problem) return Editor.message(problem);
        Ideas.say(`Copied to ${meta.tracks[i].name || "track " + (i + 1)}.`, "Undo", () => Editor.undo());
      };
      rows.append(b);
    }
    pop.replaceChildren(make("h3", "", "Copy to an instrument"), ticks, rows);
  }

  // ---- Directions for Claude ----

  const inIdea = (x, t) => x.idea.start + Math.max(0, Math.min(x.idea.length, Math.round((t - x.at) * x.speed)));
  // All of an idea's directions, when these are the ones for the bars that are shown.
  const merged = (x, list) => list.concat(x.idea.whole.directions.filter(d => !x.idea.directions.includes(d))).sort((p, q) => p.from - q.from || q.to - p.to);
  const direct = (id, all) => { const saved = Ideas.direct(id, all); draw(); return saved; };
  const directionsOf = (x, list) => merged(x, list.map(d => ({ ...d, from: inIdea(x, d.from), to: inIdea(x, d.to) })));

  // Claude reads them with the idea (read_idea in claude.js). "was" is the one to change, or null for a new one.
  function directMenu(was) {
    const x = picked(), all = x.idea.directions, a = barOf(x.at), b = barOf(x.to - 1), { bars } = Editor.selection();
    const near = !was && bars && bars.from <= b && bars.to >= a ? [Math.max(a, bars.from), Math.min(b, bars.to)] : was ? barsIn(x, was) : [a, b];
    const rows = make("div", "rows"), words = make("textarea"), from = make("select"), to = make("select"), add = button(was ? "Save" : "Add", "outlined", () => put());
    for (const d of all) {
      const [c, e] = barsIn(x, d), b = make("button", "option", make("b", "", d.text), make("span", "soft", c === e ? `bar ${c + 1}` : `bars ${c + 1}–${e + 1}`));
      b.setAttribute("aria-pressed", d === was); b.onclick = () => directMenu(d === was ? null : d);
      rows.append(make("div", "pair", b, Object.assign(button("✕", "off", () => set(all.filter(o => o !== d))), { title: "Remove this direction", ariaLabel: "Remove this direction" })));
    }
    for (let k = a; k <= b; k++) { from.add(new Option(k + 1, k)); to.add(new Option(k + 1, k)); }
    from.value = near[0]; to.value = near[1]; from.ariaLabel = "First bar"; to.ariaLabel = "Last bar";
    from.onchange = () => { if (+to.value < +from.value) to.value = from.value; }; to.onchange = () => { if (+to.value < +from.value) from.value = to.value; };
    words.placeholder = all.length ? "Another direction" : "Strings alone, very soft"; words.value = was ? was.text : ""; words.maxLength = 500; words.ariaLabel = "Direction";
    words.onkeydown = e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); put(); } else if (e.key === "Escape") { e.preventDefault(); pop.hidePopover(); } };
    const set = list => { direct(x.id, merged(x, list)); directMenu(null); };
    const put = () => {
      const text = words.value.trim().replace(/\s+/g, " ");
      if (!text) return words.focus();
      const ms = view.measures, at = t => inIdea(x, t);
      // One that runs on past the bars that are shown still does.
      const d = { from: was && +from.value === near[0] ? was.from : at(ms[+from.value].start), to: was && +to.value === near[1] ? was.to : at(ms[+to.value].end), text };
      set(was ? all.map(o => o === was ? d : o) : [...all, d]);
    };
    const go = button("Orchestrate…", "main", () => { if (words.value.trim()) put(); const now = picked(); pop.hidePopover(); choose(null); orchestrate(now); });
    pop.replaceChildren(make("h3", "", "Directions for Claude"), ...(all.length ? [rows] : []), words, make("div", "row", make("span", "soft", "Bars"), from, make("span", "soft", "to"), to, add),
      make("p", "soft", "Claude writes for the instruments in your score. You can then play, keep or undo it."), go);
    if (pop.matches(":popover-open")) { settle(); words.focus({ preventScroll: true }); }
  }
  // Fills in the request; the user sends it.
  function orchestrate(x) {
    const a = barOf(x.at) + 1, b = barOf(x.to - 1) + 1, where = a === b ? `bar ${a}` : `bars ${a} to ${b}`;
    Chat.about(x.idea.name, `the idea “${x.idea.name}” that lies over ${where}`, `Orchestrate it for the instruments of the score${x.idea.directions.length ? ", following my directions" : ""}. Read it with read_idea first.`);
  }

  // ---- Choosing an idea ----

  // From the ribbon, or from the menu of a bar, where it will begin.
  async function pick(from, bar = null) {
    if (Sketch.on) return Editor.message("An idea can only lie over a score. Choose Lay over score to put this one there.");
    if (!Ideas.loaded) await Ideas.load();
    if (!Ideas.all().length) return Editor.message("You have no ideas yet. Select some bars and choose Keep as idea first.");
    open(from, pickMenu, bar);
  }
  function pickMenu(bar) {
    const rows = make("div", "rows");
    for (const idea of [...Ideas.all()].sort((a, b) => a.made < b.made ? 1 : -1)) {
      const b = make("button", "option", make("b", "", idea.name), Ideas.about(idea).querySelector("svg"));
      b.onclick = () => { pop.hidePopover(); if (bar && el("panorama").checked) lay(idea.id, bar.start); else place(idea.id); };
      rows.append(b);
    }
    pop.replaceChildren(make("h3", "", bar ? "Lay an idea from bar " + (view.measures.indexOf(bar) + 1) : "Lay an idea over the score"), rows);
  }

  // Something about the ideas changed: a name, or one is gone.
  document.addEventListener("ideas", () => { telling = ""; if (meta && Settings.ideas().length) render(); });
  return { arrange, restore, written, direct, directionsOf, part, key, dress, draw, place, lay, choose: () => pick(el("b-lay")), pick, cancel, list, notesOf, barsIn, get chosen() { return chosen; } };
})();
