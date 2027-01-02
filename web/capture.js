// Runs beside the sound: passes on what the microphone hears, in pieces of 2048 samples,
// with the time of the first one on the clock that the click also follows.
registerProcessor("capture", class extends AudioWorkletProcessor {
  constructor() { super(); this.start(); }
  start() { this.held = new Float32Array(2048); this.count = 0; }
  process([input]) {
    if (!input.length) return true;
    if (!this.count) this.at = currentTime;
    const block = new Float32Array(input[0].length);
    for (const channel of input) for (let i = 0; i < block.length; i++) block[i] += channel[i] / input.length;
    this.held.set(block, this.count); this.count += block.length;
    if (this.count >= this.held.length) { this.port.postMessage({ sound: this.held, at: this.at }, [this.held.buffer]); this.start(); }
    return true;
  }
});
