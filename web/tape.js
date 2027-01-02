// The strip that shows a recording, with its notes and a line that can be dragged to hear any place. A take
// (listen.js) and the ideas (ideas.js) use the same one. Also reads recordings and plays moments of them.
const Tape = (() => {
  const PEAK = 0.01; // seconds for each value of "peaks"
  const scale = sound => sound instanceof Int16Array ? 1 / 32768 : 1;

  // How loud a recording is, as [0..1] for every hundredth of a second.
  function peaks(sound, rate) {
    const size = Math.round(rate * PEAK), out = new Float32Array(Math.ceil(sound.length / size)), k = scale(sound);
    let top = 1e-4;
    for (let i = 0; i < sound.length; i++) { const at = i / size | 0, v = Math.abs(sound[i]) * k; if (v > out[at]) out[at] = v; if (v > top) top = v; }
    return out.map(v => Math.sqrt(v / top));
  }

  // A recording from a file, as { blob, sound, rate }. WAV files, as Ravel writes them, stay as small as they are.
  async function read(blob) {
    const bytes = await blob.arrayBuffer(), v = new DataView(bytes), word = at => at + 4 <= bytes.byteLength ? String.fromCharCode(...new Uint8Array(bytes, at, 4)) : "";
    if (word(0) === "RIFF") {
      let rate = 0;
      for (let at = 12; at + 8 <= bytes.byteLength; at += 8 + v.getUint32(at + 4, true) + v.getUint32(at + 4, true) % 2) {
        if (word(at) === "fmt " && v.getUint16(at + 8, true) === 1 && v.getUint16(at + 10, true) === 1 && v.getUint16(at + 22, true) === 16) rate = v.getUint32(at + 12, true);
        if (word(at) === "data" && rate) return { blob, rate, sound: new Int16Array(bytes, at + 8, Math.min(v.getUint32(at + 4, true), bytes.byteLength - at - 8) >> 1) };
      }
    }
    const all = await awake().decodeAudioData(bytes);
    return { blob, rate: all.sampleRate, sound: all.getChannelData(0) };
  }

  let context = null, idle = 0;
  function awake() {
    context = context || new AudioContext(); context.resume();
    clearTimeout(idle); idle = setTimeout(() => context.suspend(), 20000); // an open sound output can keep a computer awake
    return context;
  }
  // Sounds a moment of a recording.
  let last = 0;
  function snippet({ sound, rate }, from) {
    const size = Math.round(0.16 * rate), a = Math.max(0, Math.min(sound.length - size, Math.round((from - 0.04) * rate)));
    if (sound.length < size || performance.now() - last < 70) return;
    last = performance.now(); awake();
    const buffer = context.createBuffer(1, size, rate), data = buffer.getChannelData(0), k = scale(sound), play = context.createBufferSource(), gain = context.createGain(), t = context.currentTime;
    for (let i = 0; i < size; i++) data[i] = sound[a + i] * k;
    play.buffer = buffer; play.connect(gain).connect(Devices.out(context));
    gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(1, t + 0.05); gain.gain.setValueAtTime(1, t + 0.1); gain.gain.linearRampToValueAtTime(0, t + 0.16);
    play.onended = () => gain.disconnect(); play.start();
  }

  // The same between two lists that grow together, such as ticks and seconds, also beyond their ends.
  function along(a, b, x) {
    let k = a.findIndex(v => v > x);
    k = Math.max(1, k < 0 ? a.length - 1 : k);
    return b[k - 1] + (x - a[k - 1]) * (b[k] - b[k - 1]) / (a[k] - a[k - 1]);
  }
  const clock = s => { s = Math.max(0, Math.floor(s + 0.001)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };

  // Places are in whatever the owner counts in, seconds or ticks; "seconds" turns them into seconds of the recording.
  //   range() { from, to } or null, at(), seconds(place), loud() from "peaks" or null, notes() [[on, off, pitch]], say(place) for those who can't see it,
  //   step: how far an arrow key goes, grab() and drop() around a drag, move(place), toggle() for Space
  // "lead" comes before the strip. draw() is for when what it shows has changed, and point() for when only the place has.
  function strip({ name, lead = null, range, at, seconds = x => x, loud, notes, say, step, grab, drop, move, toggle }) {
    const element = document.createElement("div"), box = document.createElement("div"), paper = document.createElement("canvas"), needle = document.createElement("i"), time = document.createElement("span"), hint = document.createElement("em");
    element.className = "reel"; box.className = "tape"; time.className = "time"; time.setAttribute("aria-hidden", "true"); hint.textContent = "Drag to hear any place";
    box.tabIndex = 0; box.title = "Drag to hear any place"; box.append(paper, needle);
    if (!localStorage.scrubbed) box.append(hint); // until it was done once
    for (const [k, v] of [["role", "slider"], ["aria-label", name]]) box.setAttribute(k, v);
    if (lead) element.append(lead);
    element.append(box, time);

    function draw() {
      const w = box.clientWidth, h = box.clientHeight, dots = devicePixelRatio || 1, span = range();
      if (!w || !span) return;
      const { from, to } = span, g = paper.getContext("2d"), values = loud();
      paper.width = w * dots; paper.height = h * dots; g.scale(dots, dots); g.fillStyle = getComputedStyle(box).color;
      if (values) {
        g.globalAlpha = 0.25;
        let last = Math.floor(seconds(from) / PEAK);
        for (let x = 0; x < w; x++) {
          const k = Math.max(last + 1, Math.floor(seconds(from + (x + 1) / w * (to - from)) / PEAK));
          let top = 0;
          for (let j = Math.max(0, last); j < k && j < values.length; j++) top = Math.max(top, values[j]);
          g.fillRect(x, h / 2 - top * h * 0.46, 1, Math.max(0.5, top * h * 0.92)); last = k - 1;
        }
      }
      const all = notes(), low = all.reduce((a, n) => Math.min(a, n[2]), 127), high = Math.max(low + 7, all.reduce((a, n) => Math.max(a, n[2]), 0)), x = t => (t - from) / (to - from) * w;
      g.globalAlpha = 1;
      for (const [on, off, pitch] of all) { g.beginPath(); g.roundRect(x(on), h - 8 - (pitch - low) / (high - low) * (h - 15), Math.max(2, x(off) - x(on) - 1), 4, 2); g.fill(); }
      point();
    }
    function point() {
      const span = range();
      if (!span) return;
      const { from, to } = span, now = Math.max(from, Math.min(to, at())), zero = Math.max(0, seconds(from));
      needle.style.left = (now - from) / (to - from) * 100 + "%";
      time.textContent = `${clock(seconds(now) - zero)} / ${clock(seconds(to) - zero)}`;
      for (const [k, v] of [["min", from], ["max", to], ["now", now]]) box.setAttribute("aria-value" + k, Math.round(v));
      box.setAttribute("aria-valuetext", say(now));
    }
    new ResizeObserver(draw).observe(box);

    let held = false;
    const go = place => { const { from, to } = range(); move(Math.max(from, Math.min(to, place))); };
    const drag = e => { const r = box.getBoundingClientRect(), { from, to } = range(); go(from + (e.clientX - r.left) / r.width * (to - from)); };
    box.addEventListener("pointerdown", e => {
      if (e.button || !range()) return;
      e.preventDefault(); e.stopPropagation();
      held = true; hint.remove(); localStorage.scrubbed = "1";
      grab(); box.setPointerCapture(e.pointerId); box.classList.add("held"); drag(e);
    });
    box.addEventListener("pointermove", e => { if (held && range()) drag(e); });
    for (const type of ["pointerup", "pointercancel"]) box.addEventListener(type, () => { if (!held) return; held = false; box.classList.remove("held"); drop(); });
    box.addEventListener("keydown", e => {
      const dir = { ArrowLeft: -1, ArrowRight: 1 }[e.key], span = range();
      if (!span || e.metaKey || e.ctrlKey || e.altKey || !dir && !/^(Home|End| )$/.test(e.key)) return;
      e.preventDefault(); e.stopPropagation();
      if (e.key === " ") toggle();
      else { const to = dir ? at() + dir * step() : e.key === "Home" ? span.from : span.to; grab(); go(to); drop(true); }
      box.focus();
    });
    return { element, box, draw, point };
  }

  return { strip, read, peaks, snippet, along, clock };
})();
