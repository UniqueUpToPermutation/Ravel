# Ravel

An app for macOS, and untried on Windows, that shows an open Dreamtonics Instrument X project as live sheet music
and edits it, in the style of Sibelius. Rust shell, web page for notation, and a
script that runs inside Instrument X.

## Commands

- `cargo run`: start the app. It opens Instrument X, and **installs the panel script
  into the real scripts folder**.
- `tests/run.sh --picture`: save what the app looks like, without showing a window. Edit
  `tests/drivers/picture.js` to set up the scene, then read `target/simulator/picture.png`.
- `tests/run.sh --readme`: take the README pictures again, from `tests/drivers/readme.js`.
- `tests/run.sh --open`: the same app in a visible window, with a simulated Instrument X.
- `tests/run.sh [NAME...]`: all checks, or some of `tests/drivers`. `UPDATE=1` re-records
  `tests/expected`; read the diff before committing it.
- `scripts/install-panel.sh`: copy the panel script into Instrument X.
- `scripts/bundle.sh`: build `dist/Ravel.app` and a zip, or on Windows a zip with `Ravel.exe`.
- `scripts/build-and-open.sh`: wait until Ravel and Instrument X are closed, bundle, then open the app.
  It opens a window, so leave it to the user.
- `cargo check --target x86_64-pc-windows-msvc --bins --examples`: type-check the Windows code on a Mac.
- `scripts/icon.swift <folder.iconset>` then `iconutil -c icns <folder> -o assets/icon.icns`.

## How it fits together

```
Instrument X ── panel/RavelPanel.js ── prints frames ──> holder (src/holder.rs)
     ^                                                            │ Unix socket
     └── polls the clipboard for edits <── src/clipboard.rs <── src/link.rs ── IPC ── web/
```

- Scripts in Instrument X have no files, sockets or canvas, only print and the clipboard.
  Hence output by stdout and input by clipboard.
- stdout is fixed when an app launches, and Instrument X's hardened runtime rules out
  attaching later. So `holder.rs` (`ravel --holder`, detached) opens it on a
  pseudo-terminal, keeps the latest frames in memory and outlives the window. It exits
  when Instrument X quits.
- `link.rs` picks the mode. `Live`: the holder is there. `Clipboard`: Instrument X was
  opened some other way, so replies also come by clipboard, only on Refresh or an edit,
  without a moving playhead. `Closed` / `Opening` otherwise.
- `clipboard.rs` saves the clipboard, lends it, and restores it unless the user copied
  something meanwhile. It refuses to send if it can't save the contents.
- `web/`: `transport.js` (IPC), `settings.js` (what a piece remembers), `score.js` (notes to ABC notation, pure, also loads in
  Node), `harmony.js` (keys and chords, pure, also loads in Node), `editor.js` (selection, input, undo),
  `numerals.js` (the harmony bar), `reduction.js` (chords and dissonances for the harmony staves, pure, also loads in
  Node), `staves.js` (draws those staves), `index.html` (ribbon, layout, playhead,
  navigation).
  `instruments.js` is the window that adds and removes tracks. `claude.js` answers Claude, `writing.js` reads the notes it writes, `conducting.js` has its tools for settings, chords and ideas, and `chat.js` is the conversation with it. There is no web server; files are compiled in, so rebuild after changing them.

- Navigation: no scroll bars, by request. `#desk` is the only scroller; right-drag pans,
  the wheel or a pinch zooms at the pointer. Zoom only resizes the finished SVG
  (`resizePaper`), and markers are measured again once it settles. Measuring a big score
  takes too long for each step, so until then everything beside the notes follows along (`zoom` in `editor.js`, `numerals.js`
  and `staves.js`), from the last measurements scaled. Nothing may hide while zooming: the user sees that as flicker. A right-click that
  doesn't drag opens `#menu` for that bar.
- Past the edges: `#table` keeps empty room (`around`) about the paper, so the paper's start is at
  `scrollLeft === around.x`, not 0. Only panning and zooming by hand go there. Any other scrolling
  uses `scrollDesk(dx, dy)`, which stops at the paper's edges; `keepSight` does so after a redraw.
