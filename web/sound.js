// Plays notes by itself, without the host, with a simple sound like a piano.
const Sound = (() => {
  let context = null, playing = null;

  // notes as in editor.js; bpm is quarters a minute. "ended" is called when it is over or stopped.
  function play(notes, bpm, ended = () => {}) {
    stop();
    context = context || new AudioContext();
    context.resume();
    const out = context.createGain(), ticks = 60 / (bpm || 90) / 960, start = context.currentTime + 0.06;
    out.gain.value = 0.22 / Math.sqrt(Math.max(1, most(notes)));
    out.connect(context.destination);
    let last = 0;
    for (const [on, off, pitch, , , , loud] of notes) {
      const a = start + on * ticks, b = start + off * ticks, f = 440 * 2 ** ((pitch - 69) / 12), peak = 0.35 + 0.65 * (loud ?? 0.5), ring = Math.min(6, 400 / f + 0.6);
      last = Math.max(last, b + 0.25);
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
    }
    begin(() => { out.gain.setTargetAtTime(0, context.currentTime, 0.015); setTimeout(() => out.disconnect(), 150); }, (last - context.currentTime) * 1000, ended);
  }

  // Plays a recording, given as the bytes of a sound file.
  async function playFile(bytes, ended = () => {}) {
    stop();
    context = context || new AudioContext();
    context.resume();
    const source = context.createBufferSource();
    source.buffer = await context.decodeAudioData(bytes);
    source.connect(context.destination); source.start();
    begin(() => source.stop(), source.buffer.duration * 1000, ended);
  }

  function begin(hush, ms, ended) {
    const mine = playing = { hush, ended, timer: setTimeout(() => { if (playing === mine) { playing = null; ended(); } }, ms) };
  }
  function stop() {
    if (!playing) return;
    const was = playing;
    playing = null; clearTimeout(was.timer); was.hush(); was.ended();
  }

  // How many notes sound at once.
  function most(notes) {
    let now = 0, top = 0;
    for (const [, d] of notes.flatMap(n => [[n[0], 1], [n[1], -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1])) top = Math.max(top, now += d);
    return top;
  }
  return { play, playFile, stop, get on() { return !!playing; } };
})();
