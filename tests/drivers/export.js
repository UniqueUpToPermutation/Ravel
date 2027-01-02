// Export saves all tracks as MusicXML. Here the app is told where (RAVEL_EXPORT), so that no window opens; tests/run.sh then looks at the file.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1]);
  let sent = null, said = null;
  const real = Transport.exportFile, names = text => [...text.matchAll(/<part-name>(.*?)</g)].map(m => m[1]).join(", ");
  Transport.exportFile = (name, text) => { sent = { name, text }; return real(name, text); };
  Transport.answer = (id, ok, text) => said = (ok ? "" : "error: ") + text;
  const click = async () => { sent = null; $("b-export").click(); await until(() => !exporting); log("> Export: " + (sent ? `${sent.name}, ${names(sent.text)}, ${sent.text.split("<measure ").length - 1} bars in all` : "nothing sent") + ` | ${msg()}`); };
  const tool = async () => { said = sent = null; await Claude.answer({ id: 1, tool: "export_score", args: {} }); await until(() => !exporting); log(`> export_score: ${said} | ${sent ? sent.name : "nothing sent"}`); };
  await click();
  $("part").value = "1"; $("part").dispatchEvent(new Event("change")); await sleep(200); await click(); // the other tracks are saved, too
  $("part").value = "all"; $("part").dispatchEvent(new Event("change")); await sleep(200);
  $("b-edit").click(); await sleep(200); await click(); // without the empty bars for writing
  await tool(); $("claude").click(); await tool();

  // What the app may answer, and when there is nothing to save.
  Transport.exportFile = async () => ({ ok: false, canceled: true }); Editor.message("before"); await exportScore(); log("canceled: " + msg());
  Transport.exportFile = async () => ({ ok: false, reason: "The disk is full." }); await exportScore(); log("failed: " + msg());
  Transport.exportFile = async (name, text) => { sent = { name, text }; return { ok: true, name }; };
  const file = meta.file; meta.file = "Op. 1: a/b?.ixp"; await exportScore(); log("a title that can't be a file name: " + sent.name); meta.file = file;
  const all = tracks; tracks = { 0: [], 1: [] }; await exportScore(); log("empty: " + msg());
  tracks = { 0: all[0] }; await exportScore(); log("loading: " + msg()); tracks = all;
  post({ do: "quit" });
});
