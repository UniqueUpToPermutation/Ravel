// Change this to set up whatever you want to look at, then run tests/run.sh --picture
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1]);
  await sleep(300);
  post({ do: "picture", file: PICTURE });
  await sleep(700);
  post({ do: "quit" });
});
