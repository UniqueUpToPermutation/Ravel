// The pictures in README.md, taken by tests/run.sh --readme. The music was made up for them.
addEventListener("load", async () => {
  await until(() => view && tracks[0] && tracks[1]); await sleep(300);
  const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  // "A5:2(" is a half note A tied by a slur to the next; "-:1" a rest; "D4+A4:4" a chord.
  // After the length: ( slur, . staccato, > accent, _ tenuto, ~ trill, p pizzicato.
  const SIGNS = { "(": "slur", ".": "staccato", ">": "accent", "_": "tenuto", "~": "trill-major", p: "pizzicato" };
  const part = (text, loud) => {
    let t = 0; const notes = [];
    for (const word of text.split(/[\s|]+/).filter(Boolean)) {
      const [, names, beats, signs] = /^([^:]+):([\d.]*\d)(.*)$/.exec(word), on = t; t += beats * 960;
      if (names !== "-") for (const n of names.split("+")) { const [, l, a, o] = /^([A-G])(#|b)?(\d)$/.exec(n);
        notes.push([on, t, STEP[l] + (a === "#" ? 1 : a ? -1 : 0) + 12 * (+o + 1), "", [...signs].map(s => SIGNS[s]), 1, loud(on / 3840), null, null, null]); }
    }
    return notes.sort((a, b) => a[0] - b[0] || b[2] - a[2]);
  };
  // Quiet, a crescendo through bars 3 and 4, then loud, and away again at the end.
  const arc = (low, high) => b => b < 2 ? low : b < 4 ? low + (high - low) * (b - 2) / 2 : b < 7 ? high : low;
  const SCORE = [
    ["Flute", arc(.3, .625), "A5:2( F#5:1( G5:.5( A5:.5 | B5:1.5( A5:.5( F#5:2 | G5:1( B5:1( D6:1.5( C#6:.5 | C#6:1( B5:1( A5:2 | F#5:.5( G5:.5( A5:1 D6:2~ | E6:1( D6:.5( C#6:.5 B5:1_ G5:1_ | A5:1.5( G5:.5 F#5:.5. E5:.5. G5:1> | F#5:4"],
    ["Clarinet", arc(.2, .5), "F#4:.5. A4:.5. D5:.5. A4:.5. F#4:.5. A4:.5. D5:.5. A4:.5. | F#4:.5. B4:.5. D5:.5. B4:.5. F#4:.5. B4:.5. D5:.5. B4:.5. | G4:.5. B4:.5. D5:.5. B4:.5. G4:.5. B4:.5. E5:.5. B4:.5. | A4:.5. C#5:.5. E5:.5. C#5:.5. A4:1( G4:1 | F#4:1> A4:1 D5:2 | G4:.5( A4:.5( B4:1 D5:2 | C#5:2( E5:2 | D5:4"],
    ["French Horn", arc(.3, .625), "-:4 | F#4:2( E4:1( F#4:1 | G4:3( A4:1 | A4:2 C#5:2 | D5:2 A4:1( F#4:1 | G4:2 B4:2 | A4:3( G4:1 | F#4:4", "-:4 | D4:4 | B3:4 | C#4:4 | F#4:2 F#4:1 D4:1 | D4:4 | E4:2 C#4:2 | D4:4"],
    ["Violin", arc(.3, .775), "D5:3( E5:1 | F#5:2 D5:2 | B4:1( D5:1 G5:2 | E5:1( C#5:1 A4:.25 B4:.25 C#5:.25 D5:.25 E5:.25 F#5:.25 G5:.25 G#5:.25 | A5:1.5( F#5:.5 D5:1_ F#5:1_ | G5:1( A5:1( B5:2 | A5:1( G5:1 E5:1. C#5:1. | D5:4"],
    ["Violin 2", arc(.3, .775), "A4:2 A4:2 | B4:4 | G4:2 B4:2 | A4:2 E4:2 | F#4:.5 A4:.5 F#4:.5 A4:.5 F#4:.5 A4:.5 D5:.5 A4:.5 | B4:2 D5:2 | C#5:2 G4:1. G4:1. | F#4:4"],
    ["Cello", arc(.3, .625), "D3:1p F#3:1p A3:1p F#3:1p | B2:1p D3:1p F#3:1p D3:1p | G2:1p B2:1p D3:1p B2:1p | A2:1p C#3:1p E3:2 | D3:2> F#3:2 | G3:3( F#3:1 | E3:2 A2:2 | D3:4"],
  ];
  const load = () => {
    meta.tracks = SCORE.map(([name], i) => ({ ...meta.tracks[0], i, name, settings: null }));
    SCORE.forEach(([, loud, ...lines], i) => tracks[i] = lines.flatMap(l => part(l, loud)).sort((a, b) => a[0] - b[0] || b[2] - a[2]));
    meta.file = $("name").textContent = "Morning Sketch"; $("key").value = "2"; // not as a user would, or the simulator would answer

  };
  const shot = async name => { await sleep(500); post({ do: "picture", file: PICTURE.replace("picture.png", name + ".png") }); await sleep(900); };
  const o = () => $("stage").getBoundingClientRect();
  const click = (x, y, more = {}) => ["mousedown", "mouseup", "click"].forEach(type =>
    $("stage").dispatchEvent(new MouseEvent(type, { clientX: o().left + x, clientY: o().top + y, bubbles: true, cancelable: true, ...more })));
  const staff = voice => Editor._layout().find(e => e.voice === voice).staff;
  const clickBar = (voice, k, more) => { const s = staff(voice); click(s.bars[k - 1] + 4, s.bottom - 2, more); };
  load(); $("part").value = "all"; render(); await sleep(300);

  receive({ t: "pos", at: 2 * 3840 + 1900, playing: true, bpm: 60 });
  await shot("score");
  receive({ t: "pos", at: 0, playing: false, bpm: 60 });
  desk.scrollLeft = around.x;

  const bar = staff(1), x = o().left + bar.bars[1] + 60, y = o().top + bar.bottom - 20;
  $("desk").dispatchEvent(new MouseEvent("mousedown", { button: 2, buttons: 2, clientX: x, clientY: y, bubbles: true }));
  dispatchEvent(new MouseEvent("mouseup", { button: 2, clientX: x, clientY: y }));
  await shot("menu"); closeMenu();

  $("pages").click(); await shot("pages"); $("panorama").click(); await sleep(200);

  $("tab-notate").click(); clickBar(2, 2); clickBar(3, 3, { shiftKey: true });
  desk.scrollLeft = around.x; await shot("select");
  key("Escape"); $("b-edit").click(); await sleep(200);

  $("tab-input").click(); $("b-edit").click(); await sleep(200); key("r");
  const last = staff(3);
  $("stage").dispatchEvent(new MouseEvent("mousemove", { clientX: o().left + last.bars[2] + 24, clientY: o().top + last.bottom, bubbles: true }));
  await shot("roll"); key("r"); $("b-edit").click(); await sleep(200);

  // Four horns, on a staff of their own each pair.
  SCORE[2].push("-:4 | F#3:4 | G3:3( A3:1 | A3:4 | A3:2 A3:2 | B3:2( G3:2 | A3:4 | A3:4", "-:4 | B2:2 F#2:2 | G2:4 | A2:4 | D3:2 D3:2 | G2:4 | A2:4 | D3:4");
  load(); SCORE.forEach((_, i) => { if (i !== 2) delete tracks[i]; }); meta.tracks = [meta.tracks[2]]; tracks = { 0: tracks[2] }; meta.tracks[0].i = 0;
  $("tab-view").click(); render(); await sleep(200); await shot("horns");
  post({ do: "quit" });
});
