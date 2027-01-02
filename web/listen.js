// Recording: sing or play the piano to a click, and the notes appear in the score as a draft to check.
// Without a click, the user taps the beats afterwards, while the take plays back.
// The sound stays in this page's memory until the take is added or discarded. It never leaves the
// computer, and is only saved with a take that the user keeps as an idea, or where the user chooses with Save audio.
//
//   microphone -> capture.js -> pitch.js (notes in seconds) -> rhythm.js (notes in ticks) -> Editor.layDraft
//   a piano:      capture.js -> pitch.js (only prepares the sound) -> src/piano.rs (notes) -> the same
//
// Another way in, such as MIDI, only has to hand over notes as { start, end, pitch, sure }.
const Listen = (() => {
  const el = id => document.getElementById(id);
  const windows = /^Win/.test(navigator.platform), NAMES = ["C", "D", "E", "F", "G", "A", "B"];
  const LONGEST = 1800, LEAD = 0.5; // seconds: the longest take, and how much before the first beat is heard
  const LAID = 1500; // notes: more would make the score slow, so a longer take goes to the board of ideas
  let mode = "", context = null, stream = null, node = null, ear = null, clock = null, timer = null, playing = null;
  let now = null;   // the recording: { spot, source, free, first, zero, beats, ... }
  let take = null;  // the take being checked: { spot, source, free, notes, sound, rate, offset, perSecond, beats, doubts, raw }.
  // notes are in seconds, where the recording begins at "offset". beats, { ticks, seconds }, are there once tapped.
  // raw has the notes as they would be written, if they aren't in the score, and mic is the recording as the microphone gave it
  let lost = null;  // a recording { mic, ... } that led to no notes, which can still be heard, saved or dropped

  const mark = { "-1": "♭", 0: "", 1: "♯", 2: "𝄪", "-2": "𝄫" };
  // What was sung in another key than the piece's keeps the names of its own, such as D sharp beside F sharp.
  function alterOf(pitch, key = take ? take.key : undefined) {
    if (key === undefined || !view) return null;
    const own = Score.spell(pitch, key, null).alter;
    return Math.abs(own) < 2 && own !== Score.spell(pitch, view.key, null).alter ? own : null;
  }
  const nameOf = pitch => { const s = Score.spell(pitch, view.key, alterOf(pitch)); return s.letter + mark[s.alter]; };
  const many = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const measures = end => Score.buildMeasures(meta.meters, end);
  const barAt = t => measures(t + 1).length;
  const speed = () => +el("clickspeed").value;
  const chosen = () => el("ear").value === "piano" ? "piano" : "voice", by = (source, voice, piano) => source === "piano" ? piano : voice;
  const clockText = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

  // ---- The microphone ----

  const TROUBLE = {
    NotAllowedError: windows ? "Ravel isn't allowed to use the microphone. Allow it in Windows Settings > Privacy & security > Microphone, then try again."
      : "Ravel isn't allowed to use the microphone. Allow it in System Settings > Privacy & Security > Microphone, then open Ravel again.",
    NotFoundError: "Ravel can't find a microphone. Connect one, or choose one in the computer's sound settings, then try again.",
    missing: "This copy of Ravel can't use the microphone. Quit it and open the Ravel app instead. In VS Code, Cmd+Shift+B builds and opens it.",
    NotReadableError: "The microphone is in use by another program. Close that program, then try again."
  };
  async function open() {
    context = context || new AudioContext();
    await Promise.race([context.resume(), new Promise((_, no) => setTimeout(no, 3000, { name: "silent" }))]);
    if (Listen.source) return Listen.source(context); // tests sing through this
    stream = await Devices.microphone();
    microphone = stream.getAudioTracks()[0].label;
    return context.createMediaStreamSource(stream);
  }
  // Wireless headphones send their microphone in the quality of a phone call, and take a held note for noise.
  const poor = mic => Devices.poor(mic.name) || mic.settings.sampleRate < 32000;
  let warned = "";
  function warn(mic) {
    if (!mic || !poor(mic) || warned === mic.name) return;
    warned = mic.name;
    Editor.message(`${mic.name || "This microphone"} can swallow held notes, as wireless headphones are made for speech. Open Settings, choose your computer's own microphone, and press Fix delay once. You can still listen with the headphones.`);
  }
  async function capture(source, heard) {
    try {
      await context.audioWorklet.addModule("capture.js");
      node = new AudioWorkletNode(context, "capture", { numberOfOutputs: 1 });
      node.port.onmessage = e => heard(e.data.sound, e.data.at);
    } catch (e) { // an older web view
      node = context.createScriptProcessor(2048, 1, 1);
      node.onaudioprocess = e => heard(e.inputBuffer.getChannelData(0).slice(), e.playbackTime - 2 * 2048 / context.sampleRate);
    }
    source.connect(node); node.connect(context.destination); // silent, but keeps it running
    node.source = source;
  }
  function close() {
    if (node) { node.source.disconnect(); node.disconnect(); node = null; }
    if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; } // the sign that the microphone is on goes out
    cancelAnimationFrame(clock); clearInterval(timer);
  }

  // Listening runs beside the page where that is possible, so that the score stays quick.
  let run = 0, hears = null, microphone = "";
  function listener(source, answer) {
    try {
      const w = new Worker("pitch.js"), mine = ++run, piano = source === "piano";
      let notes = [], rest = null;
      w.onmessage = e => {
        if (!piano) return answer(e.data);
        const { piano: sound, end, ...more } = e.data;
        if (end) rest = more;
        Transport.piano(end ? "end" : "sound", { run: mine, sound });
      };
      if (piano) {
        Transport.piano("start", { run: mine });
        hears = msg => {
          if (msg.run !== mine) return;
          notes = notes.filter(n => n.start < msg.from).concat(msg.notes.map(([start, end, pitch, velocity, sure]) => ({ start, end, pitch, velocity, sure })));
          answer(msg.done ? { done: true, notes, ...rest } : { frames: [], notes });
        };
      }
      w.onerror = () => { if (mode) fail("Ravel couldn't start listening. Close Ravel, open it again, then try once more."); };
      return { post: (m, t) => w.postMessage(piano && m.rate ? { ...m, piano } : m, t), end: () => { w.terminate(); if (piano) { hears = null; Transport.piano("stop", { run: mine }); } } };
    } catch (e) { return null; }
  }

  // ---- The click ----

  function click(at, strong) {
    const tone = context.createOscillator(), gain = context.createGain();
    tone.frequency.value = strong ? 2600 : 2000;
    gain.gain.setValueAtTime(0.0001, at); gain.gain.exponentialRampToValueAtTime(strong ? 0.5 : 0.28, at + 0.002); gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.035);
    tone.connect(gain).connect(Devices.out(context));
    tone.start(at); tone.stop(at + 0.04);
    now.sounding.push(tone);
  }
  // The beats from one bar before the take on, as { t, strong }. The count-in has the length
  // of the bar where the take begins, and ends on its first note also within a bar.
  function beatsFrom(from) {
    const ms = measures(from + 1), m = ms[ms.length - 1], out = [];
    for (let t = m.start; t < m.end; t += m.beat) { const at = t < from ? t : t - (m.end - m.start); if (at >= from - (m.end - m.start)) out.push({ t: at, strong: t === m.start }); }
    return out.sort((a, b) => a.t - b.t);
  }
  // Runs by a timer, as a page that is out of sight draws nothing.
  function schedule() {
    if (mode !== "recording") return;
    if (context.currentTime - now.zero > LONGEST) { stop(); return Editor.message("A take can be up to half an hour long, so Ravel stopped here."); }
    if (now.free) return;
    const r = now, until = context.currentTime + 0.4;
    for (;;) {
      if (r.next >= r.beats.length) {
        const ms = measures(r.reach + 1), m = ms[ms.length - 1];
        for (let t = m.start; t < m.end; t += m.beat) if (t >= r.reach) r.beats.push({ t, strong: t === m.start });
        r.reach = m.end;
      }
      const b = r.beats[r.next], at = r.zero + (b.t - r.spot.t) / r.perSecond;
      if (at > until) break;
      if (at > context.currentTime - 0.01 && (el("click").value === "on" || b.t < r.spot.t)) click(at, b.strong);
      r.next++;
    }
  }

  // ---- Recording ----

  // With "board", no project has to be open, and the take is kept as an idea or not at all.
  async function start({ board = false, at = null } = {}) {
    if (mode === "unheard") dropLost();
    if (mode) return;
    mode = "opening"; Editor.message("");
    try {
      const source = chosen(), free = board || el("click").value === "free";
      if (Editor.drafting) { dropTake(); Editor.endDraft(false); }
      const problem = board ? "" : meta ? await Editor.rest() : "Open a project in Instrument X first. Then you can record into it.";
      if (problem) { mode = ""; return Editor.message(problem); }
      const spot = board ? null : Editor.spotForTake(source, at);
      if (!spot && !board) { mode = ""; return; }
      const input = await open();
      const perSecond = (meta && meta.bpm || 120) * (free ? 1 : speed()) / 60 * 960;
      now = { spot, source, free, perSecond, beats: free ? [] : beatsFrom(spot.t), next: 0, reach: free ? 0 : spot.t, sounding: [], frames: [], notes: [], octaves: 0, loud: 0, peak: 0, first: null, mic: microphoneTape() };
      ear = listener(source, heard);
      if (!ear) throw { name: "deaf" };
      ear.post({ rate: context.sampleRate });
      await capture(input, sound);
      now.zero = context.currentTime + (free ? 0.05 : 0.25 + (spot.t - now.beats[0].t) / perSecond);
      if (input.begin) input.begin(now.zero);
      mode = "recording";
      if (!free) makeRoom();
      show(); schedule(); timer = setInterval(schedule, 100); tick();
    } catch (e) {
      close(); if (ear) ear.end(); ear = now = null; mode = ""; show();
      Editor.message(TROUBLE[e.name] || "Ravel couldn't start the microphone. Check that one is connected, then try again.");
    }
  }

  // Sound from just before the first beat on goes to the listener.
  function sound(piece, at) {
    if (mode !== "recording") return;
    let peak = 0;
    for (const x of piece) peak = Math.max(peak, Math.abs(x));
    now.loud = Math.max(peak, now.loud * 0.85); now.peak = Math.max(now.peak, peak);
    if (at + piece.length / context.sampleRate < now.zero - LEAD) return;
    if (now.first === null) { now.first = at; now.offset = at - now.zero; now.late = delay(); } // a short take has no other notes than the last ones
    tape(now.mic, piece, at, peak);
    ear.post({ sound: piece }, [piece.buffer]);
  }

  // ---- The recording as the microphone gave it ----

  // For saving and for finding out what went wrong. In whole numbers, as half an hour takes half the room that way.
  function microphoneTape() {
    const track = stream && stream.getAudioTracks()[0], { deviceId, groupId, ...settings } = track && track.getSettings ? track.getSettings() : {};
    return { pieces: [], count: 0, rate: context.sampleRate, peak: 0, gaps: [], made: new Date(), name: microphone, settings, latency: [context.baseLatency || 0, context.outputLatency || 0],
      time: el("click").value, speed: speed() };
  }
  function tape(mic, piece, at, peak) {
    const due = mic.at === undefined ? at : mic.at + mic.count / mic.rate;
    if (mic.at === undefined) mic.at = at;
    if (Math.abs(at - due - (mic.slip || 0)) > 0.005) { mic.slip = at - due; if (mic.gaps.length < 1000) mic.gaps.push([+(mic.count / mic.rate).toFixed(3), +mic.slip.toFixed(4)]); } // sound went missing
    const whole = new Int16Array(piece.length);
    for (let i = 0; i < piece.length; i++) whole[i] = Math.max(-1, Math.min(1, piece[i])) * 32767;
    mic.pieces.push(whole); mic.count += whole.length; mic.peak = Math.max(mic.peak, peak);
  }
  // A WAV file that plays anywhere. Its last part, "ravl", tells in JSON how it was recorded and what Ravel heard, which
  // other programs skip. Times there are in seconds from the start of the file.
  function wav(r, written) {
    const { mic } = r, second = s => +s.toFixed(3), offset = r.offset || 0;
    const about = { format: 1, made: mic.made.toISOString(), system: navigator.userAgent, source: r.source, time: mic.time, speed: mic.speed, perSecond: r.perSecond, firstBeat: second(-offset), meters: meta && r.spot ? meta.meters : null, startsAt: r.spot ? r.spot.t : null,
      microphone: { name: mic.name, rate: mic.rate, settings: mic.settings, latency: mic.latency, measured: +lates()[way(mic.name)] || 0, peak: +mic.peak.toFixed(4), gaps: mic.gaps }, late: r.late || 0, octaves: r.octaves || 0, trouble: r.trouble || null,
      beats: r.beats && r.beats.ticks ? { ticks: r.beats.ticks, seconds: r.beats.seconds.map(s => second(s - offset)) } : null,
      heard: (r.heard || []).map(n => [second(n.start - offset), second(n.end - offset), +n.pitch.toFixed(2), n.sure === undefined ? null : +n.sure.toFixed(2), ...(n.dip === undefined ? [] : [+n.dip.toFixed(1)])]), written: written.map(n => [n[0], n[1], n[2]]),
      // What Ravel wrote before the user corrected it, at the same place in the score.
      guessed: (r.guessed || []).map(([on, off, pitch]) => [on + (r.moved || 0), off + (r.moved || 0), pitch]) };
    const text = new TextEncoder().encode(JSON.stringify(about)), odd = text.length % 2, size = mic.count * 2, head = new DataView(new ArrayBuffer(44)), tail = new DataView(new ArrayBuffer(8));
    const words = (v, at, s) => [...s].forEach((c, k) => v.setUint8(at + k, c.charCodeAt(0)));
    words(head, 0, "RIFF"); head.setUint32(4, 36 + size + 8 + text.length + odd, true); words(head, 8, "WAVEfmt "); head.setUint32(16, 16, true); head.setUint16(20, 1, true); head.setUint16(22, 1, true);
    head.setUint32(24, mic.rate, true); head.setUint32(28, mic.rate * 2, true); head.setUint16(32, 2, true); head.setUint16(34, 16, true); words(head, 36, "data"); head.setUint32(40, size, true);
    words(tail, 0, "ravl"); tail.setUint32(4, text.length, true);
    return new Blob([head, ...mic.pieces, tail, text, new Uint8Array(odd)], { type: "audio/wav" });
  }
  let saving = false;
  async function saveSound(r, written = []) {
    if (saving) return Editor.message("Ravel is already asking where to save the audio.");
    saving = true;
    const d = r.mic.made, two = n => String(n).padStart(2, "0");
    try {
      const result = await Transport.saveSound(`Ravel recording ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}.wav`, wav(r, written));
      if (result.ok) Editor.message(`Saved the audio as “${result.name}”. The file also holds what Ravel heard and how it was recorded.`);
      else if (!result.canceled) Editor.message(result.reason || "The audio couldn't be saved. Try again.");
    } catch (e) { Editor.message("The audio couldn't be saved. Try again."); }
    saving = false;
  }
  const saver = (r, written) => button("Save audio…", () => saveSound(r, written ? written() : []), "outlined", "Save the recording as a WAV file, with what Ravel heard");
  function dropLost() { hush(); lost = null; mode = ""; show(); }

  // How much later than the click a voice arrives: the way to the headphones and back.
  // The computer knows a part of it. The rest is measured by clapping along, and then follows the takes, for each microphone and chosen output.
  const known = () => Math.min(0.4, (context.outputLatency || context.baseLatency || 0) + 0.02);
  const lates = () => { try { return JSON.parse(localStorage.lates) || {}; } catch (e) { return {}; } };
  const way = name => name + (Devices.output() ? " > " + Devices.output() : "");
  const keepLate = late => { localStorage.lates = JSON.stringify({ ...lates(), [way(microphone)]: +Math.max(-0.3, Math.min(0.6, late)).toFixed(3) }); };
  const delay = () => known() + (+lates()[way(microphone)] || 0);
  // "curve" is what pitch.js heard in every frame of a voice; with it notes, key and rhythm are found together.
  const options = (r, notes = []) => ({ frames: by(r.source, r.curve || null, null), offset: r.offset || 0, bpm: r.perSecond / 16, beats: r.beats && r.beats.ticks ? r.beats : null, from: r.spot ? r.spot.t : 0, shortest: Math.max(120, Math.min(480, +el("grid").value)), triplets: el("triplets").checked, key: view ? view.key : null,
    middle: r.spot ? r.spot.middle : null, late: r.late || 0, fresh: !!r.mic && !(way(r.mic.name) in lates()), hands: by(r.source, 0, r.spot ? Editor.handsFor(r.spot, notes.map(n => n.pitch)) : 2) });
  const inTake = (list, r) => list.map(n => ({ ...n, start: n.start + r.offset, end: n.end + r.offset }));

  function heard(msg) {
    if (!now) return;
    if (msg.done) return finished(msg);
    now.late = delay();
    for (const f of msg.frames) { now.frames.push(f.sure > 0.5 ? f.pitch : null); }
    if (!msg.notes) return;
    now.heard = inTake(msg.notes, now);
    now.count = msg.notes.length;
    if (now.free) return;
    // Of a long take only the end is drawn, so only that is written down yet.
    const all = inTake(msg.notes, now), last = all.length ? all[all.length - 1].start : 0, recent = last > 60 ? all.filter(n => n.start > last - 40) : all, found = Rhythm.write(recent, { ...options(now, recent), quick: true });
    now.notes = found.notes; now.octaves = found.octaves;
  }

  function stop() {
    if (mode !== "recording") return;
    mode = "finishing";
    now.sounding.forEach(t => { try { t.stop(); } catch (e) {} });
    close();
    if (now.first === null) return fail("The recording was stopped before the first beat. Start again, and begin after the count.");
    ear.post({ end: true });
    show();
  }
  function fail(why) {
    if (now) now.sounding.forEach(t => { try { t.stop(); } catch (e) {} });
    close(); if (ear) ear.end();
    lost = why && now && now.mic && now.mic.count ? { ...now, trouble: why } : null; // so that it can be saved and looked into
    ear = now = null; mode = lost ? "unheard" : "";
    Editor.room = 0; trace(); show(); render();
    Editor.message(why);
  }

  function finished(msg) {
    const r = now;
    ear.end(); ear = null; r.heard = inTake(msg.notes, r);
    if (!check(r, inTake(msg.notes, r), msg)) return fail(r.peak < 0.01 ? "Ravel heard almost nothing. Open Settings and test your microphone, then try again."
      : by(r.source, "Ravel didn't hear any notes. Sing a little louder or closer to the microphone, on a syllable such as “la”.", "Ravel didn't hear any piano notes. Put the microphone closer to the piano, then try again. To sing instead, choose Voice beside the Record button."));
  }

  // Shows notes that were heard as a draft. "r" says where they go and how fast: { spot, perSecond, offset, late, source, beats or free }.
  // A free take without beats, or a very long one, waits beside the score instead. False if nothing is left on the beat.
  function check(r, list, { sound = null, rate = 0, frames = null, curve = frames } = {}) {
    r = { ...r, curve };
    if (r.spot && (!meta || !meta.tracks[r.spot.i] || r.spot.name !== (meta.tracks[r.spot.i].name || "Track " + (r.spot.i + 1)))) r.spot = null; // another project was opened
    if (r.free && r.spot && !(r.beats && r.beats.ticks)) {
      const learned = learnBeats({ ...r, notes: list }, { from: r.spot.t, spot: r.spot });
      if (learned) r = { ...r, beats: learned.beats, perSecond: learned.perSecond, bpm: learned.bpm };
    }
    const loose = r.free && !(r.beats && r.beats.ticks), written = loose ? { notes: [], late: 0, octaves: 0 } : Rhythm.write(list, options(r, list));
    if (!(loose ? list : written.notes).length) return false;
    for (const n of written.notes) n.alter = alterOf(n.pitch, written.key);
    const laid = !loose && r.spot && written.notes.length <= LAID;
    hush(); now = null; mode = laid ? "checking" : "waiting"; Editor.room = 0; trace();
    // The notes keep their seconds, and the sound its rate, for as long as the take is there.
    take = { spot: r.spot, source: r.source || "voice", free: !!r.free, bpm: r.bpm || null, beats: loose ? null : r.beats && r.beats.ticks ? r.beats : null, raw: laid || loose ? null : written.notes.map(n => [n.on, n.off, n.pitch, "", [], -1, null, null, n.alter ?? null, null]), notes: list, heard: r.heard || list, mic: r.mic || null, sound, rate, curve, offset: r.offset, perSecond: r.perSecond, late: written.late, octaves: written.octaves, key: written.key, at: null, moved: 0,
      others: written.others || null, spans: new Map(written.notes.filter(n => n.heard).map(n => [[n.on, n.off, n.pitch].join(), n.heard])), guessed: written.notes.map(n => [n.on, n.off, n.pitch]),
      doubts: new Map(written.notes.filter(n => n.other !== null).map(n => [n.on + "|" + n.pitch, n])) };
    if (!laid) { if (Editor.drafting) Editor.endDraft(false); render(); show(); warn(take.mic); return true; }
    Editor.layDraft(take.spot, written.notes);
    // A steady difference from what was expected belongs to this computer, so the next take starts from it.
    if (sound && !r.free && written.notes.length >= 6) keepLate((+lates()[way(microphone)] || 0) + (written.late - r.late) / (way(microphone) in lates() ? 2 : 1));
    show();
    Editor.reveal(el("overlay").querySelector(".draft") || el("take"));
    warn(take.mic);
    return true;
  }

  // ---- What is shown ----

  const button = (text, run, cls = "outlined", title = "") => { const b = document.createElement("button"); b.type = "button"; b.className = cls; b.textContent = text; b.title = title; b.onclick = () => { b.blur(); Editor.message(""); run(); }; return b; };
  const words = (cls, text) => { const s = document.createElement("span"); s.className = cls; s.textContent = text; return s; };

  function show() {
    const box = el("take");
    el("b-listen").setAttribute("aria-pressed", String(mode === "recording"));
    box.hidden = !mode || mode === "opening"; box.dataset.mode = mode;
    box.replaceChildren();
    if (mode === "recording") {
      const dots = words("beats", ""), level = words("level", "");
      dots.setAttribute("aria-hidden", "true"); level.setAttribute("aria-hidden", "true"); level.append(document.createElement("i"));
      box.append(words("sign", ""), words("what", ""), ...(now.free ? [] : [dots]), level, button("Cancel", cancel, "outlined", "Esc"), button("Stop", stop, "main", "Space"));
    } else if (mode === "finishing") box.append(words("what", by(now.source, "Writing down what you sang…", "Writing down what you played. This can take a few seconds…")), saver(now), button("Cancel", cancel, "outlined", "Esc"));
    else if (mode === "unheard") box.append(words("sign", ""), words("what", "Your recording has no notes"), button(playing === "voice" ? "Stop" : "Hear me", () => hear("voice")), saver(lost), button("Discard", dropLost), button("Again", () => { const { spot } = lost; dropLost(); if (spot) backTo(spot); start({ board: !spot }); }, "main"));
    else if (mode === "timing") {
      const dots = words("beats", "");
      dots.append(...Array.from({ length: CLAPS }, () => document.createElement("i")));
      box.append(words("sign", ""), words("what", "Two clicks, then clap along with the next eight"), dots, button("Cancel", () => stopMeasure(""), "outlined", "Esc"));
    } else if (mode === "tapping") showTaps(box);
    else if (mode === "waiting") {
      const what = words("what", ""), strong = document.createElement("b"), long = Math.max(...take.notes.slice(-60).map(n => n.end)) - take.notes[0].start;
      strong.textContent = "Your take";
      what.append(strong, words("soft", ` · ${clockText(long)} · ${many((take.raw || take.notes).length, "note")}${take.raw && take.spot ? " · too long for the score, but an idea can hold it" : ""}`));
      const tap = button("Tap the beats", tapTake, take.raw ? "outlined" : "main", "Hear your take again and tap along, so that Ravel can write down the rhythm"), idea = button("Keep as idea", keepAsIdea, "main", "Put it on the board of ideas with its recording");
      box.append(words("sign", ""), what, ...(take.sound ? [button(playing === "voice" ? "Stop" : "Hear me", () => hear("voice"))] : []), ...(take.mic ? [saver(take, written)] : []), button("Again", again), button("Discard", discard), ...(take.free && take.spot ? [tap] : []), idea); // the board offers it for its own
      if (!take.raw && take.spot) idea.className = "outlined";
    }
    else if (mode === "checking") {
      const list = Editor.drafted(), check = doubtful().length, a = Math.min(...list.map(n => n[0])), b = Math.max(...list.map(n => n[1])), from = barAt(a), to = barAt(b - 1);
      const what = words("what", ""), strong = document.createElement("b");
      strong.textContent = "Your take";
      what.append(strong, list.length ? ` in ${take.spot.name}, ${from === to ? "bar " + from : `bars ${from} to ${to}`}` : " has no notes left",
        words("soft", list.length && (check || !take.bpm) ? ` · ${check ? many(check, "note") + " to check" : many(list.length, "note")}` : ""), words("soft", list.length && take.bpm ? ` · about ${take.bpm} bpm` : ""), words("soft", list.length && take.octaves ? ` · ${Math.abs(take.octaves) === 1 ? "an octave" : Math.abs(take.octaves) + " octaves"} ${take.octaves > 0 ? "above" : "below"} your voice` : ""));
      const shift = words("pair", "");
      shift.append(button("←", () => nudge(-1), "outlined", "Move all notes an 8th earlier"), button("→", () => nudge(1), "outlined", "Move all notes an 8th later"));
      shift.firstChild.setAttribute("aria-label", "Earlier"); shift.lastChild.setAttribute("aria-label", "Later");
      const pace = words("pair", "");
      pace.append(button("½", () => changeSpeed(0.5), "outlined", "Write it with half as many beats"), button("×2", () => changeSpeed(2), "outlined", "Write it with twice as many beats"));
      pace.firstChild.setAttribute("aria-label", "Half the tempo"); pace.lastChild.setAttribute("aria-label", "Twice the tempo");
      const add = button("Add to score", keep, "main");
      const idea = button("Keep as idea", keepAsIdea, "outlined", "Put it on the board of ideas with its recording, and leave the score as it was");
      add.disabled = idea.disabled = !list.length;
      box.append(words("sign", ""), what, ...(take.free ? [pace] : []), ...(take.free && take.sound ? [button(take.bpm ? "Tap the beats" : "Tap again", tapTake, "outlined", "If the rhythm is wrong, hear your take and tap along")] : []), ...(take.sound ? [button(playing === "voice" ? "Stop" : "Hear me", () => hear("voice"))] : []), ...(take.mic ? [saver(take, written)] : []), button(playing === "notes" ? "Stop" : "Hear notes", () => hear("notes")), shift,
        button("Again", again), button("Discard", discard), idea, add);
    }
    if (take && (mode === "checking" || mode === "waiting" && take.sound) && span()) { box.prepend(ribbon); drawTape(); }
    if (!box.hidden) document.documentElement.style.setProperty("--take", box.offsetHeight + "px"); // it can have two rows, and messages stand above it
  }

  // Follows the click: the count, the bar, the level and the line of the voice.
  function tick() {
    if (mode !== "recording") return;
    clock = requestAnimationFrame(tick);
    el("take").querySelector(".level i").style.width = Math.max(0, Math.min(100, 100 + 20 * Math.log10(now.loud + 1e-6) * 2)) + "%";
    if (now.free) return void (el("take").querySelector(".what").textContent = `Listening · ${clockText(Math.max(0, context.currentTime - now.zero))}${now.count ? " · " + many(now.count, "note") : ""}`);
    const r = now, t = r.spot.t + (context.currentTime - (context.outputLatency || 0) - r.zero) * r.perSecond, box = el("take");
    const k = r.beats.findLastIndex(b => b.t <= t), b = r.beats[Math.max(0, k)], counting = t < r.spot.t, first = r.beats.slice(0, k + 1).findLastIndex(b => b.strong);
    const ms = measures(Math.max(r.spot.t, t) + 1), m = ms[ms.length - 1], size = Math.round((m.end - m.start) / m.beat);
    const text = counting ? "Get ready" : `Listening · bar ${ms.length}`, on = counting ? Math.max(0, k) : Math.max(0, k - Math.max(0, first));
    const key = [text, on, size].join();
    if (key !== r.shown) {
      r.shown = key;
      box.querySelector(".what").textContent = text; box.classList.toggle("counting", counting);
      box.querySelector(".beats").replaceChildren(...Array.from({ length: size }, (_, i) => { const d = document.createElement("i"); d.textContent = counting ? i + 1 : ""; d.className = i === on && k >= 0 ? "on" : ""; return d; }));
    }
    trace(t); makeRoom(t);
  }

  // Keeps empty bars ahead of the take, as a long score takes a moment to draw.
  function makeRoom(t = now.spot.t) {
    const last = view.measures[view.measures.length - 1].end, bar = 3840;
    if (last - t > 4 * bar) return;
    Editor.room = t + 20 * bar; render();
  }

  const SVG = "http://www.w3.org/2000/svg";
  const draw = (parent, tag, attributes) => { const e = document.createElementNS(SVG, tag); for (const k in attributes) e.setAttribute(k, attributes[k]); parent.append(e); return e; };
  function trace(t) {
    let svg = el("trace");
    if (!now || t === undefined) return svg && svg.remove();
    if (!svg) { svg = document.createElementNS(SVG, "svg"); svg.id = "trace"; el("stage").append(svg); }
    svg.replaceChildren();
    const r = now, k = r.spot.voice, here = Editor.pointAt(k, Math.max(r.spot.t, t), 60);
    if (!here) return;
    const { top, bottom } = here.staff, gap = (bottom - top) / 4, line = draw(svg, "line", { class: "now", x1: here.x, x2: here.x, y1: top - gap * 1.5, y2: bottom + gap * 1.5 });
    const at = s => r.spot.t + (s + r.offset - r.late) * r.perSecond, up = 12 * r.octaves;
    for (const n of r.notes) {
      const s = Editor.staffAt(k, n.pitch), a = Editor.pointAt(s, n.on, n.pitch), b = Editor.pointAt(s, n.off - 1, n.pitch);
      if (a && b && a.row === b.row) draw(svg, "rect", { class: "found", x: a.x - gap * 0.6, y: a.y - gap * 0.42, width: Math.max(gap * 1.2, b.x - a.x), height: gap * 0.84, rx: gap * 0.4 });
    }
    let d = "", pen = false, row = -1;
    const from = Math.max(0, r.frames.length - 400);
    for (let i = from; i < r.frames.length; i += 2) {
      const pitch = r.frames[i], p = pitch === null ? null : Editor.pointAt(k, Math.max(r.spot.t, at(i * Pitch_FRAME)), pitch + up);
      if (!p) { pen = false; continue; }
      if (p.row !== row) pen = false;
      d += (pen ? "L" : "M") + p.x.toFixed(1) + " " + p.y.toFixed(1); pen = true; row = p.row;
    }
    if (d) draw(svg, "path", { class: "voice", d });
    if (here.x !== r.seen && !document.body.matches(".zooming")) { r.seen = here.x; Editor.reveal(line); }
  }
  const Pitch_FRAME = 256 / 16000; // as in pitch.js, which runs elsewhere

  // ---- Checking ----

  const doubtful = () => !take ? [] : Editor.drafted().filter(n => take.doubts.has(n[0] + "|" + n[2]));

  function marks() {
    if (mode !== "checking") return;
    if (!Editor.drafting) { dropTake(); mode = ""; return show(); } // another project was opened
    const over = el("overlay");
    for (const { raw, x, top } of Editor.draftSpots()) {
      const doubt = take.doubts.get(raw[0] + "|" + raw[2]);
      if (!doubt) continue;
      const b = button("?", () => ask(raw), "ask", "Check this note");
      b.setAttribute("aria-label", `Check ${nameOf(raw[2])}`);
      for (const type of ["mousedown", "mouseup", "click"]) b.addEventListener(type, e => e.stopPropagation());
      Object.assign(b.style, { left: x - 9 + "px", top: top - 24 + "px" });
      over.append(b);
    }
    if (asked && !Editor.drafted().some(n => String(n) === String(asked))) closeAsk();
    show();
  }

  // ---- Other readings of a note ----

  const LENGTHS = { 480: "an 8th", 240: "a 16th", 960: "a quarter" };
  // What the note may have been instead: [{ raws, notes: [{ on, off, pitch }], text }], the likeliest first. raws are the notes it replaces.
  function readings(raw) {
    const list = Editor.drafted(), k = list.findIndex(n => String(n) === String(raw)), by = 12 * take.octaves, out = [];
    if (k < 0) return out;
    const plain = pitch => ({ raws: [raw], notes: [{ on: raw[0], off: raw[1], pitch }], text: nameOf(pitch) });
    if (take.others && take.curve && !list.some((n, j) => j && n[0] < list[j - 1][1])) {
      const m = take.moved, now = list.map(n => { const on = n[0] - m, off = n[1] - m, h = take.spans.get([on, off, n[2]].join()); return { on, off, name: n[2] - by, ...(h && { start: h.start, end: h.end }) }; });
      for (const o of take.others(now, k)) {
        if (o.cost > (o.kind === "name" ? 12 : 9) || out.length > 5) continue;
        const notes = o.notes.map(n => ({ on: n.on + m, off: n.off + m, pitch: n.name + by })), raws = list.slice(o.from, o.from + o.count), names = notes.map(n => nameOf(n.pitch));
        if (notes[0].on < take.spot.t + m) continue;
        const on = notes[notes.length - 1].on - raw[0], far = LENGTHS[Math.abs(on)];
        const text = o.kind === "name" ? names[0] : o.kind === "split" ? `Two notes, ${names.join(" and ")}` : o.kind === "join" ? `One ${names[0]} with the note ${o.from < k ? "before" : "after"}` : far ? `${far[0].toUpperCase() + far.slice(1)} ${on < 0 ? "earlier" : "later"}` : on < 0 ? "A little earlier" : "A little later";
        out.push({ raws, notes, text, kind: o.kind });
      }
    }
    const doubt = take.doubts.get(raw[0] + "|" + raw[2]), has = p => out.some(o => o.kind === "name" && o.notes[0].pitch === p);
    // A piano is rarely heard a semitone off, but at times an octave.
    for (const p of [...(take.source === "piano" ? [raw[2] - 12, raw[2] + 12] : []), raw[2] - 1, raw[2] + 1]) if (!has(p)) out.push({ ...plain(p), kind: "name", text: Math.abs(p - raw[2]) === 12 ? `${nameOf(p)}, an octave ${p < raw[2] ? "lower" : "higher"}` : nameOf(p) });
    if (doubt) out.sort((a, b) => (b.kind === "name" && b.notes[0].pitch === doubt.other) - (a.kind === "name" && a.notes[0].pitch === doubt.other));
    return [...out, { raws: [raw], notes: [], text: "No note", kind: "none" }];
  }

  let asked = null; // the note whose readings are open
  function closeAsk() { asked = null; if (el("doubt").matches(":popover-open")) el("doubt").hidePopover(); }
  // A note of the take was clicked.
  function look(raw) { if (mode === "checking" && Editor.drafted().some(n => String(n) === String(raw))) ask(raw); }
  function ask(raw) {
    const box = el("doubt"), spot = Editor.draftSpots().find(s => String(s.raw) === String(raw)), key = raw[0] + "|" + raw[2], doubt = take.doubts.get(key);
    if (!spot) return;
    const title = document.createElement("h3"), p = document.createElement("p"), list = document.createElement("ul"), perSecond = take.perSecond;
    const reach = (from, to) => ({ from: Math.max(span().from, from - 1.1 * perSecond), to: Math.min(span().to, to + 0.9 * perSecond) }), around = reach(raw[0], raw[1]);
    const row = (text, name, what, notes, where, use) => {
      const li = document.createElement("li"), play = document.createElement("button"), id = "ask " + text;
      play.type = "button"; play.className = "play"; play.dataset.id = id; play.textContent = text; play.title = name; play.setAttribute("aria-label", name);
      play.onclick = () => { if (playing === id) hush(); else perform(id, what, where, notes); light(); };
      li.append(play); if (use) li.append(use);
      list.append(li);
    };
    title.textContent = doubt ? `${nameOf(raw[2])} or ${nameOf(doubt.other)}?` : `${nameOf(raw[2])}, bar ${barAt(raw[0])}`;
    p.textContent = doubt ? "You sang it between the two." : "Hear what else it may have been.";
    if (take.sound) row(by(take.source, "Your voice", "Your piano"), "Hear your recording here", "voice", null, around);
    row(`${nameOf(raw[2])}, as written`, `Hear ${nameOf(raw[2])}, as it is written`, "notes", Editor.drafted(), around, doubt && button("Keep", () => { take.doubts.delete(key); hush(); closeAsk(); marks(); }, "outlined", "It is right"));
    for (const r of readings(raw)) {
      const gone = r.raws.map(String), notes = [...Editor.drafted().filter(n => !gone.includes(String(n))), ...r.notes.map(n => [n.on, n.off, n.pitch, ...raw.slice(3)])];
      const use = button("Use", () => { hush(); closeAsk(); Editor.redraft(r.raws, r.notes.map(n => ({ ...n, alter: alterOf(n.pitch) }))); }, "outlined", `Write this instead`);
      use.setAttribute("aria-label", `Use ${r.text}`);
      row(r.text, `Hear: ${r.text}`, "notes", notes, reach(Math.min(raw[0], ...r.raws.map(n => n[0])), Math.max(raw[1], ...r.raws.map(n => n[1]))), use);
    }
    box.replaceChildren(title, p, list);
    if (!box.matches(":popover-open")) box.showPopover();
    asked = raw;
    const o = el("stage").getBoundingClientRect(), b = box.getBoundingClientRect(), x = o.left + spot.x, low = o.top + spot.bottom + 16, high = o.top + spot.top - 30 - b.height;
    // Beside the note if it fits neither below nor above it.
    const fits = low + b.height < innerHeight - 8 ? low : high > 8 ? high : null;
    Object.assign(box.style, { left: Math.max(8, Math.min(innerWidth - b.width - 8, fits === null ? (x + 26 + b.width < innerWidth ? x + 26 : x - 26 - b.width) : x - b.width / 2)) + "px", top: Math.max(8, fits ?? innerHeight - b.height - 8) + "px" });
    light();
  }
  // Shows which of them is heard.
  function light() { for (const b of el("doubt").querySelectorAll(".play")) b.setAttribute("aria-pressed", String(b.dataset.id === playing)); }

  function nudge(dir) {
    const ticks = dir * 480, moved = [...take.doubts.values()].map(n => [n.on + ticks + "|" + n.pitch, { ...n, on: n.on + ticks }]), old = take.doubts;
    hush(); take.doubts = new Map(moved);
    if (Editor.shiftDraft(ticks)) { take.moved += ticks; if (take.at !== null) take.at += ticks; if (take.beats) take.beats.ticks = take.beats.ticks.map(t => t + ticks); else take.offset += ticks / take.perSecond; }
    else { take.doubts = old; Editor.message("The take already starts at the beginning of the score."); }
    marks();
  }

  // ---- Hearing the take ----

  // A take has one place, take.at, for its notes and its recording alike, so that one can be compared with the other. On the
  // score it is in ticks, and in seconds of the recording while it waits for beats. Null is the beginning.
  function span() {
    if (mode !== "checking") {
      const first = take.notes.reduce((a, n) => Math.min(a, n.start), Infinity) - take.offset, last = take.notes.reduce((a, n) => Math.max(a, n.end), 0) - take.offset;
      return { from: Math.max(0, first - 0.2), to: last + 0.3 };
    }
    const notes = Editor.drafted();
    return notes.length ? { from: notes[0][0] - 0.2 * take.perSecond, to: notes.reduce((a, n) => Math.max(a, n[1]), 0) + 0.2 * take.perSecond } : null;
  }
  // Seconds of the recording at a place, and back.
  function along(a, b, x) {
    let k = a.findIndex(v => v > x);
    k = Math.max(1, k < 0 ? a.length - 1 : k);
    return b[k - 1] + (x - a[k - 1]) * (b[k] - b[k - 1]) / (a[k] - a[k - 1]);
  }
  const secondsAt = at => mode !== "checking" ? at : (take.beats ? along(take.beats.ticks, take.beats.seconds, at) : (at - take.spot.t) / take.perSecond) + take.late - take.offset;
  const placeAt = s => mode !== "checking" ? s : take.beats ? along(take.beats.seconds, take.beats.ticks, s + take.offset - take.late) : take.spot.t + (s + take.offset - take.late) * take.perSecond;
  const here = () => { const { from, to } = span(); return Math.max(from, Math.min(to, take.at ?? from)); };

  let quiet = null, clockOf = null, source = "notes"; // source: what was heard last, which is also what scrubbing sounds like
  function hush() {
    if (quiet) { if (clockOf && take) take.at = clockOf(); quiet(); }
    quiet = clockOf = playing = null; trace(); light();
  }
  // Plays the notes or the recording ("what") between two places. id is what "playing" says meanwhile.
  function perform(id, what, { from, to }, notes = Editor.drafted()) {
    hush();
    const done = () => { quiet = clockOf = null; playing = null; take.at = id === what ? null : from; trace(); light(); show(); };
    if (what === "voice") {
      const player = playBack(take, Math.max(0, secondsAt(from)), done);
      quiet = player.stop; clockOf = () => Math.max(from, placeAt(player.now()));
    } else {
      let mine = true;
      const part = notes.filter(n => n[1] > from + 1 && n[0] < to).map(n => [Math.max(0, n[0] - from), Math.min(n[1], to) - from, ...n.slice(2)]);
      const player = Sound.play(part, take.perSecond / 16, () => { if (mine) { mine = false; done(); } });
      quiet = () => { if (mine) { mine = false; Sound.stop(); } }; clockOf = () => from + player.now();
    }
    playing = id; source = what; show();
    const mine = quiet, follow = () => {
      if (quiet !== mine) return;
      take.at = clockOf();
      if (take.at >= to) { mine(); return done(); }
      point(true); requestAnimationFrame(follow);
    };
    follow();
  }
  function hear(what) {
    const was = playing;
    if (lost) {
      hush();
      if (was !== what) { context = context || new AudioContext(); quiet = playBack({ blob: wav(lost, []) }, 0, () => { hush(); show(); }).stop; playing = what; }
      return show();
    }
    hush();
    if (was === what || !span()) return show();
    const { to } = span(), from = here();
    perform(what, what, { from: from > to - 0.3 * (mode === "checking" ? take.perSecond : 1) ? span().from : from, to });
  }

  // The strip over the buttons: the sound, the notes, and a line that can be dragged to hear any place.
  const ribbon = document.createElement("div"), paper = document.createElement("canvas"), needle = document.createElement("i");
  ribbon.id = "tape"; ribbon.tabIndex = 0; ribbon.title = "Drag to hear any place of your take"; ribbon.append(paper, needle);
  ribbon.setAttribute("role", "slider"); ribbon.setAttribute("aria-label", "Place in your take");
  const PEAK = 0.01; // seconds for each value
  function peaks() {
    if (take.peaks || !take.sound) return take.peaks || null;
    const size = Math.round(take.rate * PEAK), out = new Float32Array(Math.ceil(take.sound.length / size));
    let top = 1e-4;
    for (let i = 0; i < take.sound.length; i++) { const k = i / size | 0, v = Math.abs(take.sound[i]); if (v > out[k]) out[k] = v; if (v > top) top = v; }
    return take.peaks = out.map(v => Math.sqrt(v / top));
  }
  function drawTape() {
    const w = ribbon.clientWidth, h = ribbon.clientHeight, dots = devicePixelRatio || 1, { from, to } = span(), g = paper.getContext("2d"), style = getComputedStyle(ribbon), loud = peaks();
    paper.width = w * dots; paper.height = h * dots; g.scale(dots, dots); g.fillStyle = style.color;
    if (loud) {
      g.globalAlpha = 0.25;
      let last = Math.floor(secondsAt(from) / PEAK);
      for (let x = 0; x < w; x++) {
        const k = Math.max(last + 1, Math.floor(secondsAt(from + (x + 1) / w * (to - from)) / PEAK));
        let top = 0;
        for (let j = Math.max(0, last); j < k && j < loud.length; j++) top = Math.max(top, loud[j]);
        g.fillRect(x, h / 2 - top * h * 0.46, 1, Math.max(0.5, top * h * 0.92)); last = k - 1;
      }
    }
    const notes = mode === "checking" ? Editor.drafted() : take.notes.map(n => [n.start - take.offset, n.end - take.offset, n.pitch]);
    const low = notes.reduce((a, n) => Math.min(a, n[2]), 127), high = Math.max(low + 7, notes.reduce((a, n) => Math.max(a, n[2]), 0)), x = t => (t - from) / (to - from) * w;
    g.globalAlpha = 1;
    for (const [on, off, pitch] of notes) { g.beginPath(); g.roundRect(x(on), h - 8 - (pitch - low) / (high - low) * (h - 15), Math.max(2, x(off) - x(on) - 1), 4, 2); g.fill(); }
    point();
  }
  // Shows the place on the strip, and while it is heard, on the score.
  function point(onScore = false) {
    const { from, to } = span(), at = here(), checking = mode === "checking";
    needle.style.left = (at - from) / (to - from) * 100 + "%";
    ribbon.setAttribute("aria-valuemin", Math.round(from)); ribbon.setAttribute("aria-valuemax", Math.round(to)); ribbon.setAttribute("aria-valuenow", Math.round(at)); ribbon.setAttribute("aria-valuetext", checking ? "Bar " + barAt(Math.max(0, at)) : clockText(at));
    if (!checking || !onScore) return;
    const p = Editor.pointAt(take.spot.voice, Math.max(0, at), 60);
    let svg = el("trace");
    if (!p) return svg && svg.remove();
    if (!svg) { svg = document.createElementNS(SVG, "svg"); svg.id = "trace"; el("stage").append(svg); }
    svg.replaceChildren();
    const { top, bottom } = p.staff, gap = (bottom - top) / 4, line = draw(svg, "line", { class: "now", x1: p.x, x2: p.x, y1: top - gap * 1.5, y2: bottom + gap * 1.5 });
    if (!asked && p.x !== take.seen && !document.body.matches(".zooming")) { take.seen = p.x; Editor.reveal(line); }
  }
  // Going to a place by hand sounds what is there: the notes that begin to sound, or a moment of the recording.
  let held = null, grain = 0;
  function scrub(at) {
    const { from, to } = span(), voice = mode !== "checking" || source === "voice" && take.sound;
    take.at = Math.max(from, Math.min(to, at)); point(true);
    if (voice) {
      if (!take.sound || performance.now() - grain < 70) return;
      grain = performance.now(); snippet(secondsAt(take.at));
    } else {
      const on = Editor.drafted().filter(n => n[0] <= take.at && take.at < n[1]), key = String(on);
      if (key !== held.key) { held.key = key; if (on.length) Sound.tap(on.map(n => n[2])); }
    }
  }
  function snippet(from) {
    context = context || new AudioContext(); context.resume();
    const size = Math.round(0.16 * take.rate), a = Math.max(0, Math.min(take.sound.length - size, Math.round((from - 0.04) * take.rate)));
    if (take.sound.length < size) return;
    const buffer = context.createBuffer(1, size, take.rate), play = context.createBufferSource(), gain = context.createGain(), t = context.currentTime;
    buffer.copyToChannel(take.sound.subarray(a, a + size), 0); play.buffer = buffer; play.connect(gain).connect(Devices.out(context));
    gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(1, t + 0.05); gain.gain.setValueAtTime(1, t + 0.1); gain.gain.linearRampToValueAtTime(0, t + 0.16);
    play.onended = () => gain.disconnect(); play.start();
  }
  {
    const placed = e => { const r = ribbon.getBoundingClientRect(), { from, to } = span(); return from + (e.clientX - r.left) / r.width * (to - from); };
    ribbon.addEventListener("pointerdown", e => {
      if (e.button) return;
      e.preventDefault(); closeAsk();
      held = { resume: playing === "notes" || playing === "voice" ? playing : null }; hush(); show();
      ribbon.setPointerCapture(e.pointerId); scrub(placed(e));
    });
    ribbon.addEventListener("pointermove", e => { if (held && take) scrub(placed(e)); });
    for (const type of ["pointerup", "pointercancel"]) ribbon.addEventListener(type, () => { if (!held) return; const { resume } = held; held = null; trace(); if (resume && take) hear(resume); });
    ribbon.addEventListener("keydown", e => {
      const dir = { ArrowLeft: -1, ArrowRight: 1 }[e.key], { from, to } = span();
      if (!dir && e.key !== "Home" && e.key !== "End") return;
      e.preventDefault(); e.stopPropagation(); hush(); show(); ribbon.focus();
      held = {}; grain = 0; scrub(!dir ? e.key === "Home" ? from : to : here() + dir * (mode === "checking" ? 480 : 0.5)); held = null; trace();
    });
    el("doubt").addEventListener("toggle", e => { if (e.newState === "closed") { asked = null; if (playing && playing.startsWith("ask ")) { hush(); show(); } } });
  }

  // Plays a recording, { sound, rate } or { blob }, from a second on. "now" says where it is.
  function playBack({ sound, rate, blob }, from, ended) {
    context = context || new AudioContext();
    context.resume();
    if (blob) {
      const url = URL.createObjectURL(blob), player = Devices.player(url);
      player.currentTime = from; player.onended = () => ended(); player.play().catch(() => ended());
      return { now: () => player.currentTime, stop() { player.onended = null; player.pause(); URL.revokeObjectURL(url); } };
    }
    const buffer = context.createBuffer(1, sound.length, rate), source = context.createBufferSource(), at = context.currentTime + 0.05;
    buffer.copyToChannel(sound, 0); source.buffer = buffer; source.connect(Devices.out(context));
    source.onended = () => ended();
    source.start(at, Math.min(from, Math.max(0, buffer.duration - 0.05)));
    return { now: () => context.currentTime - (context.outputLatency || 0) - at + from, stop() { source.onended = null; try { source.stop(); } catch (e) {} } };
  }

  // ---- Measuring the delay ----

  const CLAPS = 8, APART = 0.75; // seconds between two clicks
  async function measure() {
    if (mode === "timing") return stopMeasure("");
    if (mode === "unheard") dropLost();
    if (mode) return Editor.message("Keep or discard your take first. Then you can measure the delay.");
    mode = "opening"; Editor.message("");
    try {
      const input = await open();
      const level = [], size = Math.round(context.sampleRate / 200);
      let first = null, peak = 0, count = 0;
      now = { clicks: [], sounding: [], level };
      await capture(input, (piece, at) => {
        if (first === null) first = now.first = at;
        for (const x of piece) { peak = Math.max(peak, Math.abs(x)); if (++count === size) { level.push(peak); peak = count = 0; } }
      });
      const begin = context.currentTime + 0.4;
      now.clicks = Array.from({ length: CLAPS + 2 }, (_, k) => begin + k * APART);
      now.clicks.forEach((t, k) => click(t, k < 2));
      if (input.begin) input.begin(begin);
      mode = "timing"; show();
      const mine = now;
      timer = setInterval(() => {
        if (now !== mine) return;
        const k = now.clicks.findLastIndex(t => t <= context.currentTime);
        el("take").querySelectorAll(".beats i").forEach((d, i) => d.classList.toggle("on", i <= k - 2));
        if (context.currentTime > now.clicks[CLAPS + 1] + 0.7) measured(mine, first, size / context.sampleRate);
      }, 50);
    } catch (e) { stopMeasure(TROUBLE[e.name] || "Ravel couldn't start the microphone. Check that one is connected, then try again."); }
  }
  function measured({ level, clicks }, first, step) {
    const found = Rhythm.delay(Rhythm.claps(level).map(c => ({ at: first + c.at * step, loud: c.loud })), clicks.slice(2));
    if (found === null) return stopMeasure(Math.max(...level) < 0.01 ? "Ravel heard almost nothing. Open Settings and test your microphone, then try again."
      : "Ravel couldn't tell your claps apart. Go somewhere quieter or closer to the microphone, then clap once on each click.");
    keepLate(found - known());
    stopMeasure(`Done. Your microphone is ${Math.max(0, found).toFixed(2)} seconds behind the click, and Ravel now corrects for that. Measure again if you change your headphones or microphone.`);
  }
  function stopMeasure(text) {
    if (now) now.sounding.forEach(t => { try { t.stop(); } catch (e) {} });
    close(); now = null; mode = ""; show(); Editor.message(text);
  }

  // ---- Tapping the beats ----

  let tapping = null;
  // Plays a take and lets the user tap along. Resolves with { notes, beats }, where notes are in ticks as
  // from rhythm.js and beats is { ticks, seconds }, or with null if the user gave up.
  // what: { notes (in seconds), offset, source, sound and rate, or blob }. The first tap is the first beat of the bar at
  // tick "from". Notes before it go into the bars before, so everything may move on by some bars.
  function tapBeats(what, { from = 0, meters = meta ? meta.meters : [[0, 4, 4]], spot = null } = {}) {
    return new Promise(done => {
      const was = mode, first = Math.min(...what.notes.slice(0, 20).map(n => n.start)) - what.offset, taps = [];
      hush(); Sound.stop(); Editor.message("");
      const begin = () => playBack(what, Math.max(0, first - 1.5), () => tapping && tapping.end(true));
      let player = begin();
      mode = "tapping";
      tapping = {
        taps,
        tap() { taps.push(player.now() + what.offset); const dot = el("take").querySelector(".beats"); if (dot) { dot.replaceChildren(words("on", String(taps.length))); } },
        restart() { player.stop(); taps.length = 0; player = begin(); show(); },
        end(well) {
          player.stop(); tapping = null; mode = was; show();
          const found = well && onBeats(what, taps, { from, meters, spot });
          if (!found && well) Editor.message("Ravel needs at least two beats. Tap along with your take, then press Done.");
          done(found || null);
        }
      };
      show();
    });
  }
  // What was heard, written down by the seconds of its beats. Null if there are too few.
  function onBeats(what, taps, { from = 0, meters, spot = null }) {
    const beats = findBeats(what, taps, from, meters);
    if (!beats) return null;
    const r = { ...what, beats, spot, late: 0, perSecond: (beats.ticks[beats.ticks.length - 1] - beats.ticks[0]) / (beats.seconds[beats.seconds.length - 1] - beats.seconds[0]) };
    return { notes: Rhythm.write(what.notes, { ...options(r, what.notes), from }).notes, beats, perSecond: r.perSecond };
  }
  // The beats found in the notes themselves, as from onBeats, with bpm, or null. Free playing may be heard at half or twice
  // its speed, or from another beat on, so the user can always change it.
  function learnBeats(what, { from = 0, meters = meta ? meta.meters : [[0, 4, 4]], spot = null } = {}) {
    const ms = Score.buildMeasures(meters, from + 1), m = ms[ms.length - 1], found = Rhythm.find(what.notes, { thirds: m.beat % 960 !== 0, bar: Math.round((m.end - m.start) / m.beat) });
    return found && paced(what, found.seconds, { from, meters, spot });
  }
  // The same with twice (factor 2) or half (0.5) as many beats.
  const otherSpeed = (what, beats, factor, { from = 0, meters = meta ? meta.meters : [[0, 4, 4]], spot = null } = {}) => paced(what, Rhythm.respeed(beats.seconds, factor), { from, meters, spot });
  function paced(what, seconds, where) {
    const out = onBeats(what, seconds, where), steps = seconds.slice(1).map((t, k) => t - seconds[k]).sort((a, b) => a - b);
    return out && { ...out, bpm: Math.round(60 / steps[steps.length >> 1]) };
  }
  function changeSpeed(factor) {
    const mine = take, found = otherSpeed(mine, mine.beats, factor, { from: mine.spot.t, spot: mine.spot });
    if (!found) return Editor.message("The take is too short to be written any slower.");
    relay(mine, found);
  }
  // Writes a take down again with other beats.
  function relay(mine, found) {
    if (Editor.drafting) Editor.endDraft(false);
    if (!check({ ...mine, beats: found.beats, perSecond: found.perSecond, bpm: found.bpm, late: 0 }, mine.notes, mine)) { mode = "waiting"; show(); }
  }
  function findBeats(what, taps, from, meters) {
    const seconds = Rhythm.tapped(taps, what.notes.map(n => n.start).sort((a, b) => a - b));
    if (!seconds) return null;
    const ticksFrom = (t, count) => {
      const out = [t];
      while (out.length < count) { const ms = Score.buildMeasures(meters, out[out.length - 1] + 1), m = ms[ms.length - 1]; let next = m.start; while (next <= out[out.length - 1]) next += m.beat; out.push(Math.min(next, m.end)); }
      return out;
    };
    // What was played before the first tap needs bars of its own.
    let t = from;
    const before = seconds[0] - what.notes.reduce((a, n) => Math.min(a, n.start), Infinity), beat = seconds[1] - seconds[0];
    if (before > beat / 4) {
      const beats = Math.ceil(before / beat - 0.25), on = ticksFrom(from, beats + 1)[beats], ms = Score.buildMeasures(meters, on + 1), m = ms[ms.length - 1];
      t = on === m.start ? on : m.end;
    }
    return { ticks: ticksFrom(t, seconds.length), seconds };
  }
  function showTaps(box) {
    const dots = words("beats", ""), tap = button("Tap", () => {}, "main", "Space");
    dots.append(words("on", String(tapping.taps.length)));
    tap.onclick = null; tap.addEventListener("pointerdown", e => { e.preventDefault(); tapping.tap(); });
    box.append(words("sign", ""), words("what", "Tap Space on every beat, from the first beat of a bar on"), dots, tap,
      button("Start over", () => tapping.restart()), button("Cancel", () => tapping.end(false), "outlined", "Esc"), button("Done", () => tapping.end(true), "outlined", "Enter"));
  }
  async function tapTake() {
    const mine = take, found = await tapBeats(mine, { from: mine.spot ? mine.spot.t : 0, spot: mine.spot });
    if (!found || take !== mine) return;
    relay(mine, found);
  }

  function dropTake() { hush(); take = null; closeAsk(); }
  function leave(add) { dropTake(); mode = ""; Editor.endDraft(add); show(); }
  const keep = () => leave(true);
  const written = () => take.raw || (Editor.drafting ? Editor.drafted() : []); // none as long as a free take has no beats
  // To the board of ideas instead of the score, with its sound. It only leaves the score once it is safe there.
  async function keepAsIdea() { const kept = take, idea = await Ideas.keepTake(written(), kept); if (idea && take === kept) discard(); }
  const discard = () => leave(false);
  const backTo = spot => { Editor._state.caret = { voice: spot.voice, t: spot.t }; Editor._state.layer = spot.layer; };
  function again() {
    const { spot } = take;
    discard();
    if (spot) backTo(spot);
    start({ board: !spot });
  }
  const cancel = () => fail("");

  function toggle(at = null) {
    if (mode === "recording") return stop();
    if (mode === "checking" || mode === "waiting") return Editor.message("Keep or discard your take first, or choose Again.");
    if (mode && mode !== "unheard") return;
    start({ at });
  }

  // While recording, the keyboard only stops it: a hand may rest there.
  addEventListener("keydown", e => {
    if (mode === "tapping" && !e.metaKey && !e.ctrlKey) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.key === "Escape") tapping.end(false); else if (e.key === "Enter") tapping.end(true); else if (!e.repeat) tapping.tap();
      return;
    }
    if (mode === "timing" && e.key === "Escape") { e.stopImmediatePropagation(); return stopMeasure(""); }
    if (mode === "finishing" && e.key === "Escape") { e.stopImmediatePropagation(); return cancel(); }
    if (mode !== "recording" || e.metaKey || e.ctrlKey) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.key === "Escape") cancel(); else if (/^[ mM]$|^Enter$/.test(e.key)) stop();
  }, true);
  document.addEventListener("drawn", marks);

  // What the small arrow in the name of the Record group opens.
  const pane = document.createElement("div"), opener = document.createElement("button");
  pane.id = "recording"; pane.popover = "auto"; pane.setAttribute("role", "dialog"); pane.setAttribute("aria-label", "Recording settings");
  pane.innerHTML = `<label title="The same choice as in Settings">Microphone <select id="recordmic"></select></label>
    <label title="What you record">Record <select id="ear"><option value="voice">Voice</option><option value="piano">Piano</option></select></label>
    <label title="Whether Ravel gives the beat. Without one, you tap the beats afterwards.">Time <select id="click"><option value="on">With a click</option><option value="count">Count-in only</option><option value="free">Free</option></select></label>
    <label title="How fast the click is, compared with the score">Speed <select id="clickspeed"><option value="1">As written</option><option value="0.75">Three quarters</option><option value="0.5">Half</option></select></label>
    <div><button type="button" id="delay" class="outlined" title="If your notes come out late, clap along with a click once, and Ravel corrects for the delay">Fix delay…</button>
    <button type="button" id="recordmore" class="outlined" title="Choose the sound output, or test your microphone">Sound output…</button></div>`;
  opener.type = "button"; opener.id = "recordsettings"; opener.className = "title"; opener.title = "Recording settings"; opener.setAttribute("aria-label", "Recording settings");
  opener.innerHTML = `Record<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1 6.500V1h5.500M4.200 4.200l4.300 4.300M8.500 5v3.500H5"/></svg>`;
  const home = el("b-listen").closest(".group");
  home.querySelector(".title").replaceWith(opener); document.body.append(pane);
  opener.popoverTargetElement = pane;
  pane.addEventListener("beforetoggle", e => {
    if (e.newState !== "open") return;
    const r = home.getBoundingClientRect();
    pane.style.left = Math.max(8, Math.min(innerWidth - 324, r.left)) + "px"; pane.style.top = r.bottom + 6 + "px";
  });
  for (const [id, name] of [["ear", "ear"], ["click", "time"]]) { // belongs to the person, not to the piece
    const box = el(id);
    if ([...box.options].some(o => o.value === localStorage[name])) box.value = localStorage[name];
    box.addEventListener("change", () => { localStorage[name] = box.value; fits(); });
  }
  function fits() {
    const time = el("click").value;
    el("clickspeed").disabled = time === "free";
    el("b-listen").title = `Record ${chosen() === "piano" ? "the piano" : "your voice"}, ${{ on: "with a click", count: "after a count-in", free: "freely, without a click" }[time]} (M)`;
  }
  fits();
  Devices.offer(el("recordmic"));
  el("recordmore").onclick = () => { pane.hidePopover(); Devices.open(); };
  el("delay").onclick = () => { pane.hidePopover(); el("delay").blur(); measure(); };

  return { look, toggle, start, stop, check, tapBeats, onBeats, learnBeats, otherSpeed, heard: msg => hears && hears(msg), measure, trouble: e => TROUBLE[e.name] || "Ravel couldn't start the microphone. Check that one is connected, then try again.", source: null, get mode() { return mode; }, get playing() { return playing; }, get take() { return take; } };
})();
