// Stands in for Claude: starts the helper as Claude's app does and prints what it says.
// Run as: node tests/claude.js <ravel> old|modern. With old it goes through everything together
// with the page (tests/drivers/claude.js); with modern it only tries the newer protocol, without one.
const { spawn } = require("child_process"), { createInterface } = require("readline");
const modern = process.argv[3] === "modern", VERSION = modern ? "2026-07-28" : "2025-11-25";
const helper = spawn(process.argv[2], ["--mcp"], { stdio: ["pipe", "pipe", "inherit"] });
const waiting = new Map();
let next = 1;
createInterface({ input: helper.stdout }).on("line", line => { const m = JSON.parse(line); waiting.get(m.id)?.(m); });
const write = m => helper.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");
// Newer versions say who is asking with every request instead of once at the start.
const _meta = modern ? { "io.modelcontextprotocol/protocolVersion": VERSION, "io.modelcontextprotocol/clientCapabilities": {}, "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" } } : undefined;
const ask = (method, params = {}) => new Promise(done => { const id = next++; waiting.set(id, done); write({ id, method, params: { ...params, _meta } }); });
const sleep = ms => new Promise(done => setTimeout(done, ms));
async function call(name, args = {}) {
  const { result, error } = await ask("tools/call", { name, arguments: args });
  return error ? "refused: " + error.message : (result.isError ? "error: " : "") + result.content[0].text;
}
const show = async (name, args) => console.log(`\n> ${name} ${JSON.stringify(args || {})}\n${(await call(name, args)).replace(/reading \d+/, "reading N")}`);
setTimeout(() => { console.log("TIMEOUT"); helper.kill(); process.exit(1); }, 60000);

(async () => {
  const hello = modern ? await ask("server/discover") : await ask("initialize", { protocolVersion: VERSION, capabilities: {}, clientInfo: { name: "test", version: "1" } });
  console.log(modern ? "versions include " + VERSION + ": " + hello.result.supportedVersions.includes(VERSION) : "version " + hello.result.protocolVersion);
  if (!modern) write({ method: "notifications/initialized" });
  console.log("tools: " + (await ask("tools/list")).result.tools.map(t => t.name + (t.annotations.readOnlyHint ? " (reads)" : " (changes)")).join(", "));
  const until = async (name, good) => { let text; while (!good(text = await call(name))) await sleep(200); return text; };
  if (!modern) await everything(until);
  console.log("\nwith Ravel closed: " + await until("look_at_piece", t => t.includes("isn't open")));
  helper.stdin.end();
  helper.on("exit", code => { console.log("left with " + code); process.exit(); });
})();

async function everything(until) {
  console.log("\nwith the switch off: " + await until("look_at_piece", t => t.includes("switch in Ravel is off")));
  console.log("\nwith it on:\n" + await until("look_at_piece", t => t.startsWith("Title")));
  await show("read_music", { from_bar: 1, to_bar: 2 });
  await show("read_music", { from_bar: 1, to_bar: 1, tracks: [2] });
  await show("read_harmony", { from_bar: 1, to_bar: 9 });
  await show("read_music", { from_bar: 2, to_bar: 1 });
  await show("read_music", { from_bar: 1, to_bar: 1, tracks: [7] });
  await show("write_music", { title: "added two flute notes", bars: [{ track: 2, bar: 1, notes: "1 C5 1 [p]; 3 E5 2 [f]" }] });
  await show("take_back");
  await show("no_such_tool");
  await show("read_music", { from_bar: 99, to_bar: 99 }); // the page closes after this one
}
