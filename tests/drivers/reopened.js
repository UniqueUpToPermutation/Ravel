// A new window on the same project finds its settings there.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && meta.settings);
  await sleep(300);
  log("key " + view.key + " controls " + [$("key").value, $("grid").value, $("triplets").checked, $("lyrics").checked, $("dynamics").checked].join() +
    " clefs " + view.voices.map(v => v.clef).join());
  post({ do: "quit" });
});