- Voices: `buildStaff` in `score.js` puts a track's notes that overlap without matching in
  its second voice (a chosen voice is kept as script data). `view.voices` lists
  staves; `tracks` the tracks on each, `data.slots` the voices in use, and `ids` and
  `data.layers` their drawing, in the same order.
- Order of staves: `order()` in `index.html` follows `Score.scoreOrder`, by track name; the host's order only breaks
  ties and orders names that say no instrument, which go last. Never assume track 0 is the top staff.
- Names: `Score.parseName` reads "Violin II.2" as part 2, voice 2 (also "Violin 2b", "2nd Violin 2").
- Shared staves: `Score.group` puts players of a wind instrument ("Horn 1", "Horn 2") on one staff, and for others
  only the voices of one part ("Violin I", "Violin I.2"), up to four, unless Combine is off. By request, Violin I and
  Violin II have a staff each. Main voices are numbered first, then second ones, so
  `n.layer` with two tracks is 0, 1 for the main voices and 2, 3 for the second ones. Get the
  track with `trackOf(v, layer)`, never from the staff alone. Signs that tracks share are
  written once and carry the others in `also`.
- More than two voices on shared staves: `spreadVoices` gives each staff two, higher ones
  first, by mean pitch over the piece (`v.spread`). The spread, the grouping and the clefs are
  frozen while editing. A track that needs a grand staff is never combined.
- Winds (`isWind`, by track name): one note per player, so `assignLines` gives each
  simultaneous note its own voice, up to four per track (`v.most`). Other instruments keep
  chords. The lower staff of horns is in bass clef unless it lies above middle C.
- Double basses are written an octave above their sound (`Score.writtenUp`, by track name; `v.octave`), in any
  clef. Only the drawing changes: notes, and steps in `editor.js`, are always as they sound. Turn a place on a
  staff into a step with `lowest(v)`, never from the clef alone. The harmony staves show the pitch that sounds.
- Spacing: abcjs puts articulations beside the notehead, so `setStems` adds an unused
  ornament ("wedge") to keep room outside divided voices, and `spreadMarks` in `index.html`
  swaps the real marks in and keeps accents off the staff lines. `tests/drivers/spacing.js`
  counts collisions.
- Note input: `preview` in `editor.js` draws the coming note, under the pointer or, while
  typing, as a tag on the caret. It and `click` both use `locate` and `landing`, so what is
  shown is what gets written; keep it that way. Times come from `spotOf`, never from where a
  rest is drawn, as whole-bar rests stand mid-bar.
- Piano roll (R, `S.roll` during `S.input`): the bar under the pointer, on one staff, is drawn as bars in the overlay and its
  engraving is hidden (`.rolled`). It never changes the layout, so the score stays still, and time runs evenly only inside that bar.
  `rollPlan` says what the pointer would do, and is both shown and carried out; keep it that way. Drawing over other notes erases
  nothing but the same pitch; a note that overlaps in another rhythm loses its chosen voice, so that the page finds one.
  Every altered note shows its sign there, whatever came before it in the bar.
- Dragging a note (`dragNote`, `drawMove`) draws only the moving notes, in the overlay, and edits
  once on release through `move`, as redrawing a long orchestral score takes most of a second.
- A press that turns editing on draws the page again, so the browser sends no click for it:
  `released` finishes it. Test presses on the notehead itself, as `tests/drivers/delete.js` does.
- During note input, Delete with nothing selected takes back the note before the caret.
- Recording (M, `listen.js`, or Record from here on a bar): microphone > `capture.js` > `pitch.js` (notes in seconds, in a worker) > `rhythm.js` (notes in ticks) >
  `Editor.layDraft`. `pitch.js` runs SwiftF0 in plain JavaScript; `scripts/pitch-weights.py` makes its weights. The sound stays in memory until the take is
  added or discarded; **never save or send it**, except with a take that the user keeps as an idea, or through **Save audio**, which the user
  asked for. That asks for the place each time (`src/export.rs`) and writes a WAV file, as the microphone gave the sound (`mic` of a take), with a last chunk "ravl": JSON with what
  was heard, the notes, the delay, gaps in the sound and the settings. Read that first when looking into a recording. A recording without notes (`lost`, mode `unheard`) can be saved too.
