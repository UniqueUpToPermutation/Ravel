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

Click a note, a marking (a slur, *pizz.*, a dynamic, a hairpin) or an empty spot in a bar
to select it; Shift+click extends over more bars and staves, and Delete removes what is selected.
Right-click a bar for **Play from here**.

The key, shortest note, triplets, clefs and what is shown are kept inside the Instrument X
project, so save the project to keep them. To change a clef, click a bar of that track first.

Tracks with the same name apart from a number, such as Violin and Violin 2, share a staff as
Voice 1 and Voice 2; their second voices come after those. More than two voices
go on further staves, two to each, with the higher ones on top. On woodwind
and brass tracks every simultaneous note is a voice, as each player has one note. **View > Combine same instruments**
turns this off.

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
