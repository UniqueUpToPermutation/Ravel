# Sheet Music

A macOS app that shows an open Dreamtonics Instrument X project as live sheet music
and edits it, in the style of Sibelius. Rust shell, web page for notation, and a
script that runs inside Instrument X.

## Commands

- `cargo run`: start the app. It opens Instrument X, and **installs the panel script
  into the real scripts folder**.
- `tests/run.sh --picture`: save what the app looks like, without showing a window. Edit
  `tests/drivers/picture.js` to set up the scene, then read `target/simulator/picture.png`.
- `tests/run.sh --open`: the same app in a visible window, with a simulated Instrument X.
- `tests/run.sh [NAME...]`: all checks, or some of `tests/drivers`. `UPDATE=1` re-records
  `tests/expected`; read the diff before committing it.
- `scripts/install-panel.sh`: copy the panel script into Instrument X.
- `scripts/bundle.sh`: build `dist/Sheet Music.app` and a zip.
- `scripts/icon.swift <folder.iconset>` then `iconutil -c icns <folder> -o assets/icon.icns`.

## How it fits together

```
Instrument X ── panel/SheetMusicPanel.js ── prints frames ──> holder (src/holder.rs)
     ^                                                            │ Unix socket
     └── polls the clipboard for edits <── src/clipboard.rs <── src/link.rs ── IPC ── web/
```

- Scripts in Instrument X have no files, sockets or canvas, only print and the clipboard.
  Hence output by stdout and input by clipboard.
- stdout is fixed when an app launches, and Instrument X's hardened runtime rules out
  attaching later. So `holder.rs` (`sheet-music --holder`, detached) opens it on a
  pseudo-terminal, keeps the latest frames in memory and outlives the window. It exits
  when Instrument X quits.
- `link.rs` picks the mode. `Live`: the holder is there. `Clipboard`: Instrument X was
  opened some other way, so replies also come by clipboard, only on Refresh or an edit,
  without a moving playhead. `Closed` / `Opening` otherwise.
- `clipboard.rs` saves the clipboard, lends it, and restores it unless the user copied
  something meanwhile. It refuses to send if it can't save the contents.
- `web/`: `transport.js` (IPC), `score.js` (notes to ABC notation, pure, also loads in
  Node), `editor.js` (selection, input, undo), `index.html` (ribbon, layout, playhead,
  navigation).
  There is no web server; files are compiled in, so rebuild after changing them.

- Navigation: no scroll bars, by request. `#desk` is the only scroller; right-drag pans,
  the wheel or a pinch zooms at the pointer. Zoom only resizes the finished SVG
  (`resizePaper`), and markers are measured again once it settles.

## Protocol

- Out: `@@IXS{json}IXS@@`, ASCII only. `t` is `meta`, `track`, `pos`, `link`, `diag` or `ack`.
- In: `@@IXE{"id","ops","reply"}IXE@@`; `reply` is `print` or `clipboard`. Ops: `set {i,from,to}`,
  `del {i,from}`, `add {i,to}`, `play {at}`, `stop`, `read`.
- Note: `[on, off, pitch, lyric, articulations[], group, dynamic 0..1|null,
  [dBstart, dBmid, dBend]|null, spelling -1|0|1|null]`. Times are ticks, 960 per quarter.
- `from` is the whole old note: the script finds notes by value and reports an error if
  the note has changed since.

## Instrument X facts (1.1.1)

- Scripting is Synthesizer V's `SV` API on an **ES5** engine: no `let`, arrows or
  template strings in the panel. Docs: https://resource.dreamtonics.com/scripting/
- Bundle id `com.dreamtonics.instx.pro`. After changing the script, choose Rescan.
- Notes can't be added to a track's main group; they go in library groups with an
  offset. Linked copies of a group all change together.
- Dynamics reported by the app: ppp .075, pp .2, p .3, mp .4, mf .5, f .625, ff .775,
  fff .925. `getDynamic()` is undefined when unset.
- Trills are `Trill Major` and `Trill Minor`. `getSupportedArticulations()` covers the
  open track's instrument.
- Loudness curves drawn on a note are in the project file (`note.dynamics.points`), but
  no script access was found. Swells made here use the group's `loudness` lane.

## abcjs quirks

Staccato is `.`, not `!staccato!`. Write long rests as separate full-measure rests:
`Z` and `z8` resize to the opening meter. `staffwidth` applies after scaling.

## Rules

- **Don't open windows on the user's screen.** They interrupt the user's other work. Tests
  and `--picture` run hidden and take no focus. Leave `cargo run`, `--open`, `SHOW=1` and
  the VS Code launch setups to the user unless they ask.
- **Never write score data to disk.** The user asked for this explicitly.
- Never test against the user's open project, scripts folder or clipboard. Debug builds
  read `SHEET_MUSIC_*` overrides (`src/config.rs`); `tests/run.sh` sets them all.
- Never quit Instrument X except when the user clicks Relaunch; use the polite quit so
  it can offer to save.
- Release builds must not contain local paths; `bundle.sh` remaps them.
- Write messages in the app in plain language that says what to do next.

## Status

Checked only against the simulator: everything in `tests/`. An earlier Python version
with the same protocol displayed a real 14-track project and got an empty edit
acknowledged.

Not yet confirmed in the real Instrument X:
- this app at all, including clipboard mode
- a real note edit, Play, articulations, dynamics and swells

Also untested: printing, dark mode, Intel Macs, macOS's paste permission prompt.

Known limits: one voice per staff, only the first tempo is shown, hairpins across notes
are a level per note, no lyric entry or copy and paste, no adding tracks or changing
meter or tempo.

## Next

1. Confirm the list above in the real app, with a copy of a project.
2. Signing and notarizing (needs an Apple Developer account), and an Intel build
   (`rustup target add x86_64-apple-darwin`). The bundle id is a placeholder.
3. Windows: `holder`, `clipboard` and `process` are macOS only.

The older Python version is in `~/Instrument X Sheet Music` and can go once this app is
confirmed. It uses the same panel script.