- Piano: `pitch.js` only prepares the sound, and the page passes it on to `src/piano.rs`, where a thread runs `piano/`, a Rust version of Transkun 2. It hears 16 seconds
  at a time, every 8, while recording goes on, so notes appear late. `scripts/piano-weights.py` makes its weights (27 MB); with one byte for each weight instead of two it
  heard long notes in silence. They were trained on MAESTRO, which is non-commercial: check that before Ravel is sold. `Rhythm.play` puts chords and two hands on the beat.
- The ribbon's Record group has one button, **Microphone**. The name of the group, with a small arrow as in Sibelius, opens the settings (`#recording`), by request; keep new ones there. Its microphone is the one in Settings, drawn by `devices.js`.
- Free takes have no click. `Listen.tapBeats` plays one back while the user taps, and gives `{ notes, beats: { ticks, seconds }, perSecond }`, for anything that holds notes in
  seconds and a recording. Without beats a take is `waiting`, not a draft, as is one with over 1,500 notes (`LAID`), which only fits an idea. Takes last up to 30 minutes.
- Free takes get their beats by themselves, by request (`Rhythm.find`, `Listen.learnBeats`), as the best path through every speed at every moment; `BEAT` was tuned on 23 pieces with
  made-up timing. On 22 others its beats were right in about half, and at twice or half the tempo in one of eight; where they were right, the bars began in the right place in 7 of 10. So **½**, **×2** (`otherSpeed`) and tapping must stay within reach.
- `Listen.check` takes notes as `{ start, end, pitch, sure }` from anywhere, so MIDI can come in there. Next: step by step, then MIDI.
- A take is a draft, in teal, by the user's choice: `tracks` shows it, but the host hears nothing until "Add to score", which is one step to undo. While it is open,
  `draft` in `editor.js` has its own undo steps, `send` keeps changes to its notes and refuses others, and Claude and the Instruments window have to wait.
- Notes, key and rhythm of a voice are found together (`decode` and `sung` in `rhythm.js`), as the cheapest path through a semi-Markov model over the frames of `pitch.js`: a state is a pitch, its name and its place
  in the bar. `SUNG` has the prices, with what each means. `write` needs `frames` and `offset` for it (`curve` of a take); what it did before, cutting first and then placing, still gives the live look, the lateness, the key and the drift,
  and is all there is for ideas. Tried against that on made-up voices (`sung` in `tests/listen.js`, `SLOW=1` shows both) and three real takes.
- Other readings: `others` in the answer of `Rhythm.write` prices what a sung note may have been instead (another name, one with its neighbor, two, another place) as `decode` does. A click on any note
  of a draft (`look`, `ask` in `listen.js`) offers them, each with the notes around it, beside the user's own voice there. `Editor.redraft` puts one in, as one step. A piano take has only semitones and octaves.
  `guessed` in the file of Save audio has what Ravel wrote, and `written` what the user made of it: together the only reference for real singing.
- Every recording that can be heard has the strip of `tape.js`, by request, to see it and drag to any place: a take (also one without notes), and an idea, on its chosen card and when opened (`reelOf` in `ideas.js`).
  A take has one place, `own().at`, for its notes and its recording alike. In an opened idea the strip and the playhead show the same place (`Sketch.follow`, `Ideas.place`), through its `beats`, or
  `along` for one sung with a click; older ones without either have only the strip. `tests/drivers/scrub.js` tries it.
- Real singing (three takes by the user, 2027-01-02, which must stay out of the repository): `pitch.js` followed the voice well, and what went wrong came after it. So `Rhythm.write`
  takes short slides and sags for a part of the note beside them (`slides`, odds fitted to 40 songs; needs `dip` from `pitch.js`), takes the key from what was sung and lets that of the piece
  only tip the scales (`tuning`), follows a voice that drifts, and wants a reason for 16ths and triplets (`FINER`, `THIRDS`). With a microphone that is new, `fresh`, it looks for lateness further off.
  AirPods take a held note for noise and cut it by 25 dB, which `warn` in `listen.js` tells the user.
