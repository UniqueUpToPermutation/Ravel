// Stands in for the user's Claude Code in the chat check: takes the same options, speaks the
// same lines and uses Ravel's real helper, but its answers are fixed. They depend on the question.
const { spawn } = require("child_process"), { createInterface } = require("readline");
const option = name => process.argv[process.argv.indexOf(name) + 1];
const safe = process.argv.includes("--no-session-persistence") && option("--tools") === "" && option("--setting-sources") === "" && process.argv.includes("--strict-mcp-config") && option("--allowedTools") === "mcp__ravel";
const out = m => process.stdout.write(JSON.stringify(m) + "\n"), event = e => out({ type: "stream_event", event: e });
const sleep = ms => new Promise(done => setTimeout(done, ms));
const result = (more = {}) => out({ type: "result", subtype: "success", is_error: false, result: "", ...more });
const { command, args, env } = JSON.parse(option("--mcp-config")).mcpServers.ravel;
const helper = spawn(command, args, { stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, ...env } });
const waiting = new Map();
let next = 1, count = 0, slow = false;
createInterface({ input: helper.stdout }).on("line", line => { const m = JSON.parse(line); waiting.get(m.id)?.(m.result); });
const ask = (method, params) => new Promise(done => { const id = next++; waiting.set(id, done); helper.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); });
const ready = ask("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } })
  .then(() => helper.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n'));

async function say(text) {
  event({ type: "content_block_start", content_block: { type: "text", text: "" } });
  for (const piece of text.match(/[^]{1,9}/g)) { event({ type: "content_block_delta", delta: { type: "text_delta", text: piece } }); await sleep(3); }
}

async function answer(question) {
  count++;
  if (question.includes("signed out")) { out({ type: "assistant", error: "authentication_failed", message: {} }); return result({ is_error: true, result: "Not logged in" }); }
  if (question.includes("too much")) return result({ is_error: true, result: "You've hit your limit." });
  if (question.includes("leave")) { process.stderr.write("broken"); return process.exit(1); }
  if (question.includes("old version")) { process.stderr.write("error: unknown option '--no-chrome'"); return process.exit(1); }
  if (question.includes("slowly")) { slow = true; return say("This goes on"); }
  await say("I’ll look.");
  event({ type: "content_block_start", content_block: { type: "tool_use", name: "mcp__ravel__look_at_piece" } });
  await ready;
  const piece = (await ask("tools/call", { name: "look_at_piece", arguments: {} })).content[0].text.split("\n").filter(l => /^(Title|Length)/.test(l)).join(", ");
  await say(`Question ${count}, asked ${safe ? "safely" : "UNSAFELY"}:\n${question}\n\n${piece}. **Bar 2** and bars 1 to 2, not bar 99.\n\n- one *two*\n- <b>three</b>`);
  result();
}

createInterface({ input: process.stdin }).on("line", line => {
  const m = JSON.parse(line);
  if (m.type === "user") answer(m.message.content);
  else if (m.request?.subtype === "interrupt" && slow) { slow = false; say(" too late"); result({ subtype: "error_during_execution", is_error: true }); }
}).on("close", () => { helper.stdin.end(); process.exit(); });
