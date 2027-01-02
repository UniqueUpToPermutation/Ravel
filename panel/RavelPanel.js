// Ravel side panel: streams the open project's notes to the
// Ravel app, which shows them as notation.
// Untick "Allow editing from page" to make it read-only and leave the clipboard
// alone. Each
// batch of edits is one undo step in Instrument X.
var SCRIPT_TITLE = "Ravel";

function getClientInfo() {
  return {
    "name": SCRIPT_TITLE,
    "category": "Utilities",
    "author": "Local",
    "versionNumber": 9,
    "minEditorVersion": 65537,
    "type": "SidePanelSection"
  };
}

var TICKS = 960; // ticks per quarter note sent to the page
var IDLE_MS = 150;

var liveValue = SV.create("WidgetValue");
var copyValue = SV.create("WidgetValue");
var resendValue = SV.create("WidgetValue");
var editValue = SV.create("WidgetValue");
var statusValue = SV.create("WidgetValue");
liveValue.setValue(true);
editValue.setValue(true);
statusValue.setValue("Starting...");
statusValue.setEnabled(false);

var sent = {};       // last message sent, by key
var nextTrack = 0;
var lastStatus = "";

var allowEditing = true;
editValue.setValueChangeCallback(function(value) {
  allowEditing = !(value === false || value === 0 || value === "0" || value === "false");
});

// Tells the page whether edits can get through, whenever that changes.
function reportLink(clipboard) {
  sendIfChanged("link", { "t": "link", "allow": allowEditing, "clipboard": clipboard });
}

function setStatus(text) {
  if(text !== lastStatus) {
    lastStatus = text;
    statusValue.setValue(text);
  }
}

function toBlicks(ticks) {
  return ticks * (SV.QUARTER / TICKS);
}

// Ravel's names for articulations, which are the same for every host, and
// what Instrument X calls them. Any others pass through under their own name.
var ARTICULATIONS = {
  "staccato": "Staccato", "tenuto": "Tenuto", "accent": "Accent", "slur": "Slur",
  "trill": "Trill", "trill-major": "Trill Major", "trill-minor": "Trill Minor",
  "tremolo": "Tremolo", "portamento": "Portamento", "harmonic": "Harmonics",
  "breath": "Breath", "scoop": "Scoop", "doit": "Doit", "fall": "Fall",
  "stopped": "Stopped", "open": "Open", "pizzicato": "Pizz.", "arco": "Arco",
  "col-legno": "C. Legno", "sul-ponticello": "Bridge", "sul-tasto": "Fingerb.",
  "ordinario": "Center", "con-sordino": "Con Sordino", "senza-sordino": "Senza Sordino",
  "cup-mute": "Cup", "stem-mute": "Stem", "straight-mute": "Straight"
};
var NEUTRAL = {};
for(var neutralName in ARTICULATIONS) NEUTRAL[ARTICULATIONS[neutralName]] = neutralName;

function translate(list, table) {
  var names = [];
  for(var i = 0; i < list.length; i ++) {
    var name = String(list[i]);
    names.push(table.hasOwnProperty(name) ? table[name] : name);
  }
  return names;
}

// The articulation functions exist in Instrument X but are not in the public docs.
function readArticulations(note) {
  if(typeof note.getArticulations != "function") return [];
  return translate(note.getArticulations() || [], NEUTRAL);
}

// Each note may have a dynamic from 0 to 1, or none.
function readDynamic(note) {
  if(typeof note.getDynamic != "function") return null;
  var value = note.getDynamic();
  return typeof value == "number" && isFinite(value) ? Math.round(value * 1000) / 1000 : null;
}

// Loudness changes inside a note are kept in the group's loudness lane (in dB).
// A note's shape is its loudness at the start, middle and end, or null if flat.
var EDGE = SV.QUARTER / 64;

function loudnessLane(group) {
  return group.getParameter("loudness");
}

function readShape(lane, note) {
  var on = note.getOnset(), end = note.getEnd();
  var shape = [lane.get(on), lane.get((on + end) / 2), lane.get(end - EDGE)];
  for(var i = 0; i < 3; i ++) shape[i] = Math.round(shape[i] * 10) / 10;
  var spread = Math.max.apply(null, shape) - Math.min.apply(null, shape);
  return spread < 0.5 ? null : shape;
}