- Settings (`devices.js`, Cmd+, or the sliders at the top right): the microphone and the sound output, kept by name in `localStorage`. All sound that Ravel makes goes to `Devices.out(context)` or through
  `Devices.player(url)`, **never straight to `context.destination`**. WebKit can only switch a player (`setSinkId`, Safari 18.4), so there a context plays through one. It tells the names of devices only
  after the microphone was used, each time the app opens; **Test** does that. The host plays the score on its own output. Delays are kept for each microphone and output (`way` in `listen.js`).
- `Rhythm.write` finds how late and how uneven the take was from the take itself, and moves what was sung by octaves to where the part lies.
  It only finds lateness close to the usual one, which **Fix delay** measures by clapping along. `localStorage.lates` keeps that for each microphone and then follows the takes. `tests/listen.js` tests hearing and rhythm with made-up singing.
- Export (`musicxml.js`, pure, also loads in Node) writes MusicXML 4.0 from what `Score.toABC` lays out, with a part for each track, also those that
  share a staff. `exportScore` in `index.html` starts it and `src/export.rs` asks where to save. Basses are written an octave up with `<transpose>`.
  Chords and Roman numerals aren't in the file. `tests/musicxml.js` checks it; with a file name it writes a sample to try in another program.
- Hearing notes: `hear` in `editor.js` sounds what is written, and each new pitch of what is moved or dragged, with `Sound.tap`. Silent during playback and recording.
  Never for a mere move of the pointer. `localStorage.hear` is "off" if the user switched it off; `tests/run.sh` does, as tests must make no sound.
- The piano (`sound.js`) plays takes and ideas (`play`) and what is written (`tap`), from `web/piano.pack`: 30 notes at four loudnesses,
  made by `scripts/piano-samples.py`, CC BY: keep the credit. Notes are decoded when needed, as all of them would fill 350 MB, so
  `play` begins a moment later and its `begun` tells when. `read` looks for where each note begins.
- Settings: key, shortest note, triplets and what's shown belong to the piece, clefs and
  staves to a track. The format (top of `settings.js`) is ours, versioned and the same for
  every host; the script in the host keeps it. Here that is script data on the project and
  on each track, so it is saved with the project. A host that can't keep it would need
  files named by the piece's id, which don't exist yet and must hold no notes. Zoom and
  layout stay on the Mac.
- Adding and removing tracks: `Editor.arrange` sends one such op at a time and holds back the host's `meta` until it is
  answered, because track numbers shift. Then it renumbers the steps to undo; those of a removed track wait under its
  `key`. The panel keeps a copy of each removed track until it is rescanned. A track comes back last, not where it was.
  With a second violin, "Violin" becomes "Violin I" in the same step (`rename` in the op), by request; undoing changes it back.
- Another project: `leaves` in `index.html` notices that one was opened or tracks went away, and
  `Editor.opened` drops the selection and undo. The page keeps `tracks`, as the panel sends only
  what changed. `showEmpty` is the page without notes.
- Harmony: `Harmony.analyze` finds keys and chords together, as the best path through (key, chord)
  over the beats, from every pitched track whatever is shown. Then `settle` puts visits to another key
  back into the one around them unless they last three bars and have a cadence; chords before them that
  fit the old key don't count, and a piece that opens on the tonic of its second key needs six. Besides major and minor it
  knows four modes (`MODES`), with chords at home and leading chords (`LEADS`) of their own; notes outside the scale tell them apart. Numerals keep the usual names: ♭VII in mixolydian, ♭II in phrygian. `steps` is the same a
  little at a time. The format of the result is at the top of `harmony.js`; anything that needs chords uses
  that result (`Numerals.found` in the page). `tests/harmony.js` checks it. `COST` was tuned on eight Bach
  chorales with published analyses; on nine others about 90% of roots and 67% of keys agreed.
