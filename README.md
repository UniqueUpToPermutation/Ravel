# Sheet Music

Live, editable sheet music for Dreamtonics Instrument X on macOS.

- `panel/SheetMusicPanel.js`: the script that runs inside Instrument X.
- `web/`: the notation page and editor shown in the app's window.
- `src/`: the app. `holder.rs` is the background process that opens Instrument X
  and keeps the latest score in memory; `link.rs` manages the connection;
  `clipboard.rs` borrows the clipboard to pass edits in, then restores it.

Score data is never written to disk by the app.

## Getting around

Right-drag moves the score and the scroll wheel zooms at the pointer. **View > Zoom > Fit**
goes back to the whole height.

## Running (VS Code: Run and Debug)

- **Sheet Music + Instrument X** installs the panel script, then starts the app,
  which opens Instrument X. Quit Instrument X first to get live updates.
- **Sheet Music + simulated Instrument X** is safe to experiment with.
- **Debug Rust (CodeLLDB)** adds breakpoints; it needs the CodeLLDB extension.

## Tasks (VS Code: Terminal > Run Task)


- **Install script in Instrument X** runs `scripts/install-panel.sh`. If
  Instrument X is open, choose Rescan in its script menu afterwards.
- **Build app** runs `scripts/bundle.sh`, which makes `dist/Sheet Music.app` and a
  zip. Set `SIGN_ID` to a Developer ID to sign it for other people.

- **Run tests** runs `tests/run.sh` against a simulated Instrument X (needs Node.js
  and the Xcode command line tools).

The app also installs or updates the panel script each time it opens.

Notation is drawn by [abcjs](https://www.abcjs.net) (MIT; see `web/abcjs-LICENSE.md`).
