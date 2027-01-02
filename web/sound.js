// Plays notes by itself, without the host, with a simple sound like a piano.
const Sound = (() => {
  let context = null, playing = null;

  // notes as in editor.js; bpm is quarters a minute. "ended" is called when it is over or stopped.
  // The answer tells how many ticks have been played.
  function play(notes, bpm, ended = () => {}) {
    stop();
    context = context || new AudioContext();
    context.resume();
    const out = context.createGain(), ticks = 60 / (bpm || 90) / 960, start = context.currentTime + 0.06;
    out.gain.value = 0.22 / Math.sqrt(Math.max(1, most(notes)));
    out.connect(Devices.out(context));
    const list = [...notes].sort((a, b) => a[0] - b[0]), last = start + 0.25 + Math.max(0, ...list.map(n => n[1])) * ticks;
    // A few seconds at a time, as thousands of tones at once would stutter.
    let next = 0;
    const feed = () => { let k = next; while (k < list.length && start + list[k][0] * ticks < context.currentTime + 3) k++; sound(list.slice(next, k)); next = k; };
    const timer = setInterval(feed, 500);
    const sound = some => { for (const [on, off, pitch, , , , loud] of some) {
      const a = start + on * ticks, b = start + off * ticks, f = 440 * 2 ** ((pitch - 69) / 12), peak = 0.35 + 0.65 * (loud ?? 0.5), ring = Math.min(6, 400 / f + 0.6);
      for (const [k, part] of [[1, 1], [2, 0.38], [3, 0.16], [4, 0.07]]) {
        const tone = context.createOscillator(), gain = context.createGain();
        tone.frequency.value = f * k;
        gain.gain.setValueAtTime(0, a);
        gain.gain.linearRampToValueAtTime(peak * part, a + 0.006);
        gain.gain.setTargetAtTime(0, a + 0.006, ring / k);
        gain.gain.setTargetAtTime(0, b, 0.05);
        tone.connect(gain).connect(out);
        tone.start(a); tone.stop(b + 0.4);
      }
    } };
    feed();
    begin(() => { clearInterval(timer); out.gain.setTargetAtTime(0, context.currentTime, 0.015); setTimeout(() => out.disconnect(), 150); }, (last - context.currentTime) * 1000, () => { clearInterval(timer); ended(); });
    return { now: () => Math.max(0, context.currentTime - (context.outputLatency || 0) - start) / ticks };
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
  let piano = null, last = null, taps = 0, idle = 0;
  async function tap(pitches) {
    if (playing || !pitches.length) return;
    const mine = ++taps, asked = performance.now();
    wake();
    let notes;
    try { notes = await ready(); } catch (e) { piano = null; return console.warn("The piano could not be loaded", e); }
    if (mine !== taps || playing || performance.now() - asked > 700) return; // too late to belong to the note
    const now = context.currentTime, out = context.createGain();
    if (last) last.gain.setTargetAtTime(0, now, 0.025);
    last = out; out.gain.value = 0.6 / Math.sqrt(pitches.length);
    out.connect(Devices.out(context));
    for (const p of pitches) {
      const k = Math.max(0, Math.min(29, Math.round((p - 21) / 3))), tone = context.createBufferSource();
      tone.buffer = notes.sound; tone.playbackRate.value = 2 ** ((p - 21 - 3 * k) / 12);
      tone.connect(out); tone.start(now, notes.starts[k], 1.6);
    }
    setTimeout(() => out.disconnect(), 6000);
  }
  // Gets the piano ready, so that the first note isn't late.
  function warm() { wake(); ready().catch(() => piano = null); }
  function wake() {
    context = context || new AudioContext();
    context.resume();
    // An open sound output can keep a computer awake.
    clearTimeout(idle); idle = setTimeout(() => { if (!playing) context.suspend(); }, 20000);
  }
  // piano.mp3 has a note every 1.8 seconds, a minor third apart from A0 up. Decoding may shift them
  // a little, so each start is looked for.
  function ready() {
    return piano = piano || fetch("/piano.mp3").then(r => r.arrayBuffer()).then(b => context.decodeAudioData(b)).then(sound => {
      const data = sound.getChannelData(0), rate = sound.sampleRate;
      return { sound, starts: Array.from({ length: 30 }, (_, k) => {
        let i = Math.floor(k * 1.8 * rate) + Math.floor(0.03 * rate);
        while (i < data.length - 1 && Math.abs(data[i]) < 0.006) i++;
        return Math.max(0, i / rate - 0.002);
      }) };
    });
  }

  // How many notes sound at once.
  function most(notes) {
    let now = 0, top = 0;
    for (const [, d] of notes.flatMap(n => [[n[0], 1], [n[1], -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1])) top = Math.max(top, now += d);
    return top;
  }
  return { get place() { return playing && playing.player ? playing.player.currentTime : null; }, play, playFile, tap, warm, stop, get on() { return !!playing; } };
})();
