// Plays notes by itself, without the host, on a sampled grand piano.
const Sound = (() => {
  let context = null, playing = null;

  // notes as in editor.js; bpm is quarters a minute. "ended" is called when it is over or stopped.
  // The answer tells how many ticks have been played, and "begun" when the first sound is on its way,
  // as the piano notes have to be read first.
  function play(notes, bpm, ended = () => {}) {
    stop(); wake();
    const out = context.createGain(), ticks = 60 / (bpm || 90) / 960, list = [...notes].sort((a, b) => a[0] - b[0]);
    const loudness = n => n[6] ?? 0.5, get = n => sample(layerOf(loudness(n)), keyOf(n[2]));
    out.gain.value = 0.7 / Math.sqrt(Math.max(1, most(notes)));
    out.connect(Devices.out(context));
    let start = null, next = 0, timer = 0, over = false;
    // A few seconds at a time, as thousands of notes at once would stutter. Those after them are read meanwhile.
    const feed = () => {
      const now = context.currentTime;
      for (let k = next; k < list.length && start + list[k][0] * ticks < now + 8; k++) {
        const n = list[k], a = start + n[0] * ticks, ready = get(n);
        if (a >= now + 3) { ready.catch(() => {}); continue; }
        next = k + 1;
        ready.then(s => { if (!over) strike(out, s, n[2], a, start + n[1] * ticks, 10 ** ((loudness(n) - 0.5) * LOUDER / 20)); }, lost);
      }
    };
    begin(() => { over = true; clearInterval(timer); out.gain.setTargetAtTime(0, context.currentTime, 0.015); setTimeout(() => out.disconnect(), 150); }, null, () => { clearInterval(timer); wake(); ended(); });
    const mine = playing, finish = () => { if (playing === mine) { playing = null; mine.ended(); } };
    const begun = Promise.all(list.filter(n => n[0] * ticks < 1).map(get)).then(() => {
      if (playing !== mine) return;
      start = context.currentTime + 0.06;
      feed(); timer = setInterval(feed, 500);
      mine.timer = setTimeout(finish, (0.31 + list.reduce((a, n) => Math.max(a, n[1]), 0) * ticks) * 1000);
    }).catch(e => { lost(e); finish(); });
    return { begun, now: () => start === null ? 0 : Math.max(0, context.currentTime - (context.outputLatency || 0) - start) / ticks };
  }

  // Plays a recording, given as a Blob. The browser reads it on the way, as half an hour would fill the memory at once.
  // It begins "from" seconds on, and "place" says where it is.
  async function playFile(blob, ended = () => {}, from = 0) {
    stop();
    const url = URL.createObjectURL(blob), player = Devices.player(url), done = () => { URL.revokeObjectURL(url); ended(); };
    begin(() => player.pause(), null, done);
    const mine = playing; mine.player = player;
    if (from) player.currentTime = from;
    player.onended = () => { if (playing === mine) stop(); };
    try { await player.play(); } catch (e) { if (playing === mine) { playing = null; URL.revokeObjectURL(url); throw e; } }
  }

  function begin(hush, ms, ended) {
    const mine = playing = { hush, ended, timer: ms === null ? 0 : setTimeout(() => { if (playing === mine) { playing = null; ended(); } }, ms) };
  }
  function stop() {
    if (!playing) return;
    const was = playing;
    playing = null; clearTimeout(was.timer); was.hush(); was.ended();
  }

  // A short piano note, or several at once, to hear what is being written. Each one cuts the last off,
  // and none sounds while something else plays here.
  let last = null, taps = 0, idle = 0;
  async function tap(pitches) {
    if (playing || !pitches.length) return;
    const mine = ++taps, asked = performance.now();
    wake();
    let notes;
    try { notes = await Promise.all(pitches.map(p => short(keyOf(p)))); } catch (e) { return lost(e); }
    if (mine !== taps || playing || performance.now() - asked > 700) return; // too late to belong to the note
    const now = context.currentTime, out = context.createGain();
    if (last) last.gain.setTargetAtTime(0, now, 0.025);
    last = out; out.gain.value = 0.8 / Math.sqrt(pitches.length);
    out.connect(Devices.out(context));
    pitches.forEach((p, i) => strike(out, notes[i], p, now, now + 1.2, 1, 0.35));
    setTimeout(() => out.disconnect(), 6000);
  }
  // Gets the piano ready, so that the first note isn't late. The middle of the keyboard comes first.
  async function warm() {
    wake();
    try { for (const k of Array.from({ length: KEYS }, (_, k) => k).sort((a, b) => Math.abs(a - 14) - Math.abs(b - 14))) await short(k); } catch (e) { lost(e); }
  }
  function wake() {
    context = context || new AudioContext();
    context.resume();
    // An open sound output can keep a computer awake.
    clearTimeout(idle); idle = setTimeout(() => { if (!playing) context.suspend(); }, 20000);
  }

  // ---- The piano: piano.pack, described in scripts/piano-samples.py ----

  // KEYS notes a minor third apart from A0, each at several loudnesses. LAYERS: where the next one begins, from 0 to 1.
  // LOUDER: how many dB lie between 0 and 1.
  const KEYS = 30, LAYERS = [0.35, 0.54, 0.79], LOUDER = 20, MIDDLE = 1;
  const keyOf = pitch => Math.max(0, Math.min(KEYS - 1, Math.round((pitch - 21) / 3))), layerOf = loud => LAYERS.filter(x => loud >= x).length;
  const lost = e => console.warn("The piano could not be loaded", e);

  let pack = null;
  function files() {
    return pack = pack || fetch("/piano.pack").then(r => r.arrayBuffer()).then(all => {
      const head = new DataView(all).getUint32(0, true), { sizes } = JSON.parse(new TextDecoder().decode(new Uint8Array(all, 4, head)));
      let at = 4 + head;
      return sizes.map(size => all.slice(at, at += size));
    }).catch(e => { pack = null; throw e; });
  }
  // A sound takes 0.4 MB a second once it is read, so only those used last are kept, and for writing the beginnings.
  const KEPT = 300, kept = new Map(), shorts = []; // KEPT: seconds
  function sample(layer, k) {
    const id = layer * KEYS + k, s = kept.get(id) || { ready: read(id).then(x => { s.seconds = x.sound.duration; return x; }, e => { kept.delete(id); throw e; }), seconds: 0 };
    kept.delete(id); kept.set(id, s); // now the last one used
    let sum = 0;
    for (const x of kept.values()) sum += x.seconds;
    for (const [i, x] of kept) { if (sum <= KEPT) break; if (x.seconds) { sum -= x.seconds; kept.delete(i); } }
    return s.ready;
  }
  function short(k) {
    return shorts[k] = shorts[k] || read(MIDDLE * KEYS + k).then(({ sound, from }) => {
      const size = Math.min(sound.length, Math.round(3.5 * sound.sampleRate)), cut = context.createBuffer(sound.numberOfChannels, size, sound.sampleRate);
      for (let c = 0; c < sound.numberOfChannels; c++) cut.copyToChannel(sound.getChannelData(c).subarray(0, size), c);
      return { sound: cut, from };
    }).catch(e => { shorts[k] = null; throw e; });
  }
  // "from" is where the note begins. MP3 puts some silence before it, and how much depends on the browser.
  async function read(id) {
    const sound = await context.decodeAudioData((await files())[id].slice(0)), data = sound.getChannelData(0), end = Math.min(data.length, sound.sampleRate / 2);
    let top = 0, i = 0;
    for (let j = 0; j < end; j++) top = Math.max(top, Math.abs(data[j]));
    while (i < end && Math.abs(data[i]) < 0.04 * top) i++;
    return { sound, from: Math.max(0, i / sound.sampleRate - 0.003) };
  }
  // Sounds a note from a to b, in seconds of the context. The dampers take "fade" to quiet a string; the highest have none.
  function strike(out, { sound, from }, pitch, a, b, loud, fade = pitch < 48 ? 0.12 : 0.07) {
    const tone = context.createBufferSource(), gain = context.createGain();
    a = Math.max(a, context.currentTime); b = Math.max(b, a + 0.06);
    tone.buffer = sound; tone.playbackRate.value = 2 ** ((pitch - 21 - 3 * keyOf(pitch)) / 12);
    gain.gain.setValueAtTime(0, a); gain.gain.linearRampToValueAtTime(loud, a + 0.002);
    tone.connect(gain).connect(out); tone.start(a, from);
    if (pitch < 90) { gain.gain.setTargetAtTime(0, b, fade); tone.stop(b + 8 * fade); }
  }

  // How many notes sound at once.
  function most(notes) {
    let now = 0, top = 0;
    for (const [, d] of notes.flatMap(n => [[n[0], 1], [n[1], -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1])) top = Math.max(top, now += d);
    return top;
  }
  return { get place() { return playing && playing.player ? playing.player.currentTime : null; }, play, playFile, tap, warm, stop, get on() { return !!playing; } };
})();
