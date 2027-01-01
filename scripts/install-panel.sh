#!/bin/bash
# Copies the panel script into Instrument X's scripts folder.
set -euo pipefail
cd "$(dirname "$0")/.."
folder="${RAVEL_SCRIPTS:-$HOME/Library/Application Support/Dreamtonics/Instrument X/scripts}"
if [ ! -d "$folder" ]; then
  echo "Scripts folder not found: $folder" >&2
  echo "Open Instrument X once so it creates the folder, then try again." >&2
  exit 1
fi
# The panel's old name. With both in place, every edit would be made twice.
old="$folder/SheetMusicPanel.js"
if [ -f "$old" ] && head -1 "$old" | grep -q "^// Sheet Music side panel"; then rm "$old"; fi
if cmp -s panel/RavelPanel.js "$folder/RavelPanel.js"; then
  echo "Already up to date: $folder/RavelPanel.js"
  exit 0
fi
cp panel/RavelPanel.js "$folder/RavelPanel.js"
echo "Installed: $folder/RavelPanel.js"
echo "If Instrument X is open, choose Rescan in its script menu."
