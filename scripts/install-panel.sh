#!/bin/bash
# Copies the panel script into Instrument X's scripts folder.
set -euo pipefail
cd "$(dirname "$0")/.."
folder="${SHEET_MUSIC_SCRIPTS:-$HOME/Library/Application Support/Dreamtonics/Instrument X/scripts}"
if [ ! -d "$folder" ]; then
  echo "Scripts folder not found: $folder" >&2
  echo "Open Instrument X once so it creates the folder, then try again." >&2
  exit 1
fi
if cmp -s panel/SheetMusicPanel.js "$folder/SheetMusicPanel.js"; then
  echo "Already up to date: $folder/SheetMusicPanel.js"
  exit 0
fi
cp panel/SheetMusicPanel.js "$folder/SheetMusicPanel.js"
echo "Installed: $folder/SheetMusicPanel.js"
echo "If Instrument X is open, choose Rescan in its script menu."
