// For CI: shows why checks failed on the pull request itself, so nobody has to dig
// through logs. Reads what tests/run.sh printed (target/simulator/all.txt).
const fs = require("fs"), path = require("path"), root = path.join(__dirname, "../target/simulator");
const read = f => { try { return fs.readFileSync(f, "utf8").trim(); } catch (e) { return ""; } };
const all = read(path.join(root, "all.txt")), failed = all.split("\n").filter(l => !/^ok /.test(l));
const where = { reconnect: "live", reopened: "settings" }, parts = [failed.join("\n") || "No check reported a failure."];
for (const name of new Set(failed.map(l => (/^FAIL ([\w-]+)/.exec(l) || [])[1]).filter(Boolean))) {
  const base = path.join(root, where[name] || name, name), flat = path.join(root, name + ".out");
  const diff = read(base + ".out.diff"), out = read(base + ".out") || read(flat);
  parts.push("== " + name + "\n" + (diff && !/TIMEOUT|JSERR|GAVE UP|panicked/.test(out) ? diff.slice(0, 1500) : out.slice(-1500)));
}
// GitHub shows ten of these per step, each of limited length.
const text = parts.join("\n\n"), escape = s => s.replace(/%/g, "%25").replace(/\r/g, "").replace(/\n/g, "%0A");
for (let i = 0; i < Math.min(10, Math.ceil(text.length / 3500)); i++) console.log("::error title=Failed checks " + (i + 1) + "::" + escape(text.slice(i * 3500, (i + 1) * 3500)));
