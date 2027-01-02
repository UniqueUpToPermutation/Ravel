<div align="center">
<img src="docs/icon.png" width="128" alt="">

# Ravel

**Live, editable sheet music for [Dreamtonics Instrument X](https://dreamtonics.com/instrument-x/).**

See your project as a score while it plays, and edit it as one.

[![CI](https://github.com/UniqueUpToPermutation/Ravel/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/UniqueUpToPermutation/Ravel/actions/workflows/ci.yml)

</div>

![An orchestral score in Ravel during playback, with a line marking the current position](docs/score.png)

Ravel opens next to Instrument X and writes out every track as notation. Change a note in
either one and the other follows.

> [!NOTE]
> Ravel is young. It is tested against a simulated Instrument X, and editing in the real one
> is still being confirmed, so **try it on a copy of your project**. The Windows version has
> never been run with the real Instrument X.

## What it does

### Edit like a score

Click a note, a marking or a bar. Shift+click extends the selection over more bars and staves.
Then transpose it, change its rhythm, or add articulations, dynamics and hairpins. Undo takes it all back.

![Two bars of horns and violins selected, each voice in its own color, under the Notations buttons](docs/select.png)

### Draw notes as bars

Press **R**, and the bar under the pointer becomes a piano roll on its staff. Drag to draw a note as long as you like,
drag an end to change its length, or its middle to move it. The other bars stay as notation.

![A bar of the violin part as a piano roll, in the middle of the score](docs/roll.png)

### Voices where they belong

Staves are in the order of an orchestral score, whatever the order of the tracks. Violin I and Violin II each have
their own, and overlapping lines become separate voices. For another voice on the staff of Violin I, name
its track **Violin I.2**. Woodwind and brass get one voice per player, so four horns are
written on two staves, the higher pair on top. Double basses are written an octave above their sound, as usual.

![Four horn voices on a treble and a bass staff](docs/horns.png)

### Keep your ideas

Choose **Ideas** at the top left for a board of musical ideas, shared by all your pieces. Arrange the cards as you like, and
right-click an empty spot to add a heading, a note or a folder there. To make one, select some bars and choose **Keep as idea** in the Home tab, or sing or play one with **Microphone** in the Note Input tab.

Folders keep them sorted. Drag a card onto a folder, or choose **Move to** on it, and double-click the folder to open it.
Folders can lie in folders. **Find an idea** looks in all of them, and deleting a folder keeps its ideas.

To catch an idea quickly, choose **Record** on the board, also with no project open, and play freely. Drag along the strip on its card to hear any place of the recording. Later, open the idea and choose
**Find the beats**, and Ravel writes it down in bars. Free playing is hard to follow, so check the result: **½** and **×2** correct
the tempo, and with **Tap the beats** you hear it again and tap along.

An idea with beats opens like a score of its own, in panorama or pages, with the same tools for writing, marking and playing it.
Your changes are saved on the board as you make them, and show wherever the idea lies over a score.

![Cards with a few bars of music each, under the headings Slow movement and Dance](docs/ideas.png)

**Lay an idea** over your score from any bar. It stands above the instruments in teal, moved to the score's key, while
you write the parts below it. You can change its key and speed, or copy all of it or just one line to an instrument. Of a long improvisation, only the beginning shows. Choose **Bars** for
another passage.

![A piano idea in teal above the last four bars of a small orchestral score](docs/idea-over-score.png)

Choose **Directions for Claude** to say how the idea should be orchestrated, for all of it or for some bars, such as
"Strings alone, very soft". They stay with the idea. **Orchestrate** opens Claude with the request filled in. Claude
writes the parts into your score in yellow, for you to play, keep or undo. It sees only ideas that lie over the score,
and only while the Claude switch is on.

![Two directions above a piano idea, and the parts for five instruments below it in yellow](docs/directions.png)

### See the harmony

Tick **Roman numerals** in the View tab for a bar of Roman numerals over the score, colored by what each chord
does in its key. Ravel finds major and minor keys and the dorian, phrygian, lydian and mixolydian modes. Changes of key are marked, and chords Ravel isn't sure about are gray. Click one to color
its music below and to choose another reading.

Tick **Harmony staves**, or press H, for two staves above the score with every instrument reduced to its chords.
Notes have the color of the instrument that plays them, as shown by the swatch at each staff. Dissonances are ringed: in orange,
with an arrow to the note they resolve to, or in dashed red if they don't. That includes dissonances inside a chord: its seventh,
and a tritone, which has a bracket. Click one to see what it is and who plays it.

### Ask Claude about your piece

Turn on the **Claude** switch at the top right, and Claude can read the open score: its notes, its chords and the
bars you selected. Ask it to write something, and it goes straight into the score, marked in yellow. Play it, then
**Keep** or **Undo** it. It can do nearly everything you can in Ravel: add,
remove and rename instruments, play the piece, show you bars, correct chords, change settings and work with your board of ideas. [Set it up](#connect-claude) once first.

Right-click a bar or a selection, or click a chord in the harmony bar, and choose **Ask Claude**. A new chat opens in
the Claude app. Or talk in a panel beside the score, where bars that Claude mentions are links.

### Play from any bar

Right-click a bar and choose **Play from here**. The playhead glides along with Instrument X.

![The Play from here menu, open on a bar](docs/menu.png)

### Pages or panorama

Work on one endless staff, or switch to pages and print them. **Export** in the Home tab saves the score as MusicXML,
which MuseScore, Sibelius, Dorico and most other notation programs open.

![The same score laid out as a printed page with its title](docs/pages.png)

## Getting started

1. Save your work and quit Instrument X.
2. Open Ravel. It adds its panel script to Instrument X, then opens Instrument X for you.
3. In Instrument X, open the **scripts tab**. The score appears.

If Instrument X was already open, Ravel still connects, but the score updates only when you
edit or click **Refresh**, and the playhead doesn't move. Click **Relaunch for live updates** to fix that.

### Connect Claude

1. Get the [Claude desktop app](https://claude.com/download) and sign in.
2. In Ravel, click **Ask Claude** at the top right, then **Add Ravel to the Claude app**, and choose **Install** in the
   Claude app. You do this once.
3. Turn on the **Claude** switch. It is off again each time you open Ravel.

**Ask Claude** then opens a new chat in the Claude app that starts with the bars you clicked. Add your question and send it.

The conversation can also be in a panel in Ravel: click **Ask Claude**, then **Talk in this panel**. That needs
[Claude Code](https://code.claude.com/docs/en/setup); run `claude` once in Terminal to sign in. Ravel doesn't save the
conversation, and it ends when you close Ravel.

To use Ravel from Claude Code itself, run this once:
`claude mcp add --scope user ravel -- /Applications/Ravel.app/Contents/MacOS/ravel --mcp`

### Useful keys

On Windows, use Ctrl for Cmd and Alt for Option. **Home > Shortcuts** lists them all.

| Key | What it does |
|---|---|
| Space | Play from the playhead, or stop |
| P | Play from the selection |
| Cmd+← → | Move the playhead a bar back or forward, also while playing |
| Home, or Cmd+Shift+← | Move the playhead to the start |
| I | Add or remove instruments |
| N | Turn note input on or off |
| M | Record: sing or play the piano from the caret on, in time with a click, or freely. Ravel then finds the beats by itself, and **½**, **×2** and **Tap the beats** correct them. Drag along the strip to hear any place, and click a note to hear what else it may have been. Then add them to the score. **Record from here** in a bar's right-click menu does the same |
| R | Turn the piano roll on or off |
| A–G | Write a note; add Shift to add it to the chord |
| 2–7 | Note length, from a 32nd to a whole note |
| Option+1 to 4 | Choose a voice |
| L | Break a tied note, or tie a note to the next one of the same pitch |
| Delete | Remove the selected notes or marking. Click a slur, tie, dynamic, hairpin or any other marking to select it |
| ↑ ↓ | Move by step; add Shift for a semitone, or Cmd for an octave |
| Drag a note | Change its pitch, along with any other selected notes |
| Cmd+Z | Undo |

The scroll wheel zooms, and dragging with the right button moves the score, also a little past its edges.

### Good to know

- The key, clefs and other view settings are kept inside the Instrument X project, so save
  the project to keep them.
- To add or remove an instrument, choose **Home > Instruments**. If the piece has no such instrument yet, choose
  the new track's sound in Instrument X.
- To change a clef, click a bar of that track first.
- To give every track its own staff, turn off **View > Combine players and voices**.
- Ravel never writes your scores to disk. Ideas are the exception: each is a file on your computer, with its recording if you sang
  it. **Show files** on the board opens them. The audio of other recordings is saved only if you choose **Save audio**, where you want it.
  That file also holds the notes Ravel heard and your corrections. Edits travel through the clipboard, which is put back afterwards.
- What Claude reads while its switch is on leaves Ravel: it becomes part of your conversation with Claude, and is kept with it.

## Building it

You need [Rust](https://rustup.rs). The tests also need [Node.js](https://nodejs.org) and, on a
Mac, the Xcode command line tools.

| Command | What it does |
|---|---|
| `cargo run` | Start the app and install its panel script in Instrument X |
| `tests/run.sh --open` | Try it with a simulated Instrument X, which is safe to experiment with |
| `tests/run.sh` | Run every check, without opening a window (on Windows, only on a CI machine) |
| `tests/run.sh --readme` | Take the pictures on this page again (Mac only) |
| `scripts/bundle.sh` | Build the app into `dist/` |
| `scripts/build-and-open.sh` | Build the app and open it, once Ravel and Instrument X are closed (Mac only) |

In VS Code, the same things are under **Run and Debug** and **Terminal > Run Task**.
Cmd+Shift+B builds the app and opens it.

| Folder | What's in it |
|---|---|
| `web/` | The notation page and the editor |
| `src/` | The app: its window, and the connection to Instrument X |
| `panel/` | The script that runs inside Instrument X |
| `tests/` | The checks and the simulated Instrument X |

### Pull requests

GitHub tests every pull request on macOS and Windows. After a merge to `main` it builds both
apps: open the run under **Actions** and download them from **Artifacts**. They aren't signed
yet, so macOS and Windows warn before opening them.

To block merging when a test fails, import `.github/protect-main.json` once under
**Settings > Rules > Rulesets > New ruleset > Import a ruleset**.

## Credits

Notation is drawn by [abcjs](https://www.abcjs.net) (MIT; see [its license](web/abcjs-LICENSE.md)).
The piano that you hear while you enter notes, and when Ravel plays a take or an idea, is from the [Salamander Grand Piano](https://archive.org/details/SalamanderGrandPianoV3) by Alexander Holm ([CC BY 3.0](https://creativecommons.org/licenses/by/3.0/); see [what was changed](web/piano-LICENSE.md)).
Singing is heard by [SwiftF0](https://github.com/lars76/swift-f0) (MIT; see [its license](web/pitch-LICENSE.md)), and a piano by [Transkun](https://github.com/Yujia-Yan/Transkun) (MIT; see [its license](piano/Transkun-LICENSE.md)), on your computer.
Ravel is an independent project, not made by Dreamtonics.
