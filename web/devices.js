// The microphone and the sound output that the user chose, and the window to choose them.
//
// Both choices belong to this computer. They are kept by name, as a device that is unplugged may come back with
// another id; until then the computer's own choice is used. The web view tells no names until the microphone was used.
// This covers the sounds that Ravel makes: the click, takes, ideas and the notes one writes. The host has settings of its own.
//
// All sound goes to out(context) or through player(url), never straight to context.destination.
const Devices = (() => {
  const el = id => document.getElementById(id), box = el("preferences");
  const CAN = "setSinkId" in HTMLMediaElement.prototype, media = navigator.mediaDevices;
  let inputs = null, outputs = null, trouble = ""; // null as long as the names aren't known
  const contexts = new Map();

  // ---- What there is ----

  async function refresh() {
    let all = [];
    try { all = (await media.enumerateDevices()).filter(d => d.label && !/^(default|communications)$/.test(d.deviceId)); } catch (e) {}
    inputs = all.some(d => d.kind === "audioinput") ? all.filter(d => d.kind === "audioinput") : inputs && all.length ? [] : inputs;
    outputs = inputs ? all.filter(d => d.kind === "audiooutput") : null;
    if (localStorage.output && outputs && !trouble) { const d = named(outputs, localStorage.output); if (d) localStorage.outputId = d.deviceId; }
    await steer(); draw();
  }
  const named = (list, name) => (list || []).find(d => d.label === name);
  // The output in use, or "" for the computer's own. Before the names are known, its last id may still do.
  const sink = () => !CAN || !localStorage.output ? "" : outputs ? (named(outputs, localStorage.output) || { deviceId: "" }).deviceId : localStorage.outputId || "";
  const output = () => sink() && !trouble ? localStorage.output : "";

  // ---- The microphone ----

  // What makes speech clearer on a call spoils singing.
  const PLAIN = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
  async function microphone() {
    if (!media) throw { name: "missing" };
    if (!inputs) await refresh();
    const own = named(inputs, localStorage.microphone);
    let stream = await media.getUserMedia({ audio: own ? { ...PLAIN, deviceId: { exact: own.deviceId } } : PLAIN });
    if (!inputs || !outputs) {
      await refresh(); // the names are only known from now on, and the chosen microphone may be another one
      const now = named(inputs, localStorage.microphone);
      if (now && stream.getAudioTracks()[0].label !== now.label) {
        stream.getTracks().forEach(t => t.stop());
        stream = await media.getUserMedia({ audio: { ...PLAIN, deviceId: { exact: now.deviceId } } });
      }
    }
    return stream;
  }

  // ---- The output ----

  function out(context) {
    if (!contexts.has(context)) {
      const gain = context.createGain();
      gain.connect(context.destination);
      contexts.set(context, { gain, id: "", stream: null, player: null });
      steer();
      context.addEventListener("statechange", () => { const { player } = contexts.get(context); if (player) context.state === "running" ? player.play().catch(() => {}) : player.pause(); });
    }
    return contexts.get(context).gain;
  }
  // Leads every context to the chosen output. WebKit can only do that for a player, so there the sound takes a way round through one.
  async function steer() {
    const id = sink(); let wrong = "";
    for (const [context, c] of contexts) {
      if (c.id === id) continue;
      try {
        if (context.setSinkId) await context.setSinkId(id);
        else if (id) {
          c.stream = c.stream || context.createMediaStreamDestination(); c.player = c.player || new Audio();
          c.player.srcObject = c.stream.stream;
          await c.player.setSinkId(id);
          if (context.state === "running") await c.player.play();
          c.gain.disconnect(); c.gain.connect(c.stream);
        } else direct(context, c);
        c.id = id;
      } catch (e) { wrong = e.name || "Error"; if (!context.setSinkId) direct(context, c); c.id = ""; }
    }
    if (wrong && !trouble) for (const type of ["pointerdown", "keydown"]) addEventListener(type, again, { capture: true, once: true }); // it may only work at a click
    trouble = wrong;
  }
  function direct(context, c) { c.gain.disconnect(); c.gain.connect(context.destination); if (c.player) { c.player.pause(); c.player = null; } }
  async function again() { for (const type of ["pointerdown", "keydown"]) removeEventListener(type, again, { capture: true }); trouble = ""; await steer(); draw(); }
  function player(url) { const p = new Audio(url), id = sink(); if (id) p.setSinkId(id).catch(() => {}); return p; }

  function chooseOutput(name) {
    localStorage.output = name; localStorage.outputId = (named(outputs, name) || { deviceId: "" }).deviceId; trouble = "";
    return steer().then(draw);
  }

  // ---- The window ----

  let testing = null, problem = "", turn = 0;
  const NOTHING = "Computer's choice";
  const poor = name => /airpods|bluetooth|\bbuds|beats|hands-?free/i.test(name);

  function open() {
    if (box.open || document.querySelector("dialog[open]")) return;
    if (/^(opening|recording|finishing|timing|tapping)$/.test(Listen.mode)) return Editor.message("Stop the recording first. Then you can open the settings.");
    problem = ""; refresh(); draw(); box.showModal();
  }
  function fill(select, list, chosen) {
    const names = [...new Set((list || []).map(d => d.label))], item = (value, text) => Object.assign(document.createElement("option"), { value, textContent: text });
    if (chosen && !names.includes(chosen)) names.push(chosen);
    select.replaceChildren(item("", NOTHING), ...names.map(n => item(n, !list || named(list, n) ? n : `${n} (not connected)`)));
    select.value = chosen || "";
  }
  // The Record group's menu (listen.js) has the microphone too. Names that aren't known yet can be asked for there.
  const FIND = "\n";
  let short = null;
  function offer(select) { short = select; short.onchange = chooseShort; drawShort(); }
  function drawShort() {
    if (!short) return;
    fill(short, inputs, localStorage.microphone);
    if (!inputs) short.append(new Option("Show my microphones…", FIND));
  }
  async function chooseShort() {
    const name = short.value;
    if (name !== FIND) { localStorage.microphone = name; return draw(); }
    drawShort();
    try { (await microphone()).getTracks().forEach(t => t.stop()); } catch (e) { Editor.message(Listen.trouble(e)); }
    draw();
  }
  function draw() {
    if (!el("microphone")) return;
    drawShort();
    fill(el("microphone"), inputs, localStorage.microphone); fill(el("output"), outputs, localStorage.output);
    const blind = !CAN || outputs && !outputs.length;
    el("output").disabled = blind;
    el("testmic").textContent = testing ? "Stop" : "Test"; el("testmic").setAttribute("aria-pressed", String(!!testing));
    el("testlevel").hidden = !testing;
    const mic = testing && testing.name || localStorage.microphone || "";
    el("micnote").textContent = problem || (!inputs && !testing ? "Press Test once to see the names of your devices. Your computer may ask you to allow the microphone."
      : poor(mic) ? "Wireless headphones can swallow held notes, as their microphones are made for speech. Your computer's own microphone is better, and you can still listen with the headphones."
      : testing ? `Listening to ${testing.name || "your microphone"}. Sing or play, and the bar should move.` : "");
    el("micnote").classList.toggle("problem", !!problem);
    el("outnote").textContent = blind && inputs ? "This computer doesn't let Ravel choose the output. Choose it in the computer's sound settings instead."
      : trouble ? "Ravel couldn't use this output, so it plays on the computer's own. Choose another one, or try again."
      : "For the click, your takes, ideas and the notes you write. The score itself is played by Instrument X, which has audio settings of its own.";
  }
  async function test() {
    if (testing) return endTest();
    const mine = ++turn; problem = "";
    let stream = null;
    try { stream = await microphone(); } catch (e) { problem = Listen.trouble(e); return draw(); }
    if (mine !== turn || !box.open) return stream.getTracks().forEach(t => t.stop());
    const context = new AudioContext(), look = context.createAnalyser(), data = new Float32Array(1024);
    look.fftSize = 1024; context.createMediaStreamSource(stream).connect(look); context.resume();
    testing = { name: stream.getAudioTracks()[0].label, stream, context, timer: setInterval(() => {
      look.getFloatTimeDomainData(data);
      const loud = Math.sqrt(data.reduce((s, x) => s + x * x, 0) / data.length);
      el("testlevel").firstChild.style.width = Math.max(0, Math.min(100, 100 + 100 * Math.log10(loud + 1e-6) / 2.5)) + "%";
    }, 50) };
    draw();
  }
  function endTest() {
    turn++;
    if (testing) { clearInterval(testing.timer); testing.stream.getTracks().forEach(t => t.stop()); testing.context.close(); testing = null; }
    draw();
  }

  box.innerHTML = `<h2 id="preferencestitle">Settings</h2><div class="rows">
    <label for="microphone">Microphone</label><div><select id="microphone"></select><button type="button" id="testmic" class="outlined">Test</button></div>
    <div class="note"><div id="testlevel" class="level" hidden><i></i></div><p id="micnote" aria-live="polite"></p></div>
    <label for="output">Sound output</label><div><select id="output"></select><button type="button" id="testout" class="outlined">Play a note</button></div>
    <div class="note"><p id="outnote" aria-live="polite"></p></div>
    <span>Delay</span><div><button type="button" id="testdelay" class="outlined">Fix delay…</button></div>
    <div class="note"><p>Clap along with a click once after you choose another microphone or output, and your notes land on the beat.</p></div>
    </div><footer><button type="button" class="main">Done</button></footer>`;
  el("microphone").onchange = async () => { localStorage.microphone = el("microphone").value; problem = ""; if (testing) { endTest(); await test(); } else draw(); };
  el("output").onchange = () => chooseOutput(el("output").value);
  el("testmic").onclick = test;
  el("testout").onclick = () => { endTest(); Sound.tap([60, 64, 67]); };
  el("testdelay").onclick = () => { box.close(); Listen.measure(); };
  box.querySelector(".main").onclick = () => box.close();
  box.addEventListener("close", endTest);
  el("b-settings").onclick = open;
  addEventListener("keydown", e => { if (e.key === "," && (e.metaKey || e.ctrlKey)) { e.preventDefault(); open(); } });
  if (media) media.addEventListener("devicechange", refresh);
  refresh();

  return { open, offer, out, player, microphone, poor, output, chooseOutput, get outputs() { return outputs && outputs.map(d => d.label); } };
})();