// Writes the shape over the note only, pinning the loudness on either side.
function writeShape(group, on, end, shape) {
  var lane = loudnessLane(group);
  var before = lane.get(on - EDGE), after = lane.get(end);
  lane.remove(on - EDGE, end - EDGE / 2);
  lane.add(on - EDGE, before);
  lane.add(end, after);
  if(!shape) return;
  lane.add(on, shape[0]);
  lane.add((on + end) / 2, shape[1]);
  lane.add(end - EDGE, shape[2]);
}

// Instrument X's own values for pp, p, ... as {name: value}, or null if unreadable.
function readLevels() {
  try {
    var list = SV.dynamicLevels;
    if(typeof list == "function") list = list.call(SV);
    var levels = {}, found = 0;
    for(var key in list) {
      var item = list[key];
      var name = item && typeof item == "object" ? item.name || item.displayName || item[0] : key;
      var value = item && typeof item == "object" ? (item.value !== undefined ? item.value : item[1]) : item;
      if(/^(p{1,3}|mp|mf|f{1,3})$/.test(name) && typeof value == "number") {
        levels[name] = value;
        found ++;
      }
    }
    return found > 2 ? levels : null;
  } catch(e) {
    return null;
  }
}

function toTicks(blicks) {
  return Math.round(blicks / SV.QUARTER * TICKS);
}

// Framed, ASCII-only, one message per line.
function frame(msg) {
  var json = JSON.stringify(msg).replace(/[\u007f-\uffff]/g, function(c) {
    return "\\u" + ("0000" + c.charCodeAt(0).toString(16)).slice(-4);
  });
  return "@@IXS" + json + "IXS@@\n";
}

function sendIfChanged(key, msg) {
  var text = frame(msg);
  if(sent[key] === text) return;
  sent[key] = text;
  SV.print(text);
}

// How a note was spelled on the page (-1 flat, 0 natural, 1 sharp), kept with the
// note in the project so that G sharp doesn't turn into A flat.
// The "sheetMusic" in these names is from before the app was called Ravel. It must
// stay, or projects would lose what was saved in them.
function readSpelling(note) {
  if(typeof note.getScriptData != "function") return null;
  var value = note.getScriptData("sheetMusicSpelling");
  return typeof value == "number" ? value : null;
}

function writeSpelling(note, value) {
  if(typeof note.setScriptData != "function") return;
  if(typeof value == "number") note.setScriptData("sheetMusicSpelling", value);
  else if(readSpelling(note) !== null) note.removeScriptData("sheetMusicSpelling");
}

// The voice of its track a note was written in, from 1 to 4; null lets the page decide.
function readVoice(note) {
  if(typeof note.getScriptData != "function") return null;
  var value = note.getScriptData("sheetMusicVoice");
  return value >= 1 && value <= 4 ? value : null;
}

function writeVoice(note, value) {
  if(typeof note.setScriptData != "function") return;
  if(value >= 1 && value <= 4) note.setScriptData("sheetMusicVoice", value);
  else if(readVoice(note) !== null) note.removeScriptData("sheetMusicVoice");
}

// The settings of the piece are kept on the project, and those of a track on the
// track, so they follow it when it is moved or copied. web/settings.js has the format.
var SETTINGS = "sheetMusicSettings";

function readSettings(owner) {
  try {
    var value = JSON.parse(owner.getScriptData(SETTINGS));
    return value && typeof value == "object" ? value : null;
  } catch(e) {
    return null; // none yet
  }
}

function checkSettings(owner, was, next) {
  var now = owner && readSettings(owner), id = now && now.id || null;
  if(!owner || id !== was && id !== next.id)
    throw new Error("the project changed in the meantime, so try again");
}

function writeSettings(op) {
  var project = SV.getProject(), i;
  checkSettings(project, op.was, op.piece);
  for(i = 0; i < op.tracks.length; i ++)
    checkSettings(project.getTrack(op.tracks[i].i), op.tracks[i].was, op.tracks[i].settings);
  project.setScriptData(SETTINGS, JSON.stringify(op.piece));
  for(i = 0; i < op.tracks.length; i ++)
    project.getTrack(op.tracks[i].i).setScriptData(SETTINGS, JSON.stringify(op.tracks[i].settings));
}

