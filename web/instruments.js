// The Instruments window: adds tracks to the project and removes them. Each change
// is made at once and is one step to undo, notes and all.
//
// A host may not let Ravel choose which instrument a track plays. A new track gets
// the sound of one that is already there for the same instrument, if that has one; for
// others the user chooses it in the host, and the window says so and leads there.
const Instruments = (() => {
  const FAMILIES = {
    Strings: ["Violin", "Viola", "Cello", "Double Bass"],
    Woodwinds: ["Piccolo", "Flute", "Oboe", "Clarinet", "Bassoon"],
    Brass: ["Horn", "Trumpet", "Trombone", "Tuba"],
    Saxophones: ["Alto Saxophone", "Tenor Saxophone"]
  };
  const ALSO = { "french horn": "horn", "contrabass": "double bass", "string bass": "double bass", "violoncello": "cello", "alto sax": "alto saxophone", "tenor sax": "tenor saxophone" };
  const SOUND = '<svg class="i" viewBox="0 0 20 20" role="img" aria-label="Copies the sound of yours"><path class="f" d="M3 8v4h3l4 3.500v-11L6 8z"/><path d="M13 7.500a3.500 3.500 0 010 5M15.300 5a7 7 0 010 10"/></svg>';
  const box = document.getElementById("instruments");
  let working = false, steps = 0, mute = [], said = "", problem = false, added = null;

  const make = (tag, text = "", look = "") => Object.assign(document.createElement(tag), { textContent: text, className: look });
  const kind = name => { const what = Score.instrument(name); return ALSO[what] || what; };
  const nameOf = i => meta.tracks[i].name || "Track " + (i + 1);
  const mates = name => kind(name) ? order().filter(i => kind(meta.tracks[i].name) === kind(name)) : [];

  // Tracks to take the sound from, best first. Those whose sound the user has yet to choose have none to give.
  const silentTrack = i => mute.includes(meta.tracks[i].name);
  const sources = name => mates(name).sort((a, b) => silentTrack(a) - silentTrack(b));

  const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

  // What to call one more of an instrument. The first is just "Violin"; with a second they
  // are "Violin I" and "Violin II". Names that the user numbered otherwise stay, and the
  // new one follows them, with the lowest number that is free.
  function nextName(name) {
    const same = mates(name).map(i => ({ i, name: meta.tracks[i].name.trim(), ...Score.parseName(meta.tracks[i].name) }));
    if (!same.length) return { name };
    const base = same[0].base, plain = same.filter(t => !t.part);
    if (same.length === 1 && plain.length && same[0].name === base)
      return { name: base + " II", rename: { i: same[0].i, was: meta.tracks[same[0].i].name, to: base + " I" } };
    const used = new Set(same.filter(t => t.part).map(t => t.part));
    const free = () => { let n = 1; while (used.has(n)) n++; used.add(n); return n; };
    plain.forEach(free); // they count, though their names don't say so
    const n = free(), figures = same.some(t => t.part && !t.roman && /\D\d/.test(t.name)); // not "1st Violin"
    return { name: base + " " + (!figures && ROMAN[n] || n) };
  }

  async function run(work, done) {
    if (working) return;
    working = true; draw();
    const wrong = await work();
    working = false;
    problem = !!wrong; said = wrong || done();
    draw();
  }

  // Adds one more of an instrument, or a track by the name given if that says which one it is.
  // Resolves to what it did, or { problem }.
  async function create(wanted) {
    const like = sources(wanted)[0] ?? null, quiet = like === null || silentTrack(like);
    const typed = Score.parseName(wanted), { name, rename } = typed.part || typed.voice ? { name: wanted } : nextName(wanted);
    const from = like === null ? "" : rename && rename.i === like ? rename.to : nameOf(like);
    const wrong = await Editor.addTrack(name, like, rename);
    if (!wrong && quiet) mute.push(name);
    return { problem: wrong, name, rename, quiet, from };
  }

  function add(wanted) {
    let made;
    return run(async () => { made = await create(wanted); return made.problem; }, () => {
      const { name, rename, quiet, from } = made;
      steps++; added = name;
      return `Added ${name}` + (rename ? `, and ${rename.was} is now ${rename.to}.` : ".") + (quiet ? "" : ` ${name} has the sound of ${from}, or none if ${from} has none.`);
    });
  }

  // Undoing can change a name back, too.
  const renamed = ({ was, to }) => { mute = mute.map(name => name === was ? to : name); };

  function remove(i) {
    const name = nameOf(i), count = tracks[i].length;
    return run(() => Editor.removeTrack(i), () => {
      steps++; added = null;
      return `Removed ${name}` + (count ? ` and its ${count} ${count === 1 ? "note" : "notes"}.` : ".");
    });
  }

  function back() {
    const count = meta.tracks.length; // hosts add tracks at the end, so that is where one comes back
    return run(() => Editor.undo(), () => {
      steps--; added = meta.tracks.length > count ? meta.tracks[meta.tracks.length - 1].name : null;
      return added ? `${added} is back.` : "Undone.";
    });
  }

  const silentOnes = () => [...new Set(mute)].filter(name => meta.tracks.some(t => t.name === name));
  const listed = names => new Intl.ListFormat("en").format(names);

  // Opens the track there too, so that its instrument can be chosen right away.
  async function leave(name) {
    const i = meta.tracks.findLastIndex(t => t.name === name);
    mute = mute.filter(m => m !== name); // the host doesn't say whether the user chooses one
    if (added !== name) added = null;
    box.close();
    await Transport.edit([{ k: "open", i, name }]);
    Transport.ask("show");
  }

  const button = (text, look, run, off = false) => Object.assign(make("button", text, look), { type: "button", disabled: off || working, onclick: run });

  function draw() {
    if (!box.open) return;
    const scrolled = [...box.querySelectorAll("section")].map(s => s.scrollTop), typed = box.querySelector("input")?.value || "";
    const title = make("h2", "Instruments"), panes = make("div", "", "panes"), left = make("section"), right = make("section");
    title.id = "instrumentstitle";

    left.append(make("h3", "Add"));
    for (const family in FAMILIES) {
      const row = make("div", "", "choices");
      for (const name of FAMILIES[family]) {
        const b = button("+ " + name, "", () => add(name)), ready = sources(name).filter(i => !silentTrack(i));
        b.setAttribute("aria-label", "Add " + name);
        if (ready.length) b.insertAdjacentHTML("beforeend", SOUND);
        b.title = ready.length ? "Copies the sound of " + nameOf(ready[0]) : "You choose its sound in Instrument X afterwards";
        row.append(b);
      }
      left.append(make("h4", family), row);
    }
    const form = make("form"), other = make("input");
    Object.assign(other, { placeholder: "Name", value: typed, maxLength: 60 }); other.setAttribute("aria-label", "Name of another instrument");
    form.append(other, Object.assign(button("Add", "outlined"), { type: "submit" }));
    form.onsubmit = e => { e.preventDefault(); const name = other.value.trim(); if (name && !working) { other.value = ""; add(name); } };
    const hint = make("p", "", "hint");
    hint.innerHTML = SOUND;
    hint.append(" copies the sound of the one you have, if you chose one. The others are silent until you choose their sound in Instrument X.");
    left.append(make("h4", "Another instrument"), form, hint);

    const list = make("ul"), all = order();
    for (const i of all) {
      const row = make("li"), notes = tracks[i], name = nameOf(i);
      const b = button("Remove", "", () => remove(i), !notes || all.length < 2);
      b.setAttribute("aria-label", "Remove " + name);
      b.title = all.length < 2 ? "Add another instrument before you remove this one" : notes ? "" : "Still loading";
      if (added === meta.tracks[i].name) row.className = "new";
      row.append(Object.assign(make("b", name), { title: name }), ...(mute.includes(name) ? [button("Choose sound…", "sound", () => leave(name))] : []), make("span", !notes ? "Loading…" : notes.length ? notes.length + (notes.length === 1 ? " note" : " notes") : "No notes"), b);
      list.append(row);
    }
    right.append(make("h3", "In this score"), list);
    panes.append(left, right);

    const foot = make("footer"), silent = silentOnes();
    const ask = silent.length ? ` ${listed(silent)} ${silent.length > 1 ? "have" : "has"} no sound until you click Choose sound.` : "";
    const status = make("p", working ? "Working…" : said + (problem ? "" : ask), problem && !working ? "problem" : "");
    status.setAttribute("role", "status");
    foot.append(status, button("Undo", "outlined", back, !steps));
    foot.append(Object.assign(button("Done", "main", () => box.close()), { disabled: false }));
    box.replaceChildren(title, panes, foot);
    [left, right].forEach((s, k) => s.scrollTop = scrolled[k] || 0);
    const fresh = list.querySelector(".new");
    if (fresh && !working) fresh.scrollIntoView({ block: "nearest" });
    if (!working) foot.lastChild.focus({ preventScroll: true });
  }

  // Why tracks can't be changed now, or "". "level" is what the host must be able to do, as in meta.arrange.
  const missing = level => Sketch.on ? "An idea has one part. Go back to the score to change its instruments." : !Editor.attached() ? "A pasted score is view-only, so its instruments can't be changed."
    : !meta || connection === "closed" || connection === "opening" ? "Open a project in Instrument X first."
    : Editor.outdated() || !(meta.arrange >= level) ? Editor.RESCAN
    : Editor.blocked() ? "Editing is switched off. Tick “Allow editing from page” in the Ravel panel in Instrument X." : "";

  function open() {
    if (box.open) return;
    Editor.message("");
    const why = missing(2);
    if (why) return Editor.message(why);
    steps = 0; said = ""; problem = false; added = null;
    box.showModal();
    draw();
  }

  // Keeps up with what changes in the host. The project may even be another one.
  function update(another) {
    if (another) { steps = 0; mute = []; said = ""; added = null; }
    if (!working && !box.contains(document.activeElement?.closest("input"))) draw();
  }

  // Ready to write for the instrument that was added last.
  box.addEventListener("close", () => {
    const at = added === null || !meta ? -1 : meta.tracks.findLastIndex(t => t.name === added);
    if (at >= 0) Editor.goTo(at);
    const silent = meta ? silentOnes() : [];
    if (silent.length) Editor.message(`${listed(silent)} ${silent.length > 1 ? "have" : "has"} no sound yet. Choose the instrument in Instrument X, or open Instruments and click Choose sound.`);
  });

  return { open, update, renamed, create, missing, leave, silent: () => meta ? silentOnes() : [], get working() { return working; } };
})();
