addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1] && pos);
  await sleep(300);
  const real = tracks[0], N = [];
  for (let i = 0; i < 64; i++) N.push([i * 960, i * 960 + 960, 60 + i % 12, "", [], 1, null, null, null]);
  tracks[0] = N; render(); await sleep(150);
  const check = (name, ok) => log((ok ? "yes " : "NO  ") + name), open = () => $("menu").matches(":popover-open");
  const mouse = (type, x, y, button, to = desk) => to.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button,
    buttons: type === "mouseup" || type === "click" ? 0 : button === 2 ? 2 : 1, bubbles: true, cancelable: true }));
  const right = (x, y, by = 0) => { mouse("mousedown", x, y, 2); if (by) mouse("mousemove", x + by, y, 2); mouse("mouseup", x + by, y, 2); };
  // Just inside each side of a bar, by the barlines of the top staff.
  const bar = k => {
    const top = Math.min(...Editor._layout().map(e => e.staff.top)), o = $("stage").getBoundingClientRect();
    const staff = Editor._layout().find(e => e.staff.top === top).staff;
    const xs = [...new Set([...document.querySelectorAll("#paper .abcjs-bar")].map(b => b.getBoundingClientRect())
      .filter(r => r.top < o.top + staff.bottom && r.bottom > o.top + staff.top).map(r => Math.round(r.left)))].sort((a, b) => a - b);
    return { left: xs[k - 1] + 5, right: xs[k] - 5, y: o.top + (staff.top + staff.bottom) / 2 };
  };
  for (const layout of ["panorama", "pages"]) {
    $(layout).click(); await sleep(300);
    const b = bar(1), start = view.measures[1].start, next = view.measures[2].start;
    check(layout + ": finds the bar at both ends", [b.left, b.right].every(x => Editor.measureAt(x, b.y).start === start));
    check(layout + ": finds the next bar", Editor.measureAt(b.right + 12, b.y).start === next);
  }
  $("panorama").click(); tracks[0] = real; render(); await sleep(300);
  const b = bar(1), start = view.measures[1].start;
  right(innerWidth - 20, b.y); check("no menu past the end", !open());
  right(b.left, b.y, 60); check("dragging opens no menu", !open());
  desk.scrollLeft = around.x;
  right(b.left, b.y, 2); check("a click opens the menu", open());
  check("and starts no editing", !Editor.on);
  mouse("mousedown", 300, b.y, 0); mouse("mouseup", 300, b.y, 0); mouse("click", 300, b.y, 0);
  check("clicking away only closes it", !open() && !Editor.on);
  right(b.left, b.y); $("playhere").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  check("Escape closes it", !open());
  right(b.left, b.y); $("playhere").click(); check("choosing closes it", !open());
  await settle(); await until(() => pos.playing && pos.at >= start);
  check("plays from the start of the bar", pos.playing && pos.at >= start && pos.at < start + 3840);
  // While playing, it jumps.
  await until(() => pos.at > start + 1200); const later = pos.at;
  desk.scrollLeft = around.x; right(bar(1).left, b.y); $("playhere").click(); await settle(); await sleep(150);
  check("jumps back while playing", pos.playing && pos.at >= start && pos.at < later - 600);
  key(" "); await settle(); await until(() => !pos.playing); await sleep(300); const rest = pos.at;
  key(" "); await settle(); await until(() => pos.playing); check("button says stop", $("b-play").textContent === "Stop"); check("space plays on from the playhead", pos.at >= rest && pos.at < rest + 960);
  key(" "); await settle(); await until(() => !pos.playing);
  check("button says play", $("b-play").textContent === "Play");
  $("b-edit").click(); await sleep(150); pick(960); key(" "); await settle(); await until(() => pos.playing);
  check("even with a note selected", pos.at > rest); key(" "); await settle(); await until(() => !pos.playing);
  key("p"); await settle(); await until(() => pos.playing); check("P plays from the selection", pos.at >= 960 && pos.at < 1920);
  desk.scrollLeft = 0; let asked = null;
  Listen.source = () => { asked = { ...Editor._state.caret }; throw { name: "NotFoundError" }; }; // stands in for the microphone
  right(bar(1).left, b.y); $("recordhere").click(); await until(() => asked && msg());
  check("records from the start of the bar, on the staff clicked", asked.t === start && asked.voice === 0); log(msg()); Editor.message("");
  check("nothing went wrong", msg() === "");
  post({ do: "quit" });
});