function readSupported() {
  try {
    var names = translate(SV.getMainEditor().getSupportedArticulations(), NEUTRAL);
    return names.length ? names : null;
  } catch(e) {
    return null;
  }
}

function readMeta() {
  var project = SV.getProject();
  var axis = project.getTimeAxis();
  var tracks = [];
  for(var i = 0; i < project.getNumTracks(); i ++) {
    var track = project.getTrack(i);
    tracks.push({ "name": track.getName(), "order": track.getDisplayOrder(),
      "settings": readSettings(track) });
  }
  var marks = axis.getAllMeasureMarks();
  var meters = [];
  for(var j = 0; j < marks.length; j ++)
    meters.push([marks[j].position, marks[j].numerator, marks[j].denominator]);
  var current = null;
  try { current = SV.getMainEditor().getCurrentTrack(); } catch(e) { } // it may just have been removed
  return {
    "t": "meta",
    "protocol": 2, // 2: our own articulation names, and settings
    "storage": typeof project.setScriptData == "function",
    "explore": true,
    "seek": true,
    "arrange": typeof project.addTrack == "function" && typeof project.removeTrack == "function" ? 3 : 0, // 2: can rename in the same step, 3: also by itself
    "settings": readSettings(project),
    "file": String(project.getFileName() || "").split(/[\/\\]/).pop(),
    "tracks": tracks,
    "meters": meters,
    "bpm": axis.getTempoMarkAt(0).bpm,
    "levels": readLevels(),
    "supported": readSupported(),
    "current": current ? current.getIndexInParent() : 0
  };
}

function readTrack(index) {
  var track = SV.getProject().getTrack(index);
  var notes = [];
  for(var g = 0; g < track.getNumGroups(); g ++) {
    var ref = track.getGroupReference(g);
    if(ref.isInstrumental()) continue; // audio, not notes
    var group = ref.getTarget();
    var offset = ref.getTimeOffset();
    var shift = ref.getPitchOffset();
    var lane = null;
    try {
      lane = loudnessLane(group);
      if(!lane.getAllPoints().length) lane = null;
    } catch(e) {
      lane = null; // this version has no loudness lane
    }
    var trimmed = !ref.isMain();
    var from = trimmed ? ref.getOnset() : 0;
    var to = trimmed ? ref.getEnd() : 0;
    for(var i = 0; i < group.getNumNotes(); i ++) {
      var note = group.getNote(i);
      var on = note.getOnset() + offset;
      if(trimmed && (on < from || on >= to)) continue;
      notes.push([toTicks(on), toTicks(note.getEnd() + offset),
        Math.round(note.getPitch() + shift), note.getLyrics() || "",
        readArticulations(note), g, readDynamic(note),
        lane ? readShape(lane, note) : null, readSpelling(note), readVoice(note)]);
    }
  }
  return { "t": "track", "i": index, "notes": notes };
}

function sendPosition() {
  var playback = SV.getPlayback();
  var playing = playback.getStatus() != "stopped";
  var axis = SV.getProject().getTimeAxis();
  var at = axis.getBlickFromSeconds(playback.getPlayhead());
  sendIfChanged("pos", { "t": "pos", "m": axis.getMeasureAt(at), "at": toTicks(at),
    "bpm": axis.getTempoMarkAt(at).bpm, "playing": playing });
  return playing;
}

// Each tick reads at most one track, and then rests in proportion to how long
// that took, so large projects don't make the editor sluggish.
function tick() {
  var delay = IDLE_MS;
  try {
    if(liveValue.getValue()) {
      var playing = sendPosition();
      if(!playing) {
        var start = Date.now();
        var meta = readMeta();
        sendIfChanged("meta", meta);
        var count = meta.tracks.length;
        if(count > 0) {
          if(nextTrack >= count) nextTrack = 0;
          // Alternate the open track with the others so edits show quickly.
          sendIfChanged("track" + meta.current, readTrack(meta.current));
          if(nextTrack != meta.current)
            sendIfChanged("track" + nextTrack, readTrack(nextTrack));
          nextTrack ++;
        }
        delay = Math.max(IDLE_MS, (Date.now() - start) * 10);
      }
      setStatus("Live");
    } else {
      setStatus("Paused");
    }
  } catch(e) {
    setStatus("Error: " + e);
    delay = 2000;
  }
  SV.setTimeout(delay, tick);
}

// ---- Editing ----