- Harmony bar: `numerals.js` draws it in `#harmony`, pinned under the ribbon, or in pages as a strip over
  each line, for which `makeRoom` moves the lines apart in the finished SVG. Colors are by role: blue
  tonic, green subdominant, purple dominant, as pale tints; orange and red are kept for dissonances. What the user
  corrects is `readings` in the piece's settings, with a checksum that shows when the notes changed.
  The chord that was clicked last colors its music (`.tint`, `select`) in the harmony staves and the score, until a click in the score or Escape.
- Harmony staves: `Reduction.reduce` takes the chords from `Harmony` and gives each chord's pitches once, and the
  dissonances: notes outside the chord, and sevenths. Each is followed in its own track to where it resolves, or to
  another track that takes over at the same moment (a dashed arrow). `clashes` are the tritones and augmented fifths
  inside a chord, which get a bracket; both notes count as dissonances. `tests/reduction.js` has a passage for each kind.
  `staves.js` draws its own SVG, with glyphs taken from abcjs, at the times and places of `Editor.lines()`, so it never
  touches the score's layout. In panorama it is pinned in `#staves` and as large as the score; `Staves.fit` finds
  the zoom at which both fit. In pages `Numerals.makeRoom` leaves room for it. Arrows stop beside notes, never on them. A pitch
  that repeats before it resolves has one arrow, from the last time, by request (`arrows`).
  Colors are by staff, by request, with a swatch at each staff (`choose`, `swatches`). A note of up to four staves is striped.
  Dissonances are ringed, orange or dashed red, so `COLORS` must stay clear of both; eight colors, then they start over.
  A selection reaches it as the `selection` event; `Editor.select` goes the other way.
- Ideas: the board (`ideas.js`) belongs to no piece and works while the host is closed. `src/ideas.rs` keeps one file per idea, in
  `RAVEL_IDEAS` or the user's application data; the format is at the top of `ideas.js`. `Ideas.keep` takes one from anywhere. Deleted
  ones can come back until Ravel is opened again. Claude can read and change the board while its switch is on, as the user asked, but never gets recordings or `heard`. `sound.js` plays notes without the host.
- Headings, notes and folders are added from the board's right-click menu (`boardMenu`), where it was clicked, by request.
- Folders on the board are `folders` and `homes` (which idea is in which) in its file. Each is a board of its own, and `places` count from its top left,
  so `moveTo` gives what it moves a new place. Searching (`flow`) shows ideas of all folders in rows and must not save places. Deleting a folder keeps what is in it.
  `layout` and `setLayout` are the whole arrangement, for one step to undo. `tests/drivers/folders.js` tries it.
- An opened idea with beats is the page's piece (`sketch.js`): `exchange` in `index.html` puts it in the place of the score, and `Sketch` stands in
  for the host, through `Transport.stand`. So whatever works on a score works there without code of its own; keep it that way, and hide what makes
  no sense with one track (`body.sketch`). What the real host says waits in `Sketch.holds` until `leave`. The score and its undo steps come back
  as they were; each idea keeps its own until Ravel is closed. Its look is `view` in its file, in the format of `settings.js`; `edited` says that the user wrote in it.
  Here, and only here, edits are saved without another click, as the user asked to edit ideas. `tests/drivers/sketch.js` tries it. Half an hour of music takes about a second to draw again.
- An idea over the score (`laid.js`) is drawn by abcjs as a part with `idea` set, first in `Score.toABC`, so its notes stand over the
  score's beats. `view.voices` and `view.map` leave it out, so nothing that edits or counts tracks sees it; `view.over` has it, and
  `view.drawn` has all voices as abcjs counts them. `dress` then cuts its staves to its bars. Only in panorama. The piece's settings keep `{ id, at, shift, speed, part }`,
  never notes. All ideas share these staves, so they can't overlap. Teal is the user's own: ideas and takes.
