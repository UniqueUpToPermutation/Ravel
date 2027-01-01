// Nothing written beside the notes may touch them, or each other.
onunhandledrejection = e => log("JSERR " + (e.reason.stack || e.reason));
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1]); await sleep(300);
  let seed = 7; const R = () => (seed = seed * 16807 % 2147483647) / 2147483647, any = l => l[Math.floor(R() * l.length)];
  const ARTS = [[], [], ["accent"], ["staccato"], ["staccato", "accent"], ["tenuto"], ["tenuto", "accent"], ["slur"]];
  // Chords of up to `most` notes in assorted rhythms, as for a wind section.
  const part = (most, low) => { const N = []; for (let t = 0; t < 24 * 3840;) { const len = any([240, 240, 480, 480, 960, 1920]), arts = any(ARTS), d = R() < .3 ? any([.2, .5, .7, .9]) : .6, top = low + 12 + Math.floor(R() * 9);
    if (R() < .85) for (let k = 0, p = top; k < 1 + Math.floor(R() * most); k++, p -= 3 + Math.floor(R() * 4)) N.push([t, t + len, p, "", arts, 1, d, null, null, null]); t += len; } return N; };
  const count = () => {
    const box = e => { const r = e.getBoundingClientRect(); return { l: r.left + .5, r: r.right - .5, t: r.top + .5, b: r.bottom - .5 }; }, all = (q, kind) => [...document.querySelectorAll("#paper " + q)].map(e => ({ kind, e, g: e.closest(".abcjs-note"), ...box(e) }));
    const marks = [...all('[data-name="scripts.staccato"], #paper [data-name="scripts.tenuto"], #paper [data-name="scripts.sforzato"]', "mark"), ...all(".abcjs-dynamics", "dynamic"), ...all(".abcjs-annotation", "words")];
    const things = [...marks, ...all(".abcjs-notehead", "head"), ...all(".abcjs-stem", "stem"), ...all(".abcjs-beam-elem", "beam"), ...all(".abcjs-rest", "rest")].sort((a, b) => a.l - b.l), hit = {};
    for (const m of marks) for (const x of things) { if (x.l > m.r) break; if (x.e === m.e || x.r < m.l || x.t > m.b || x.b < m.t) continue;
      if (x.kind === "beam") { // slanted, so its box says little
        const back = x.e.getScreenCTM().inverse(), inside = (px, py) => x.e.isPointInFill(new DOMPoint(px, py).matrixTransform(back));
        let touch = false; for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) touch = touch || inside(m.l + (m.r - m.l) * i / 6, m.t + (m.b - m.t) * j / 6);
        if (!touch) continue; }
      const key = m.kind + "-" + x.kind; (hit[key] = hit[key] || []).push(m.g ? m.g.getAttribute("class") : ""); if (m.kind === "mark" && x.kind !== "mark") log("    " + [m, x].map(q => q.kind + " " + [q.l, q.r, q.t, q.b].map(Math.round) + " " + (q.e.dataset.name || q.e.textContent || "")).join(" on ")); }
    return marks.length + " signs, " + (Object.keys(hit).map(k => k + " " + hit[k].length).join(", ") || "none touching");
  };
  for (const [a, b, most] of [["Trumpet", "French Horn", 2], ["Clarinet", "French Horn", 4], ["Violin", "Cello", 1]]) {
    meta.tracks[0].name = a; meta.tracks[1].name = b; tracks[0] = part(most, 60); tracks[1] = part(most, b === "Cello" ? 40 : 52);
    for (const look of ["panorama", "pages"]) { $(look).click(); render(); await sleep(150); log([a, b, look].join(" ") + ": " + count()); }
  }
  // Marks are still found where they now are.
  $("panorama").click(); meta.tracks[0].name = "Trumpet"; tracks[0] = part(2, 60); render(); await sleep(150); $("b-edit").click(); await sleep(150);
  const all = Editor._marks().filter(m => m.sign.kind === "mark"), o = () => $("stage").getBoundingClientRect();
  const missed = all.filter(m => { $("stage").dispatchEvent(new MouseEvent("click", { clientX: o().left + (m.box.left + m.box.right) / 2, clientY: o().top + (m.box.top + m.box.bottom) / 2, bubbles: true })); return Editor._state.mark !== m.id; });
  log("marks found: " + (all.length > 20) + ", missed " + missed.length);
  post({ do: "quit" });
});