var EDIT = /^@@IXE([\s\S]*)IXE@@$/;
var lastEdit = "";
var deleted = {};      // clones of removed notes, so undo restores every detail
var deletedCount = 0;

function noteKey(n) {
  return n[0] + "|" + n[1] + "|" + n[2];
}

function findNote(track, n) {
  for(var g = 0; g < track.getNumGroups(); g ++) {
    var ref = track.getGroupReference(g);
    if(ref.isInstrumental()) continue;
    var group = ref.getTarget();
    var offset = ref.getTimeOffset();
    for(var i = 0; i < group.getNumNotes(); i ++) {
      var note = group.getNote(i), on = note.getOnset() + offset;
      // Splitting or trimming a group leaves hidden notes outside its range.
      if(!ref.isMain() && (on < ref.getOnset() || on >= ref.getEnd())) continue;
      if(toTicks(note.getOnset() + offset) == n[0] &&
         toTicks(note.getEnd() + offset) == n[1] &&
         Math.round(note.getPitch() + ref.getPitchOffset()) == n[2])
        return { "ref": ref, "group": group, "note": note, "index": i };
    }
  }
  throw new Error("that note is no longer there");
}

function hasNoteAt(group, onset) {
  for(var i = 0; i < group.getNumNotes(); i ++)
    if(group.getNote(i).getOnset() == onset) return true;
  return false;
}

function setArticulations(note, names) {
  if(typeof note.setArticulations != "function")
    throw new Error("this version can't set articulations");
  note.setArticulations(translate(names, ARTICULATIONS));
}

// Finds the group to hold a note at the given time, lengthening the nearest
// one if the time is outside every group. Notes can't go in the main group.
function groupFor(track, on, off) {
  var before = null, after = null;
  for(var g = 0; g < track.getNumGroups(); g ++) {
    var ref = track.getGroupReference(g);
    if(ref.isMain() || ref.isInstrumental()) continue;
    if(ref.getOnset() <= on && on < ref.getEnd()) return ref;
    if(ref.getEnd() <= on && (!before || ref.getEnd() > before.getEnd())) before = ref;
    if(ref.getOnset() > on && (!after || ref.getOnset() < after.getOnset())) after = ref;
  }
  var bar = SV.QUARTER * 4;
  var end = Math.ceil(off / bar) * bar;
  if(after) end = Math.min(end, after.getOnset());
  if(before) {
    before.setTimeRange(before.getOnset(), end - before.getOnset());
    return before;
  }
  var start = Math.floor(on / bar) * bar;
  if(after) {
    after.setTimeRange(start, after.getEnd() - start);
    return after;
  }
  var group = SV.create("NoteGroup");
  SV.getProject().addNoteGroup(group);
  var created = SV.create("NoteGroupReference");
  created.setTarget(group);
  created.setTimeOffset(start);
  track.addGroupReference(created);
  created.setTimeRange(start, Math.max(end - start, bar * 4));
  return created;
}

// ---- Adding and removing tracks ----

// Scripts can't choose the instrument a track plays. A copy of a track keeps it, so
// "like" names a track to copy without its notes. Otherwise the user has to choose it.
var removed = {}; // copies of removed tracks by key, so undo restores every detail

function sameTrack(index, name, notes) {
  var track = SV.getProject().getTrack(index);
  if(!track || track.getName() != name || (notes !== undefined && readTrack(index).notes.length != notes))
    throw new Error("the track changed in the meantime, so try again");
  return track;
}

function emptyCopy(track) {
  var copy = track.clone();
  for(var g = copy.getNumGroups() - 1; g >= 0; g --) {
    var ref = copy.getGroupReference(g);
    if(!ref.isMain()) copy.removeGroupReference(g);
    else if(ref.getTarget().getNumNotes())
      throw new Error("the notes of " + track.getName() + " can't be left out of a copy, so add this track in Instrument X");
  }
  if(typeof copy.getScriptData == "function" && copy.getScriptData(SETTINGS) !== undefined)
    copy.removeScriptData(SETTINGS);
  return copy;
}

// A second violin makes the first "Violin I", and undoing that changes it back, unless
// the user has given it another name since.
function rename(change) {
  var track = change && SV.getProject().getTrack(change.i);
  if(track && track.getName() == change.was) track.setName(change.to);
}