- Ideas last up to half an hour, as the user improvises for minutes, so never draw a whole one on a card or over the score. A card shows four bars, a free
  idea is drawn as it is scrolled, and 16 bars lie over the score until the user chooses others (`part`, in bars). `Laid.list()` gives that part as `idea`,
  and the rest as `idea.whole`. Recordings are saved in pieces. `tests/drivers/long-ideas.js` tries all this.
- An idea played freely is `free`: its notes are in seconds (960 ticks each), so it is drawn by `strip`, not engraved, and can't lie over a score.
  `tap` in `ideas.js` gives it beats through `Listen.tapBeats`, always from `heard`, so it can be tapped again. Claude does the same with
  `set_idea_beats`. `find` asks `Listen.learnBeats` instead, which is right about half the time, so **½**, **×2** and tapping stay beside it. Recording on the board (`Listen.start({ board: true })`) is always free. `#take` moves between the score and the board with `Ideas.open`.
- Directions for Claude (`directMenu` in `laid.js`) are saved with the idea, in its own ticks, so they follow it to other bars and pieces. Claude gets
  them with the notes from `read_idea`, which without `idea` tells only of those over the score, and doesn't count as
  reading the score (`seen`). Orchestrate only fills in the request. The parts come through `write_music`.
- Accidentals: `Score.setSigns` decides them for a whole staff, and marks each head `needed` or `courtesy` (a reminder after the letter was altered in
  this bar or the one before, in any octave or voice; without parentheses). The page, the harmony staves, the coming note (`signOf`) and the MusicXML file
  all use it; never work them out elsewhere. `tests/courtesy.js` has the rules.
- Selecting: `aim` in `editor.js` picks a note, then a marking, then the bar.
  `Score.markings` lists every marking as a sign with the notes it covers and how to
  erase it; `measure` ties signs to what abcjs drew.
- Ties: a tied note is one note in the host. `tie` cuts it where a tie is drawn (`tiesOf`), or joins two; `cutNote` says which
  articulations belong to its start or end. `FIXED` lists signs that can be selected but not deleted, and the reason shown.

## Claude

```
Claude app ── stdio, MCP ──> ravel --mcp ── private socket ──> Door (src/claude.rs) ── IPC ──> web/claude.js
```

- `src/claude_tools.json` describes the tools to Claude, and `web/claude.js` carries them out in the
  page, so that Claude sees what the user sees. Both must name the same tools, and
  `assets/claude-extension.json` lists them for the installer.
- **Give Claude every new feature too.** The user wants Claude to be able to do anything the user can do in Ravel. So a feature isn't
  finished until a tool covers it, with one step to undo, and a check in `tests/drivers` uses it. What stays with the user: the Claude
  switch, recording, hearing or deleting recordings, and quitting or relaunching the host.
- The Claude switch is off each time the app opens, and the page tells nothing while it is off.
  The user asked for this, as notes that Claude reads leave Ravel. Never remember it.
- The helper opens no window, writes only MCP to stdout, and must not install the panel.
- `rmcp` speaks both the older protocol, with a handshake, and the one of 2026-07-28, without.
- `scripts/bundle.sh` puts the same program into `Ravel.mcpb`, which the Claude app installs.
- Claude's changes, as the user chose: straight into the score as one undo step, in yellow until kept, with Play, Undo and
  Keep in `#strip`. `Editor.propose` and `takeBack` do it; the step in `undo` carries its `change`. Taking back leaves alone
  what the user changed since. Yellow is only for this.
- `write_music` takes whole bars in the words of `read_music`. `web/writing.js` reads them and matches them with the old
  notes, which keep what the words leave out. Claude must have read a bar with notes as it is now (`seen` in `claude.js`).
  `tests/drivers/writing.js` goes through all of it.
- Reading is what the user waits for, so keep answers short and steps few. `look_at_piece` brings the selected bars and where each track plays.
  Each `read_music` has a number (`readings` in `claude.js`), and with `since` the next one holds only what changed. Several conversations share
  the page, so never leave out something only because `seen` has it. `tests/drivers/reading.js` checks it.
