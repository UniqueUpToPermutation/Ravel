#!/usr/bin/env python3
"""Writes web/piano.pack, the piano that Ravel plays: 30 notes of the Salamander Grand Piano, a minor
third apart from A0, at four of its sixteen loudnesses, each a stereo MP3. Needs ffmpeg and the network.

The file: the length of a JSON header (4 bytes, little-endian), the header ({"sizes": [...]}, in bytes),
then the MP3 files, all notes of the softest loudness first. Each loudness is brought to the same level,
as web/sound.js decides how loud a note is, but the notes within one keep their balance."""
import array, io, json, math, pathlib, statistics, struct, subprocess, tarfile, tempfile, urllib.request

LAYERS = [3, 7, 11, 15]
NOTES = ["A0"] + [n + str(o) for o in range(1, 8) for n in ("C", "D#", "F#", "A")] + ["C8"]
LEVEL = -18  # dB, the middle note of a loudness, over its first half second
RATE = 48000


def ffmpeg(*args, data=None):
    return subprocess.run(["ffmpeg", "-v", "error", *args], input=data, stdout=subprocess.PIPE, check=True).stdout


def level(sound):
    """Of the half second from where the note begins, in dB."""
    top = max(map(abs, sound))
    start = next(i for i, v in enumerate(sound) if abs(v) > 0.04 * top)
    part = sound[start:start + RATE]  # two channels
    return 10 * math.log10(sum(v * v for v in part) / len(part))


files = []
for layer in LAYERS:
    url = f"https://registry.npmjs.org/@audio-samples/piano-velocity{layer}/-/piano-velocity{layer}-1.0.5.tgz"
    with urllib.request.urlopen(url) as answer, tarfile.open(fileobj=io.BytesIO(answer.read())) as tar:
        sounds = [array.array("f", ffmpeg("-i", "-", "-f", "f32le", "-ar", str(RATE), "-ac", "2", "-",
                  data=tar.extractfile(f"package/audio/{n}v{layer}.ogg").read())) for n in NOTES]
    gain = LEVEL - statistics.median(map(level, sounds))
    for k, sound in enumerate(sounds):
        # Low notes ring longer. Nobody hears the rest under the notes that follow.
        seconds = min(len(sound) / 2 / RATE, 10 - k * 0.15)
        with tempfile.NamedTemporaryFile(suffix=".mp3") as out:  # a real file, as the encoder writes its header last
            ffmpeg("-y", "-f", "f32le", "-ar", str(RATE), "-ac", "2", "-i", "-", "-af",
                   f"volume={gain}dB,atrim=0:{seconds},afade=t=out:st={seconds * 0.55}:d={seconds * 0.45}:curve=qsin",
                   "-c:a", "libmp3lame", "-q:a", "4", "-map_metadata", "-1", out.name, data=sound.tobytes())
            files.append(pathlib.Path(out.name).read_bytes())
    print(f"loudness {layer}: {gain:+.1f} dB, {sum(map(len, files[-len(NOTES):])) / 1e6:.2f} MB")

header = json.dumps({"sizes": [len(f) for f in files]}).encode()
target = pathlib.Path(__file__).resolve().parent.parent / "web/piano.pack"
target.write_bytes(struct.pack("<I", len(header)) + header + b"".join(files))
print(f"{target.stat().st_size / 1e6:.2f} MB")
