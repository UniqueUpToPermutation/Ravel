// Choosing the microphone and the sound output, with made-up devices, as a hidden window has none. Nothing sounds.
addEventListener("load", async () => {
  await until(() => view && tracks[0]);
  const check = (name, ok) => log((ok ? "yes " : "NO  ") + name), pick = (id, v) => { $(id).value = v; $(id).dispatchEvent(new Event("change")); };
  const names = id => [...$(id).options].map(o => o.text).join(" | "), media = navigator.mediaDevices;
  if (!media) return log("no devices here") || post({ do: "quit" });
  let known = false, asked = [], all = [["audioinput", "Built-in", "m1"], ["audioinput", "AirPods", "m2"], ["audiooutput", "AirPods", "o1"], ["audiooutput", "Speakers", "o2"]];
  media.enumerateDevices = async () => all.map(([kind, label, deviceId]) => ({ kind, label: known ? label : "", deviceId: known ? deviceId : "" }));
  media.getUserMedia = async ({ audio }) => { known = true; asked.push(audio.deviceId ? audio.deviceId.exact : "any"); const s = new AudioContext().createMediaStreamDestination().stream; Object.defineProperty(s.getAudioTracks()[0], "label", { value: audio.deviceId && audio.deviceId.exact === "m1" ? "Built-in" : "AirPods" }); return s; };
  const sinks = [], sink = async id => { sinks.push(id); };
  HTMLMediaElement.prototype.setSinkId = sink; HTMLMediaElement.prototype.play = async () => {};
  if ("setSinkId" in AudioContext.prototype) AudioContext.prototype.setSinkId = sink;

  $("b-settings").click(); await sleep(100); log(names("microphone")); log($("micnote").textContent);

  $("preferences").querySelector(".main").click(); await sleep(50);
  // From the Record group: the names come on request, and the choice is the one in Settings.
  $("tab-input").click(); $("recordsettings").click(); await sleep(100); log("record menu: " + names("recordmic"));
  pick("recordmic", "\n"); await sleep(200); log("record menu: " + names("recordmic") + ", chosen: " + ($("recordmic").value || "none"));
  pick("recordmic", "AirPods"); check("the same in Settings", $("microphone").value === "AirPods"); pick("recordmic", "");
  $("recordmore").click(); await sleep(100); check("Settings open from there", $("preferences").open && !$("recording").matches(":popover-open")); log(names("output"));
  $("preferences").querySelector(".main").click(); await sleep(50);
  dispatchEvent(new KeyboardEvent("keydown", { key: ",", metaKey: true })); await sleep(50); check("and with Cmd+,", $("preferences").open); $("preferences").querySelector(".main").click(); await sleep(50);

  $("b-settings").click(); await sleep(100);
  $("testmic").click(); await sleep(200); log(names("microphone")); log(names("output")); log($("micnote").textContent);
  pick("microphone", "Built-in"); await sleep(200); log($("micnote").textContent); log("asked for: " + asked.join(" "));
  const context = new AudioContext(); Devices.out(context);
  pick("output", "Speakers"); await sleep(200); check("sound goes there", sinks.includes("o2") && Devices.output() === "Speakers");
  all = all.filter(d => d[2] !== "o2"); media.dispatchEvent(new Event("devicechange")); await sleep(200);
  check("unplugged, the computer's own is used", !Devices.output()); log(names("output"));
  all.push(["audiooutput", "Speakers", "o3"]); media.dispatchEvent(new Event("devicechange")); await sleep(200); check("back again, with another id", sinks.at(-1) === "o3" && Devices.output() === "Speakers");
  $("preferences").querySelector(".main").click(); await sleep(50); check("closed, and the test is over", !$("preferences").open && $("testlevel").hidden);
  post({ do: "quit" });
});
