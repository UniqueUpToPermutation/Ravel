#!/bin/bash
# Builds dist/Ravel.app and opens it. Mac only. Waits while Ravel or Instrument X is open,
# and leaves quitting them to the user, so no unsaved work is at risk.
set -euo pipefail
cd "$(dirname "$0")/.."

wait_until_closed() {
  local all open told=""
  while true; do
    all=$(ps -axww -o args=)
    open=""
    # Ravel's helpers have arguments (--holder, --mcp) and don't count, so the name must come last.
    if grep -qE '(Ravel\.app/Contents/MacOS|target/debug|target/release)/ravel$' <<< "$all"; then open="Ravel"; fi
    if grep -qE '/Instrument X\.app/Contents/MacOS/Instrument X( |$)' <<< "$all"; then open="${open:+$open and }Instrument X"; fi
    if [ -z "$open" ]; then return; fi
    if [ "$open" != "$told" ]; then echo "Save your work and quit $open. This continues by itself."; told=$open; fi
    sleep 1
  done
}

wait_until_closed
scripts/bundle.sh
wait_until_closed # in case one was opened during the build
open dist/Ravel.app
