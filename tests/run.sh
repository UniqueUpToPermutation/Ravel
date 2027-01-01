#!/bin/bash
# tests/run.sh            run every check against a simulated Instrument X
# tests/run.sh NAME...    run some of tests/drivers (live also runs reconnect, and settings runs reopened)
# tests/run.sh --open     open the app with the simulator, to try it by hand
# UPDATE=1 tests/run.sh   save the results as the new expected ones
# tests/run.sh --picture  save what the app looks like to target/simulator/picture.png
# No window appears and nothing takes focus, except with --open or SHOW=1.
set -uo pipefail
cd "$(dirname "$0")/.."
root=$PWD out=$PWD/target/simulator
cargo build --quiet || exit 1
mkdir -p "$out"
node=$(command -v node) || { echo "These tests need Node.js." >&2; exit 1; }
for tool in fake testboard; do
  [ "$out/$tool" -nt "tests/$tool.swift" ] || swiftc "tests/$tool.swift" -o "$out/$tool" || exit 1
done

prepare() { # NAME LIFETIME
  local dir=$out/$1
  rm -rf "$dir"; mkdir -p "$dir/Fake.app/Contents/MacOS" "$dir/scripts"
  cp "$out/fake" "$dir/Fake.app/Contents/MacOS/Fake"
  cp panel/SheetMusicPanel.js "$dir/scripts/"
  printf '%s\n' "$node" "$root/tests/fake.js" "$2" > "$dir/settings.txt"
  cat > "$dir/Fake.app/Contents/Info.plist" <<P
<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>Fake</string><key>CFBundleIdentifier</key><string>local.sheetmusic.fake.$1</string><key>CFBundlePackageType</key><string>APPL</string><key>LSUIElement</key><true/></dict></plist>
P
}

app() { # NAME [DRIVER]: the app, pointed at the simulator
  local dir=$out/$1
  export SHEET_MUSIC_APP=$dir/Fake.app SHEET_MUSIC_BINARY=$dir/Fake.app/Contents/MacOS/Fake
  export SHEET_MUSIC_SCRIPTS=$dir/scripts SHEET_MUSIC_CLIPBOARD=local.sheetmusic.$1
  export SHEET_MUSIC_SOCKET=${TMPDIR:-/tmp/}sm-$1.sock
  if [ "$1" = open ] || [ -n "${SHOW:-}" ]; then unset SHEET_MUSIC_HIDDEN; else export SHEET_MUSIC_HIDDEN=1; fi
  if [ $# -gt 1 ]; then export SHEET_MUSIC_TEST=$dir/$2.js; else unset SHEET_MUSIC_TEST; fi
  exec "$root/target/debug/sheet-music"
}

close_fake() { # NAME
  local pid child i
  pid=$(pgrep -f "^$out/$1/Fake.app/") || return 0
  child=$(pgrep -P "$pid"); kill $pid $child 2>/dev/null
  # Its holder leaves a moment later; the next run must not find it.
  for i in $(seq 50); do [ -S "${TMPDIR:-/tmp/}sm-$1.sock" ] || break; sleep 0.1; done
}

drive() { # NAME DRIVER: one run of the app with a test script inside its page
  local dir=$out/$1 pid i
  {
    cat <<'JS'
window.__t=s=>{const p=m=>window.ipc.postMessage(JSON.stringify(m));if(s.startsWith("shot:"))return setTimeout(()=>window.__go&&window.__go(),60);p({do:"log",text:s});if(s.startsWith("done"))p({do:"quit"})};
JS
    if grep -q 'webkit.messageHandlers.t' "tests/drivers/$2.js"; then
      echo 'addEventListener("load",()=>setTimeout(()=>{'
      sed 's/webkit\.messageHandlers\.t\.postMessage(/window.__t(/g' "tests/drivers/$2.js"
      echo; echo '},3500));'
    else echo "const PICTURE=\"$dir/picture.png\";"; cat tests/drivers/_common.js "tests/drivers/$2.js"; fi
  } > "$dir/$2.js"
  (app "$1" "$2") > "$dir/$2.out" 2>&1 & pid=$!
  for i in $(seq 70); do sleep 0.5; kill -0 $pid 2>/dev/null || break; done
  kill $pid 2>/dev/null && echo "TIMEOUT" >> "$dir/$2.out"
  wait $pid 2>/dev/null
}

check() { # NAME DRIVER
  local got=$out/$1/$2.out want=tests/expected/$2.txt
  if grep -qE "JSERR|REJ|TIMEOUT|GAVE UP|panicked" "$got" || ! [ -s "$got" ]; then echo "FAIL $2 (see $got)"; return 1; fi
  # Positions during playback and render times differ on every run.
  sed -E 's/^(playing at ).*/\1…/; s/ render [0-9]+ms/ render …/; s/ staves=.*//; s/"at":[0-9]+/"at":…/; s/"m":[0-9]+/"m":…/' "$got" > "$got.clean"
  if [ "$2" = playback ]; then
    grep -q "^P1 .*playing=true hidden=false" "$got" && grep -q "^stopped .*playing=false.*steady=true" "$got" && grep -q "^from start .*playing=true" "$got" \
      || { echo "FAIL playback (see $got)"; return 1; }
  elif [ -n "${UPDATE:-}" ]; then cp "$got.clean" "$want"
  elif ! diff "$want" "$got.clean" > "$got.diff"; then echo "FAIL $2 (differs from $want; see $got.diff)"; return 1; fi
  echo "ok   $2"
}

scenario() { # NAME
  local bad=0
  prepare "$1" 90
  "$out/testboard" "$1" "kept $1"
  [ "$1" = clipboard ] && { open -g -a "$out/$1/Fake.app"; sleep 2; }
  drive "$1" "$1"; check "$1" "$1" || bad=1
  if [ "$1" = settings ]; then drive settings reopened; check settings reopened || bad=1; fi
  if [ "$1" = live ]; then drive live reconnect; check live reconnect || bad=1; fi
  [ "$("$out/testboard" "$1")" = "kept $1" ] || { echo "FAIL $1: the clipboard was not restored"; bad=1; }
  close_fake "$1"
  return $bad
}

if [ "${1:-}" = --open ]; then
  prepare open 86400
  (app open); close_fake open
  exit
fi

if [ "${1:-}" = --picture ]; then
  prepare picture 60
  drive picture picture; close_fake picture
  cat "$out/picture/picture.out"; mv "$out/picture/picture.png" "$out/picture.png" && echo "$out/picture.png"
  exit
fi

failed=0
if [ $# -eq 0 ]; then
  cargo test --quiet > "$out/cargo.out" 2>&1 && echo "ok   cargo test" || { echo "FAIL cargo test (see $out/cargo.out)"; failed=1; }
  for f in fuzz marks-fuzz; do node "tests/$f.js" > "$out/$f.out" 2>&1 && echo "ok   $f" || { echo "FAIL $f (see $out/$f.out)"; failed=1; }; done
  set -- live clipboard entry markings dynamics hairpins accidentals panorama playback navigate menu select voices settings combine spacing
fi
# Three at a time: macOS slows hidden windows down when many run together.
while [ $# -gt 0 ]; do
  pids=()
  for name in "${@:1:3}"; do scenario "$name" & pids+=($!); done
  for pid in "${pids[@]}"; do wait "$pid" || failed=1; done
  shift $(( $# < 3 ? $# : 3 ))
done
exit $failed