- Changes other than notes are `{ k: "do", run }` steps in `undo` (`proposeDone`), or `track-…` ones (`proposeTracks`). They show in `#strip`
  and count as Claude's changes too. `tests/drivers/conducting.js` and `managing.js` check them.
  A step puts a value back only if it is still what Claude set (`swap` in `conducting.js`).
- The helper sends its version, and `look_at_piece` says so if the page is another one, as the Claude app keeps an older helper until it is installed again.
- New tools reach the Claude app only when the user installs `Ravel.mcpb` again, so raise the version in `Cargo.toml`.
- `tests/claude.js` stands in for Claude; the `claude` check runs it against the page.

### The conversation in the window

`web/chat.js` (panel beside the score, and "Ask Claude" in the right-click and chord menus) ── IPC ──> `src/chat.rs`
── stdin, stdout ──> the user's own Claude Code ── MCP ──> `ravel --mcp`, as above.

- The user prefers the normal Claude app, so that is the default: `chat::new_chat` opens a `claude://` link that fills in a
  new chat but doesn't send it, and `add_to_app` opens the `Ravel.mcpb` inside the app. The panel's own conversation is
  the alternative; `localStorage.talk` remembers the choice.
- The user chose Claude Code over an API key. Anthropic doesn't let other apps offer a claude.ai sign-in or handle its
  credentials, so Claude Code must stay unmodified and the user signs in to it in Terminal. Never add a sign-in to Ravel.
- It is started without its own tools, the user's settings or a saved session. `MAX_MCP_OUTPUT_TOKENS` is high because it
  writes longer answers from tools to a file, and notes must not reach the disk. Check this again when changing the options.
- One process is one conversation, in memory only. `run` numbers them, so that late words from an old one are dropped.
- `tests/claude_code.js` stands in for Claude Code in the `chat` check.

## Windows and CI

- `clipboard_windows.rs` and `process_windows.rs` replace their macOS namesakes; `holder.rs`
  has both. Windows uses a pipe where macOS uses a pseudo-terminal, and `uds_windows` for the socket.
- `tests/fake_windows.rs` is both `fake.swift` and `testboard.swift`. Windows has no private
  clipboards and its web view stalls in hidden windows, so there `tests/run.sh` runs only with `CI` set.
- `.github/workflows/ci.yml` tests pull requests on both systems and, after a merge, tests
  `main` again and builds both apps as artifacts. `main` requires the check "All tests passed";
  that rule is in `.github/protect-main.json`, which is imported by hand in the repository's settings.
- Not confirmed on Windows: where Instrument X and its scripts folder are (`config.rs` searches
  likely places), and whether its output reaches a pipe promptly. If it doesn't, opening
  Instrument X before Ravel uses clipboard mode, which doesn't need it.

## Protocol

- Out: `@@IXS{json}IXS@@`, ASCII only. `t` is `meta`, `track`, `pos`, `link`, `diag` or `ack`.
- In: `@@IXE{"id","ops","reply"}IXE@@`; `reply` is `print` or `clipboard`. Ops: `set {i,from,to}`,
  `del {i,from}`, `add {i,to}`, `play {at?}`, `seek {at}` (if `meta.seek`), `stop`, `read`, `open {i,name}` (shows that track),
  `settings {was,piece,tracks:[{i,was,settings}]}`; `was` is the id it replaces, or null.
  `track-new {name,like?,likeName?,rename?: {i,was,to}}`, `track-name {i,was,to}`, `track-del {i,key,name,notes}` and `track-back {key}` are sent alone; the ack's `at` is the
  track's number. `like` is a track to copy without its notes. `meta.arrange` says whether the host can do this (2: also `rename`, 3: also `track-name`).
  `explore` is answered with a `found` message, which must hold no music or names.
- `meta.protocol` is 2. The page sends nothing to an older panel and asks for a Rescan.
- Articulations have our own names (`pizzicato`, `sul-tasto`); `ARTICULATIONS` in the
  panel translates them. Never use a host's names in `web/`, except on the buttons.
- Note: `[on, off, pitch, lyric, articulations[], group, dynamic 0..1|null,
  [dBstart, dBmid, dBend]|null, spelling -1|0|1|null, voice 1..4|null]`. Times are ticks, 960 per quarter.