// Returns the index of the track that came or went.
function arrange(op) {
  var project = SV.getProject(), track, at;
  if(op.k == "track-name") {
    sameTrack(op.i, op.was).setName(op.to);
    return op.i;
  }
  if(op.k == "track-del") {
    if(project.getNumTracks() < 2) throw new Error("a project needs at least one track");
    track = sameTrack(op.i, op.name, op.notes);
    removed[op.key] = { "track": track.clone(), "notes": op.notes };
    rename(op.rename);
    project.removeTrack(op.i);
    return op.i;
  }
  if(op.k == "track-back") {
    var saved = removed[op.key];
    if(!saved) throw new Error("Ravel no longer has a copy of that track, so choose Undo in Instrument X");
    at = project.addTrack(saved.track.clone());
  } else {
    if(op.rename) sameTrack(op.rename.i, op.rename.was);
    track = typeof op.like == "number" ? emptyCopy(sameTrack(op.like, op.likeName)) : SV.create("Track");
    track.setName(op.name);
    at = project.addTrack(track);
  }
  if(typeof at != "number") at = project.getNumTracks() - 1;
  if(saved && readTrack(at).notes.length != saved.notes) {
    project.removeTrack(at);
    throw new Error("the track didn't come back whole, so choose Undo in Instrument X");
  }
  rename(op.rename);
  return at;
}

// ---- What scripts can do here ----

// Instrument X has functions that its documentation leaves out. This lists what is
// there, to find a way to choose a track's instrument. It changes nothing, and leaves
// out notes, lyrics and the names of tracks and files.
function namesIn(thing) {
  var names = [], seen = {}, owner = thing;
  function note(name) { if(!seen.hasOwnProperty(name)) { seen[name] = true; names.push(name); } }
  try { for(var key in thing) note(key); } catch(e) { }
  for(var depth = 0; owner && owner !== Object.prototype && owner !== Function.prototype && depth < 8; depth ++) {
    try { Object.getOwnPropertyNames(owner).forEach(note); } catch(e) { }
    try { owner = Object.getPrototypeOf(owner); } catch(e) { owner = null; }
  }
  return names.sort();
}

function describe(get) {
  try {
    var text = JSON.stringify(get());
    return text === undefined ? "nothing" : text.slice(0, 1500);
  } catch(e) {
    return "error: " + e;
  }
}

function explore() {
  var project = SV.getProject(), editor = SV.getMainEditor(), things = { "SV": SV, "project": project, "editor": editor }, values = {};
  function look(name, get) { try { things[name] = get(); } catch(e) { values[name] = "error: " + e; } }
  look("arrangement", function() { return SV.getArrangement(); });
  look("arrangementSelection", function() { return SV.getArrangement().getSelection(); });
  look("track", function() { return project.getTrack(0); });
  look("reference", function() { return project.getTrack(0).getGroupReference(0); });
  look("group", function() { return project.getTrack(0).getGroupReference(0).getTarget(); });
  look("mixer", function() { return project.getTrack(0).getMixer(); });
  var functions = {};
  for(var name in things) functions[name] = namesIn(things[name]);
  // Reads what has to do with instruments, for the first tracks: some have one and some don't.
  function read(label, thing) {
    namesIn(thing).forEach(function(name) {
      if(/^(get|is|has).*(voice|instrument|database|singer|sound|timbre|library|vendor|product)/i.test(name) && typeof thing[name] == "function" && !thing[name].length)
        values[label + "." + name] = describe(function() { return thing[name](); });
    });
  }
  read("SV", SV); read("project", project); read("editor", editor);
  for(var i = 0; i < Math.min(8, project.getNumTracks()); i ++) {
    read("track" + i, project.getTrack(i));
    read("track" + i + ".reference", project.getTrack(i).getGroupReference(0));
  }
  return { "t": "found", "host": SV.getHostInfo(), "functions": functions, "values": values };
}

