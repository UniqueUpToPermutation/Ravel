#!/bin/bash
# tests/run.sh            run every check against a simulated Instrument X
# tests/run.sh NAME...    run some of tests/drivers (live also runs reconnect, and settings runs reopened)
# tests/run.sh --open     open the app with the simulator, to try it by hand
# UPDATE=1 tests/run.sh   save the results as the new expected ones
# tests/run.sh --picture  save what the app looks like to target/simulator/picture.png
# tests/run.sh --readme   take the pictures in README.md again
# No window appears and nothing takes focus, except with --open or SHOW=1.
set -uo pipefail
cd "$(dirname "$0")/.."
node=$(command -v node) || { echo "These tests need Node.js." >&2; exit 1; }
root=$PWD windows=
case $(uname) in MINGW*|MSYS*) windows=1 root=$(cygpath -m "$PWD") node=$(cygpath -m "$node");; esac
out=$root/target/simulator tmp=${TMPDIR:-/tmp/}
# CI machines are slower. These only decide when to give up, and when the stand-in goes.
wait_for=${CI:+180} lifetime=${CI:+300}
cargo build --quiet || exit 1
mkdir -p "$out"
if [ -n "$windows" ]; then
  # Windows has no private clipboards, and its web view stalls in hidden windows.
  [ -n "${CI:-}" ] || { echo "On Windows these tests use the real clipboard and open windows. Set CI=1 to run them anyway." >&2; exit 1; }
  cargo build --quiet --example fake || exit 1
  tmp=$(cygpath -m /tmp)/
  board() { "$root/target/debug/examples/fake.exe" board "${@:2}"; }
else
  for tool in fake testboard; do
    [ "$out/$tool" -nt "tests/$tool.swift" ] || swiftc "tests/$tool.swift" -o "$out/$tool" || exit 1
  done
  board() { "$out/testboard" "$@"; }
fi

prepare() { # NAME LIFETIME
  local dir=$out/$1
  rm -rf "$dir"; mkdir -p "$dir/Fake.app/Contents/MacOS" "$dir/scripts"
  if [ -n "$windows" ]; then cp "$root/target/debug/examples/fake.exe" "$dir/Fake.app/Contents/MacOS/Fake.exe"
  else cp "$out/fake" "$dir/Fake.app/Contents/MacOS/Fake"; fi
  cp panel/RavelPanel.js "$dir/scripts/"
  printf '%s\n' "$node" "$root/tests/fake.js" "$2" > "$dir/settings.txt"
  cat > "$dir/Fake.app/Contents/Info.plist" <<P
<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>Fake</string><key>CFBundleIdentifier</key><string>local.ravel.fake.$1</string><key>CFBundlePackageType</key><string>APPL</string><key>LSUIElement</key><true/></dict></plist>
P
}

