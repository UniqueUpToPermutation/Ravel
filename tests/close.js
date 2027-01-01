// node tests/close.js WANT GOT: the same text, except that positions and sizes on
// screen may be 2 pixels off, as macOS and Windows round them differently.
const fs = require("fs"), PIXELS = /\b(x|scrollLeft|svg)=(-?\d+)(?:x(\d+))?/g;
const [want, got] = process.argv.slice(2).map(f => {
  const sizes = [], text = fs.readFileSync(f, "utf8").replace(PIXELS, (_, name, a, b) => { sizes.push(+a, +(b || 0)); return name + "=…"; });
  return { text, sizes };
});
process.exit(want.text === got.text && want.sizes.every((n, i) => Math.abs(n - got.sizes[i]) <= 2) ? 0 : 1);