function applyOp(op) {
  if(op.k == "read" || op.k == "explore") return;
  if(op.k == "settings") return writeSettings(op);
  if(op.k == "open") { // shows a track; not in the docs
    var opened = sameTrack(op.i, op.name), editor = SV.getMainEditor();
    if(typeof editor.setCurrentTrack == "function") editor.setCurrentTrack(opened);
    return;
  }
  if(op.k == "seek") { // playback carries on from there, if it was on
    SV.getPlayback().seek(SV.getProject().getTimeAxis().getSecondsFromBlick(toBlicks(op.at)));
    return;
  }
  if(op.k == "play") {
    if(typeof op.at == "number") {
      var axis = SV.getProject().getTimeAxis();
      SV.getPlayback().seek(axis.getSecondsFromBlick(toBlicks(op.at)));
    }
    SV.getPlayback().play();
    return;
  }
  if(op.k == "stop") {
    SV.getPlayback().pause();
    return;
  }
  var track = SV.getProject().getTrack(op.i);
  var to = op.to, note, offset;
  if(op.k == "add") {
    var ref = groupFor(track, toBlicks(to[0]), toBlicks(to[1]));
    offset = ref.getTimeOffset();
    var saved = deleted[noteKey(to)];
    note = saved ? saved.clone() : SV.create("Note");
    note.setPitch(to[2] - ref.getPitchOffset());
    note.setOnset(toBlicks(to[0]) - offset);
    note.setDuration(toBlicks(to[1] - to[0]));
    if(to[3]) note.setLyrics(to[3]);
    ref.getTarget().addNote(note);
    if(to[4].join() != readArticulations(note).join()) setArticulations(note, to[4]);
    if(typeof to[6] == "number" && to[6] !== readDynamic(note)) note.setDynamic(to[6]);
    writeSpelling(note, to[8]);
    writeVoice(note, to[9]);
    if(to[7]) writeShape(ref.getTarget(), note.getOnset(), note.getEnd(), to[7]);
    return;
  }
  var from = op.from;
  var hit = findNote(track, from);
  note = hit.note;
  offset = hit.ref.getTimeOffset();
  if(op.k == "del") {
    if(deletedCount ++ > 500) { deleted = {}; deletedCount = 0; }
    deleted[noteKey(from)] = note.clone();
    var on = note.getOnset(), off = note.getEnd();
    hit.group.removeNote(hit.index);
    if(from[7] && !hasNoteAt(hit.group, on)) writeShape(hit.group, on, off, null);
  } else if(op.k == "set") {
    var moved = to[0] != from[0] || to[1] != from[1];
    var reshape = JSON.stringify(to[7]) != JSON.stringify(from[7]) || (to[7] && moved);
    if(reshape && from[7]) writeShape(hit.group, note.getOnset(), note.getEnd(), null);
    var end = to[1] == from[1] ? note.getEnd() : toBlicks(to[1]) - offset;
    if(to[0] != from[0]) note.setOnset(toBlicks(to[0]) - offset);
    if(to[0] != from[0] || to[1] != from[1]) note.setDuration(end - note.getOnset());
    if(to[2] != from[2]) note.setPitch(to[2] - hit.ref.getPitchOffset());
    if(to[3] != from[3]) note.setLyrics(to[3]);
    if(to[4].join() != from[4].join()) setArticulations(note, to[4]);
    if(to[6] !== from[6]) note.setDynamic(to[6]);
    if(to[8] !== from[8]) writeSpelling(note, to[8]);
    if(to[9] !== from[9]) writeVoice(note, to[9]);
    if(reshape && to[7]) writeShape(hit.group, note.getOnset(), note.getEnd(), to[7]);
  }
}

function answer(touched, ops) {
  var meta = readMeta(), out = frame(meta);
  out += frame({ "t": "link", "allow": allowEditing, "clipboard": "readable" });
  for(var j = 0; j < ops.length; j ++)
    if(ops[j].k == "explore") out += frame(explore());
    else if(ops[j].k == "read")
      for(var i = 0; i < meta.tracks.length; i ++) touched[i] = true;
  for(var t in touched) out += frame(readTrack(Number(t)));
  return out;
}

