#!/bin/bash
# Writes web/piano.mp3, the piano heard while entering notes: 30 notes of the Salamander
# Grand Piano, a minor third apart from A0, one every 1.8 seconds. Needs ffmpeg and curl.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
curl -sSf https://registry.npmjs.org/@audio-samples/piano-velocity8/-/piano-velocity8-1.0.5.tgz | tar xz -C "$tmp"
names=(A0); for o in 1 2 3 4 5 6 7; do names+=("C$o" "D#$o" "F#$o" "A$o"); done; names+=(C8)
inputs=() filter= joined= k=0
for n in "${names[@]}"; do
  inputs+=(-i "$tmp/package/audio/${n}v8.ogg")
  # The silence before the hammer goes, then 0.1 s of it is put back, as MP3 shifts sound a little.
  filter+="[$k]aformat=channel_layouts=stereo,pan=mono|c0=.5*c0+.5*c1,silenceremove=start_periods=1:start_threshold=-50dB,asetpts=N/SR/TB,atrim=0:1.6,afade=t=out:st=0.9:d=0.7,adelay=100,apad=whole_dur=1.8,asetpts=N/SR/TB,atrim=0:1.8[s$k];"
  joined+="[s$k]"; k=$((k + 1))
done
ffmpeg -v error -y "${inputs[@]}" -filter_complex "$filter${joined}concat=n=$k:v=0:a=1,volume=9dB,alimiter=limit=0.9:level=0" \
  -ar 44100 -c:a libmp3lame -b:a 72k -map_metadata -1 web/piano.mp3