app() { # NAME [DRIVER]: the app, pointed at the simulator
  local dir=$out/$1
  export RAVEL_APP=$dir/Fake.app RAVEL_BINARY=$dir/Fake.app/Contents/MacOS/Fake${windows:+.exe}
  export RAVEL_SCRIPTS=$dir/scripts RAVEL_CLIPBOARD=local.ravel.$1
  export RAVEL_IDEAS=$dir/ideas
  if [ "$1" = export ]; then export RAVEL_EXPORT=$dir/saved.musicxml; else unset RAVEL_EXPORT; fi
  export RAVEL_SOCKET=${tmp}sm-$1.sock
  if [ "$1" = open ] || [ -n "${SHOW:-}$windows" ]; then unset RAVEL_HIDDEN; else export RAVEL_HIDDEN=1; fi
  if [ $# -gt 1 ]; then export RAVEL_TEST=$dir/$2.js; else unset RAVEL_TEST; fi
  exec "$root/target/debug/ravel"
}

close_fake() { # NAME
  local pid child i
  if [ -n "$windows" ]; then
    taskkill //F //T //PID "$(cat "$out/$1/pid.txt")" > /dev/null 2>&1
    sleep 3; return 0 # its holder leaves within a second or two
  fi
  pid=$(pgrep -f "^$out/$1/Fake.app/") || return 0
  child=$(pgrep -P "$pid"); kill $pid $child 2>/dev/null
  # Its holder leaves a moment later; the next run must not find it.
  for i in $(seq 50); do [ -S "${tmp}sm-$1.sock" ] || break; sleep 0.1; done
}

drive() { # NAME DRIVER: one run of the app with a test script inside its page
  local dir=$out/$1 pid i
  {
    echo 'localStorage.hear = "off";' # the piano would be heard in the room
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
  for i in $(seq "${wait_for:-70}"); do sleep 0.5; kill -0 $pid 2>/dev/null || break; done
  if kill $pid 2>/dev/null; then
    # On CI, tell a slow machine from a check that is stuck.
    [ -z "${CI:-}" ] || [ -n "$windows" ] || { sw_vers -productVersion; uptime; ps -Aro %cpu,etime,comm | sed -n 1,6p; } >> "$dir/$2.out"
    echo "TIMEOUT" >> "$dir/$2.out"
  fi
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
  elif ! diff "$want" "$got.clean" > "$got.diff" && ! { [ "$2" = panorama ] && "$node" tests/close.js "$want" "$got.clean"; }; then echo "FAIL $2 (differs from $want; see $got.diff)"; return 1; fi
  echo "ok   $2"
}

scenario() { # NAME
  local bad=0
  prepare "$1" "${lifetime:-90}"
  board "$1" "kept $1"
  if [ "$1" = clipboard ]; then
    if [ -n "$windows" ]; then "$out/$1/Fake.app/Contents/MacOS/Fake.exe" > /dev/null 2>&1 & else open -g -a "$out/$1/Fake.app"; fi
    sleep 2
  fi
  if [ "$1" = live ]; then # an old panel goes, other scripts stay
    echo "// Sheet Music side panel: old" > "$out/live/scripts/SheetMusicPanel.js"; echo "// mine" > "$out/live/scripts/Mine.js"
  fi
  if [ "$1" = claude ]; then # a stand-in for Claude talks to the page through the helper
    export RAVEL_CLAUDE_SOCKET=${tmp}sm-claude-door.sock
    "$node" tests/claude.js "$root/target/debug/ravel" modern > "$out/claude/client-modern.out" 2>&1
    "$node" tests/claude.js "$root/target/debug/ravel" old > "$out/claude/client-old.out" 2>&1 &
  fi
  if [ "$1" = chat ]; then # a stand-in for the user's Claude Code
    export RAVEL_CLAUDE_CODE=$root/tests/claude_code.js RAVEL_CLAUDE_SOCKET=${tmp}sm-chat-door.sock
  fi
  drive "$1" "$1"; check "$1" "$1" || bad=1
  if [ "$1" = claude ]; then
    for v in old modern; do
      for i in $(seq 100); do grep -qE "^left with|TIMEOUT" "$out/claude/client-$v.out" && break; sleep 0.1; done
      check claude "client-$v" || bad=1
    done
  fi
  if [ "$1" = settings ]; then drive settings reopened; check settings reopened || bad=1; fi
  if [ "$1" = export ] && ! grep -q "^</score-partwise>" "$out/export/saved.musicxml"; then echo "FAIL export: the file wasn't saved"; bad=1; fi
  if [ "$1" = live ] && [ "$(ls "$out/live/scripts" | xargs)" != "Mine.js RavelPanel.js" ]; then echo "FAIL live: wrong scripts left behind"; bad=1; fi
  if [ "$1" = live ]; then drive live reconnect; check live reconnect || bad=1; fi
  [ "$(board "$1")" = "kept $1" ] || { echo "FAIL $1: the clipboard was not restored"; bad=1; }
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

if [ "${1:-}" = --readme ]; then
  prepare readme 60
  drive readme readme; close_fake readme
  cat "$out/readme/readme.out"; mkdir -p docs; mv "$out"/readme/*.png docs/
  sips -c 840 2640 --cropOffset 1 1 docs/horns.png > /dev/null # the rest is empty
  exit
fi

failed=0
if [ $# -eq 0 ]; then
  cargo test --quiet --workspace > "$out/cargo.out" 2>&1 && echo "ok   cargo test" || { echo "FAIL cargo test (see $out/cargo.out)"; failed=1; }
  for f in fuzz marks-fuzz courtesy musicxml harmony reduction order listen; do node "tests/$f.js" > "$out/$f.out" 2>&1 && echo "ok   $f" || { echo "FAIL $f (see $out/$f.out)"; failed=1; }; done
  set -- live clipboard entry delete markings dynamics hairpins accidentals panorama playback playhead navigate menu select voices settings combine spacing switch harmony staves instruments claude reading chat writing conducting managing preview drag tie roll listen ideas directions long-ideas free-ideas folders sketch hear ribbon bass export
fi
# Three at a time: macOS slows hidden windows down when many run together. On
# Windows one at a time, as they share the clipboard.
n=3; [ -z "$windows" ] || n=1
while [ $# -gt 0 ]; do
  pids=()
  for name in "${@:1:n}"; do scenario "$name" & pids+=($!); done
  for pid in "${pids[@]}"; do wait "$pid" || failed=1; done
  shift $(( $# < n ? $# : n ))
done
exit $failed