- `from` is the whole old note: the script finds notes by value and reports an error if
  the note has changed since.

## Instrument X facts (1.1.1)

- Scripting is Synthesizer V's `SV` API on an **ES5** engine: no `let`, arrows or
  template strings in the panel. Docs: https://resource.dreamtonics.com/scripting/
- Bundle id `com.dreamtonics.instx.pro`. After changing the script, choose Rescan.
- The panel script doesn't run until the scripts tab has been shown (seen by the user). The
  docs give no autostart, so the app asks for it.
- **Scripts can't choose a track's instrument.** The user listed every function in the real app with `explore`
  (**Shortcuts > Troubleshooting**): none does it, and `getVoice()` holds only `singers` and `performanceDirection`.
  A new track says "Select an instrument…". Copies keep the voice in Synthesizer V, so `track-new` copies a track of the
  same instrument if there is one. Scripts can't set a track's place in the list either.
- Not in the docs but there: `setCurrentTrack` and `setCurrentGroup` on the editor, `SV.performanceDirections`.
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

- The app was called Sheet Music at first. Data saved in projects still has keys that start
  with `sheetMusic`; keep them. Installing removes the old `SheetMusicPanel.js`.

## Rules

- **Stay open to other DAWs**, such as Logic. What only Instrument X has belongs in the
  panel script or the Rust side; notes, names and settings stay neutral.
- **Don't open windows on the user's screen.** They interrupt the user's other work. Tests
  and `--picture` run hidden and take no focus. Leave `cargo run`, `--open`, `SHOW=1` and
  the VS Code launch setups to the user unless they ask.
- **Never write score data to disk.** The user asked for this explicitly. There are three exceptions. One, the user's choice, is ideas
  on the board, with their recordings (`src/ideas.rs`). Never add to them by themselves, without the user's click. The other is Export, which
  the user asked about: it writes only when the user starts it and picks the place, each time. Keep no copy and don't remember the place. The third
  is Save audio, which the user asked for: in the same way, a recording with the notes heard in it.
- Never test against the user's open project, scripts folder or clipboard. Debug builds
  read `RAVEL_*` overrides (`src/config.rs`); `tests/run.sh` sets them all.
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
- whether settings, chosen voices and accidentals survive saving and reopening a project

- adding and removing tracks: whether a copy keeps its instrument, and whether a removed one comes back whole
- Claude through the real Claude app, and installing `Ravel.mcpb`
- the conversation in the window with a signed-in Claude Code
- choosing the sound output and the microphone in Settings, and its item in the Mac's menu: tried only in Chromium with made-up devices
- recording a piano with a real microphone, tapping the beats, and Fix delay, all tried only in Chromium with made-up takes. The user has reported a delay after recording on the Mac, so the microphone itself seems to work, in
  `Ravel.app`. Debug builds carry `assets/source-Info.plist` inside, so that `cargo run` has a microphone too; that is untried on a Mac
- the window of Export that asks where to save (compiled for both systems, never opened)
- directions for an idea, and how well Claude orchestrates one
- ideas: the folder, sound in the web view, and whether laid ideas are saved with the project
- Claude adding and naming instruments, changing settings and chords, and working on the board of ideas
- Claude's changes, and how many notes the host confirms within 4 seconds (`MOST` in `editor.js`)

Also untested: printing, dark mode, Intel Macs, macOS's paste permission prompt.

Known limits: at most four voices per wind track and two per other track, only the first tempo is shown, hairpins across notes
are a level per note, no lyric entry or copy and paste, no reordering tracks or changing
meter or tempo.

## Next

1. Confirm the list above in the real app, with a copy of a project.
2. Signing and notarizing (needs an Apple Developer account), and an Intel build
   (`rustup target add x86_64-apple-darwin`). The bundle id is a placeholder.
3. Try the Windows build with the real Instrument X. It has no icon yet.

The older Python version is in `~/Instrument X Sheet Music` and can go once this app is
confirmed. It uses the same panel script.
