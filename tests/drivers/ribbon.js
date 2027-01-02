// Every tab of the ribbon, wide and narrow: nothing in it lies on anything else or outside its group.
addEventListener("load", async () => {
  await until(() => view && tracks[0]);
  for (const width of ["", "700px"]) for (const tab of document.querySelectorAll("[role=tab]")) {
    $("top").style.width = width; tab.click(); await sleep(50);
    const groups = [...$(tab.getAttribute("aria-controls")).querySelectorAll(".group")], bad = [];
    let count = 0;
    for (const g of groups) {
      const box = g.getBoundingClientRect(), all = [...g.querySelectorAll("button, label, .items > select, .title")].filter(e => e.offsetWidth).map(e => ({ name: e.textContent.trim().slice(0, 20), r: e.getBoundingClientRect() }));
      count += all.length - 1;
      all.forEach(({ name, r }, i) => {
        if (r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1) bad.push(name + " sticks out");
        for (const b of all.slice(i + 1)) if (r.left < b.r.right - 1 && b.r.left < r.right - 1 && r.top < b.r.bottom - 1 && b.r.top < r.bottom - 1) bad.push(name + " on " + b.name);
      });
    }
    log(`${tab.textContent}${width && ", narrow"}: ${groups.length} groups, ${count} controls, ${bad.join("; ") || "all apart"}`);
  }
  post({ do: "quit" });
});
