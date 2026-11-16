# ChopDeck

ChopDeck is a beat-making instrument that runs in a web browser. You upload a song, cut pieces of it ("chops") onto eight pads you play from the keyboard, build drums and melodies under them, record a performance, and export audio and MIDI files that open in any music program (DAW).

It is built for a desktop or laptop with a keyboard. Nothing is uploaded anywhere: your songs and projects stay in your own browser.

## What you can do

**Chop** (press `1`)
- Upload an MP3 or WAV. ChopDeck draws the waveform and estimates the tempo and key.
- Press `A S D F J K L ;` while the song plays to drop a chop on that pad, or click **Find samples** to fill all eight pads from random places across the song. Star a chop to keep it when you search again.
- Shape each chop: trim, pitch, volume, high-pass and low-pass filters, attack, release, reverse.
- Three play modes: One-shot (plays once), Gate (plays while held), Loop (repeats until interrupted).
- **Sync** plays a chop at the project tempo without changing its pitch. **Song pitch** shifts every chop from a song without changing its speed.

**Sketch** (press `2`)
- **Drum rack:** five to seven drum channels on a step grid, played with `Z X C V B N M`. Five grooves (rhythms) and five kits (sounds) that can be mixed freely. Swap in your own drum samples. Swing for the drums.
- **Instrument rack:** up to four built-in instruments (piano, electric piano, organ, pad, pluck, lead, bass, bell) that play chords. A MIDI keyboard can play them.
- **Patterns** are four bars long, with four variations (A to D). By default bars 1–2 repeat; switch that off to make bars 3–4 different.
- **Piano roll** for every channel: draw, move, resize, select several notes, copy and paste, scale highlighting, and ghost notes from your other instruments.
- **Performance:** record your pad playing over the loop (4 or 8 bars), then edit the notes. Drum keys and MIDI notes are recorded too.
- **One grid** for everything: 1/2, 1/3, 1/4 or 1/6 of a beat or of a step, so triplets work everywhere.

**Export** (press `3`)
- One ZIP with a WAV for each chop and drum sound, MIDI files for drums, instruments and the performance, a preview of the beat (WAV or MP3), and a plain-language guide to loading it all in your DAW.

Projects save automatically in the browser. **Download backup** makes a single file with the project and its audio that can be restored later or on another computer.

## Keyboard

| Keys | What they do |
|---|---|
| `A S D F J K L ;` | Play the eight pads |
| `Z X C V B N M` | Play the drums (in Sketch) |
| `Space` | Play / stop. `Shift+Space` stops every sound |
| `R` | Record a performance |
| `1` `2` `3` | Chop, Sketch, Export |
| `Cmd/Ctrl+Z`, `Shift+Cmd/Ctrl+Z` | Undo, redo |
| `Cmd/Ctrl+A` `C` `V` `X` `D` | Select all, copy, paste, cut, duplicate notes |
| Arrow keys | Move selected notes; `↑ ↓` transposes, with `Cmd/Ctrl` or `Shift` by an octave |
| `Delete` | Delete selected notes |
| `Esc` | Close the piano roll or clear the selection |

Right-click a note to delete it. Right-click a channel's green light to hear only that channel.

## Running it

You need [Node.js](https://nodejs.org) (the LTS version).

```bash
npm install
```

```bash
npm run dev
```

Then open `http://localhost:5173` in Chrome or Edge. On a Mac you can also double-click **Start ChopDeck.command**.

Other commands:

| Command | What it does |
|---|---|
| `npm test` | Runs the automatic checks |
| `npm run build` | Checks the code and builds the app into `dist/` |
| `npm run preview` | Serves the built app |

Opening `http://localhost:5173/?diag=1` and clicking **Run all** runs seven timing and sound self-tests in the browser.

To put the app online, see [HOSTING.md](HOSTING.md).

## Browser support

Developed and tested in Chrome. Edge uses the same engine. Safari and Firefox have compatibility fixes but have not been fully tested. MIDI keyboards need Chrome, Edge or Firefox.

## How the code is organised

```
src/
  engine/       Everything that makes sound. Knows nothing about the screen.
  model/        The project's shape and the rules for editing it (pure functions).
  store/        The one shared project, with undo and redo, plus screen-only state.
  bridge/       Connects the store to the engine: keyboard, recording, MIDI, export runs.
  export/       Builds MIDI files, the export file list, the README and the ZIP contents.
  persistence/  Saving to the browser's database, backups and restore.
  ui/           The screens: chop/, sketch/, export/, chrome/ (top and bottom bars), diag/.
  workers/      Background work (waveform drawing data).
```

A few rules the code keeps to:

- **The engine is separate from the interface.** The interface calls the engine; the engine never reads interface state.
- **Timing comes from the audio clock.** A scheduler books every note a fraction of a second ahead on the Web Audio clock, never with screen timers.
- **Playback and export share one path.** Both read the same list of timed notes and use the same sound code, so an export sounds like what you heard.
- **One list of notes per channel.** The drum rack and the piano roll are two views of the same data.
- **Everything loaded is checked.** Saved projects and backups are validated and upgraded before use; a damaged project is set aside, not overwritten.

## Built with

TypeScript, React, Vite and Vitest, with Zustand (shared state), zod (data checks), idb (browser storage), fflate (ZIP files) and lamejs (MP3). All drum and instrument sounds are generated by the app's own code; no sample packs are included. Licences are listed in [CREDITS.md](CREDITS.md).

## More documents

- [PLAN.md](PLAN.md): the full specification and the milestone history.
- [design_handoff_chopdeck/](design_handoff_chopdeck/): the original design brief and interactive prototype.
- [HOSTING.md](HOSTING.md): putting the app online.
- [CREDITS.md](CREDITS.md): libraries and licences.
- [CLAUDE.md](CLAUDE.md): working instructions for the AI assistant that built the project.