// The only way into a script is the clipboard, so the helper leaves edits
// there for a moment and then puts back what was on it.
function checkForEdits() {
  try {
    if(!allowEditing) reportLink("unused");
    else {
      var clip = SV.getHostClipboard() || "";
      reportLink(clip ? "readable" : "empty");
      var match = EDIT.exec(clip);
      var batch = match ? JSON.parse(match[1]) : null;
      if(batch && batch.id !== lastEdit) {
        lastEdit = batch.id;
        var errors = [], touched = {}, undo = false, settings = false, at = null;
        for(var i = 0; i < batch.ops.length; i ++) {
          var op = batch.ops[i];
          try {
            if(op.k == "settings") settings = true;
            var arranges = /^track-/.test(op.k);
            if((op.i !== undefined && op.k != "open") || op.k == "settings" || arranges) {
              if(!undo) SV.getProject().newUndoRecord();
              undo = true;
            }
            if(arranges) { // later tracks have other numbers now
              at = arrange(op);
              touched = {};
              for(var key in sent) if(/^track/.test(key) && Number(key.slice(5)) >= at) delete sent[key];
              for(var n = at; n < SV.getProject().getNumTracks(); n ++) touched[n] = true;
              delete sent.meta;
              continue;
            }
            if(op.i !== undefined) touched[op.i] = true;
            applyOp(op);
          } catch(e) {
            errors.push(op.k + ": " + (e && e.message || e));
          }
        }
        var ack = frame({ "t": "ack", "id": batch.id, "errors": errors, "at": at });
        if(batch.reply == "clipboard") {
          // Nothing is listening to our output, so the answer goes back the same way.
          SV.setHostClipboard(answer(touched, batch.ops) + ack);
        } else {
          if(settings || at !== null) sendIfChanged("meta", readMeta());
          for(var t in touched) sendIfChanged("track" + t, readTrack(Number(t)));
          for(var p = 0; p < batch.ops.length; p ++) if(batch.ops[p].k == "explore") SV.print(frame(explore()));
          SV.print(ack);
        }
      }
    }
  } catch(e) {
    setStatus("Edit error: " + e);
    reportLink("error: " + e);
  }
  SV.setTimeout(100, checkForEdits);
}

// Reports what this version supports, to help troubleshoot.
function sendDiagnostics() {
  function probe(owner, name) {
    try {
      var v = owner[name];
      if(typeof v == "function") v = v.call(owner);
      return v === undefined ? "missing" : v;
    } catch(e) {
      return "error: " + e;
    }
  }
  var editor = SV.getMainEditor();
  var sample = [];
  try {
    var group = editor.getCurrentGroup().getTarget();
    for(var i = 0; i < Math.min(5, group.getNumNotes()); i ++)
      sample.push(probe(group.getNote(i), "getDynamic"));
  } catch(e) {
    sample.push("error: " + e);
  }
  try {
    SV.print(frame({ "t": "diag", "host": SV.getHostInfo(),
      "articulationTypes": probe(SV, "articulationTypes"),
      "dynamicLevels": probe(SV, "dynamicLevels"),
      "sampleDynamics": sample,
      "parameterTypes": probe(SV, "parameterTypes"),
      "automationTypes": probe(SV, "automationTypes"),
      "supportedByEditor": probe(editor, "getSupportedArticulations"),
      "supportedBySelection": probe(editor.getSelection(), "getSupportedArticulations") }));
  } catch(e) {
    SV.print(frame({ "t": "diag", "error": String(e) }));
  }
}

resendValue.setValueChangeCallback(function() {
  sent = {};
  sendDiagnostics();
});

copyValue.setValueChangeCallback(function() {
  try {
    var meta = readMeta();
    var out = frame(meta);
    for(var i = 0; i < meta.tracks.length; i ++)
      out += frame(readTrack(i));
    SV.setHostClipboard(out);
    SV.showMessageBoxAsync(SCRIPT_TITLE,
      "Score copied. Click the Ravel window and press Cmd+V.");
  } catch(e) {
    setStatus("Error: " + e);
  }
});

function getSidePanelSectionState() {
  return {
    "title": SCRIPT_TITLE,
    "rows": [
      { "type": "Container", "columns": [
        { "type": "CheckBox", "text": "Live updates", "value": liveValue, "width": 1.0 }
      ]},
      { "type": "Container", "columns": [
        { "type": "CheckBox", "text": "Allow editing from page", "value": editValue, "width": 1.0 }
      ]},
      { "type": "Container", "columns": [
        { "type": "TextBox", "value": statusValue, "width": 1.0 }
      ]},
      { "type": "Container", "columns": [
        { "type": "Button", "text": "Resend", "value": resendValue, "width": 0.5 },
        { "type": "Button", "text": "Copy score", "value": copyValue, "width": 0.5 }
      ]}
    ]
  };
}

SV.setTimeout(500, tick);
SV.setTimeout(600, checkForEdits);
SV.setTimeout(1500, sendDiagnostics);
