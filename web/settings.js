// What a piece remembers: its key, rhythm and what is shown, and each track's clefs.
// The format is our own and the same for every host. The script inside the host
// keeps it wherever that host can; here it arrives with "meta" and leaves as a
// "settings" edit. Only settings belong in it, never notes.
//
//   piece  { v: 1, id, key: sharps or -flats, shortest: 8 | 16 | 32, triplets, combine, show: { dynamics, lyrics, harmony, staves, dissonances, resolutions, everyNote },
//            readings: [{ from, to, ... }] the chords and keys the user chose; see harmony.js,
//            ideas: [{ id, at, shift: semitones, speed: 1 | 2 | 0.5 }] the ideas that lie over the score, by id alone; see laid.js }
//   track  { id, staves: ["treble"] or ["treble", "bass"], apart: true if it is left out of the harmony staves }
//
// A missing field means "decide for me". Fields this version doesn't know are kept.
// Ids are made when something is first saved, so looking at a score never changes it.
const Settings = (() => {
  const VERSION = 1, CLEFS = ["treble", "bass", "alto", "tenor"], STAVES = { grand: ["treble", "bass"] };
  const shown = name => ({ usual: true, get: d => d.show && d.show[name], put: (d, v) => d.show = { ...d.show, [name]: v } });
  // By the id of the control that shows each one.
  const PIECE = {
    key: { usual: "auto", get: d => Number.isInteger(d.key) && Math.abs(d.key) <= 7 ? String(d.key) : undefined,
      put: (d, v) => { if (v === "auto") delete d.key; else d.key = +v; } },
    grid: { usual: "240", get: d => ({ 8: "480", 16: "240", 32: "120" })[d.shortest], put: (d, v) => d.shortest = 3840 / v },
    triplets: { usual: true, get: d => d.triplets, put: (d, v) => d.triplets = v },
    dynamics: shown("dynamics"),
    combine: { usual: true, get: d => d.combine, put: (d, v) => d.combine = v },
    lyrics: { ...shown("lyrics"), usual: false },
    harmonybar: { ...shown("harmony"), usual: false },
    staveson: { ...shown("staves"), usual: false },
    dissonances: shown("dissonances"),
    resolutions: shown("resolutions"),
    everynote: { ...shown("everyNote"), usual: false }
  };

  let host = null;                                  // the last "meta"
  let mine = { piece: {}, clefs: {}, apart: {}, ids: {} };     // changes the host hasn't confirmed
  let waiting = false;                              // some couldn't be sent yet

  const newer = () => !!(host && host.settings && host.settings.v > VERSION);
  const piece = () => !newer() && host && host.settings || {};
  const track = i => !newer() && host && host.tracks[i] && host.tracks[i].settings || {};
  const saved = id => {
    const { get, usual } = PIECE[id], value = get(piece());
    return typeof value === typeof usual ? value : usual;
  };
  const savedClef = i => {
    const s = track(i).staves;
    if (!Array.isArray(s)) return "auto";
    if (s.join() === STAVES.grand.join()) return "grand";
    return s.length === 1 && CLEFS.includes(s[0]) ? s[0] : "auto";
  };
  const value = id => id in mine.piece ? mine.piece[id] : saved(id);
  const clef = i => mine.clefs[i] || savedClef(i);

  // Whether a track is left out of the harmony staves.
  const savedApart = i => track(i).apart === true, apart = i => i in mine.apart ? mine.apart[i] : savedApart(i);

  // The clef of a staff that these tracks share.
  const clefOf = list => list.map(clef).find(c => c !== "auto") || "auto";

  // Chords and keys the user chose. Anything that isn't one is left out.
  const time = r => r && Number.isFinite(r.from) && Number.isFinite(r.to) && r.from < r.to, pitch = p => Number.isInteger(p) && p >= 0 && p < 12;
  const savedReadings = () => (Array.isArray(piece().readings) ? piece().readings : []).filter(r => time(r)
    && (r.none === true || pitch(r.tonic) && Object.hasOwn(Harmony.MODES, r.mode) || pitch(r.root) && Object.hasOwn(Harmony.QUALITIES, r.quality)));
  const readings = () => mine.readings || savedReadings();
  function changeReadings(list) {
    if (!host) return;
    mine.readings = list;
    save();
  }

  // Which ideas lie over the score, and where.
  const savedIdeas = () => (Array.isArray(piece().ideas) ? piece().ideas : []).filter(x => x && typeof x.id === "string" && Number.isInteger(x.at) && x.at >= 0)
    .map(x => ({ ...x, shift: Number.isInteger(x.shift) && Math.abs(x.shift) <= 24 ? x.shift : 0, speed: [0.5, 1, 2].includes(x.speed) ? x.speed : 1 }));
  const ideas = () => mine.ideas || savedIdeas();
  function changeIdeas(list) {
    if (!host) return;
    mine.ideas = list;
    save();
  }

  const field = id => typeof PIECE[id].usual === "boolean" ? "checked" : "value";
  // Makes the controls say what is in force.
  function show() {
    for (const id in PIECE) {
      const e = document.getElementById(id), v = value(id);
      if (e[field(id)] !== v) e[field(id)] = v;
    }
    const e = document.getElementById("clef"), on = Editor.chosen(), clefs = new Set(on.map(clef));
    e.value = clefs.size === 1 ? [...clefs][0] : on.length ? "" : "auto";
    e.title = on.length && host ? "For " + on.map(i => host.tracks[i].name || "Track " + (i + 1)).join(", ") : "Click a bar to choose whose clef to change";
  }

  // The host may keep fields in another order.
  const sorted = list => JSON.stringify(list.map(r => Object.entries(r).sort()));

  // Another piece takes the place of this one. Takes and returns what is remembered about a piece.
  function exchange(next) {
    const was = { host, mine, waiting };
    ({ host, mine = { piece: {}, clefs: {}, apart: {}, ids: {} }, waiting = false } = next);
    show();
    return was;
  }

  function receive(meta) {
    const before = host ? host.tracks.map((t, i) => clef(i)) : [], names = m => m.tracks.map(t => t.name).join("\n");
    if (host && host.file !== meta.file) { mine = { piece: {}, clefs: {}, apart: {}, ids: {} }; waiting = false; }
    else if (host && names(host) !== names(meta)) { mine.clefs = {}; mine.apart = {}; mine.ids = {}; }
    host = meta;
    for (const id in mine.piece) if (mine.piece[id] === saved(id)) delete mine.piece[id];
    for (const i in mine.clefs) if (mine.clefs[i] === savedClef(i)) delete mine.clefs[i];
    for (const i in mine.apart) if (mine.apart[i] === savedApart(i)) delete mine.apart[i];
    if (mine.readings && sorted(mine.readings) === sorted(savedReadings())) delete mine.readings;
    if (mine.ideas && sorted(mine.ideas) === sorted(savedIdeas())) delete mine.ideas;
    const changed = meta.tracks.map((t, i) => i).filter(i => before[i] !== undefined && before[i] !== clef(i));
    if (changed.length) Editor.reclef(changed);
    show();
  }

  function change(id, v) {
    if (!host || value(id) === v) return show();
    mine.piece[id] = v;
    show(); save();
  }

  function changeClef(tracks, v) {
    if (!host) return show();
    for (const i of tracks) mine.clefs[i] = v;
    Editor.reclef(tracks);
    show(); save();
  }

  function setApart(i, v) {
    mine.apart[i] = v;
    save();
  }

  const makeId = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join("");
  // An id made for a save stays the same until the host confirms it.
  const idFor = (where, old) => old || (mine.ids[where] = mine.ids[where] || makeId());

  function save() {
    const why = host.storage === false ? "Instrument X can't keep this setting, so it lasts until you close the window."
      : newer() ? "This project's settings were saved by a newer Ravel, so this change lasts until you close the window. Update Ravel to keep it."
      : Editor.blocked() ? "This change lasts until you close the window. To keep it in the project, tick “Allow editing from page” in the Ravel panel in Instrument X." : "";
    waiting = !!why;
    if (!Editor.attached()) return;
    if (why) return Editor.message(why);
    const doc = { ...piece(), v: VERSION, id: idFor("piece", piece().id) };
    for (const id in mine.piece) PIECE[id].put(doc, mine.piece[id]);
    if (mine.readings) { if (mine.readings.length) doc.readings = mine.readings; else delete doc.readings; }
    if (mine.ideas) { if (mine.ideas.length) doc.ideas = mine.ideas; else delete doc.ideas; }
    const seen = new Set(), tracks = [];
    host.tracks.forEach((t, i) => {
      // Duplicating a track copies its id with it, so the copy gets a new one.
      const old = track(i), id = idFor(i, seen.has(old.id) ? null : old.id);
      seen.add(id);
      if (id === old.id && !(i in mine.clefs) && !(i in mine.apart)) return;
      const settings = { ...old, id };
      if (mine.clefs[i] === "auto") delete settings.staves;
      else if (mine.clefs[i]) settings.staves = STAVES[mine.clefs[i]] || [mine.clefs[i]];
      if (i in mine.apart) { if (mine.apart[i]) settings.apart = true; else delete settings.apart; }
      tracks.push({ i, was: old.id || null, settings });
    });
    Editor.save([{ k: "settings", was: piece().id || null, piece: doc, tracks }]);
  }

  // Editing was allowed after all.
  function retry() { if (waiting && host && !Editor.blocked()) save(); }

  return { receive, exchange, show, change, changeClef, clef, clefOf, apart, setApart, readings, changeReadings, ideas, changeIdeas, retry, piece: Object.keys(PIECE), field };
})();
