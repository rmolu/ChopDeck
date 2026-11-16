# ChopDeck — Technical Specification & Phased Roadmap (revision 2)

> On approval this document is saved, unchanged, as `PLAN.md` in `/Users/molu/Projects/ChopDeck/`. No application code is written until then.
> It is written so a fresh AI session (e.g. Opus 5.5) can build the app one milestone at a time without inventing behaviour. Where this document is silent, the builder asks the owner instead of guessing.

## 0. What changed in revision 2, and why

| # | Change | Why |
|---|---|---|
| 1 | Timing promises are now stated honestly, with exact rules for stop, seek, tempo/pattern/kit changes, late scheduler wake-ups, browser pauses and computer sleep (§6.4). | A scheduler reduces timing problems; it cannot make them impossible. Rules beat promises. |
| 2 | Every drum channel is either **One-shot** (sample always plays in full) or **Hold** (note lasts exactly as long as drawn). 808 is Hold by default (§6.5). | The old rule made a one-step 808 behave differently from a two-step one. |
| 3 | Loop pads are **hold-to-loop**. Recording **layers** onto the existing take, is buffered as one "take", and has exact boundary and quantize rules. Every key press gets a unique trigger ID. There is an "all sounds off" action and lost-focus handling (§6.6, §6.7). | Removes stuck notes and ambiguous recordings. |
| 4 | **Backup and restore** (a downloadable `.chopdeck` file containing the project and all source audio) arrives with saving, in Milestone 5. "All changes saved" only appears when it is true (§8). | Browser storage can be wiped; it is not a backup. |
| 5 | Export is described as an **audio + MIDI package**, not a DAW project. Swing, 808 vs drum MIDI, pattern coverage, what is "printed" into samples, and loop-chop length are all specified (§10). | Prevents doubled 808s and surprises in the DAW. |
| 6 | Live playback and export now share one **project → timed events** converter as well as the voice code (§6.3). Generated drums are reproducible. Metronome never exports. | Guarantees the export matches what was heard. |
| 7 | **One note model**: channels store a list of note events from day one. The drum rack and piano roll are two views of that list. Chords later only relax one rule; no second model, no migration (§7). | Avoids two editable copies of the same music. |
| 8 | A **total memory budget**, with rules for loading, clean-up and cancelling (§9). | A per-file limit alone does not stop the tab running out of memory. |
| 9 | **Smaller milestones**, starting with a technical proof. A clear line between the **first usable version** (Milestones 0–9) and the **expanded release** (10–14). Undo/redo and keyboard accessibility move to Milestone 1 (§12). | Earlier proof of the risky parts; earlier safety net. |
| 10 | Launching, offline use, keyboard routing (including the M key), root notes, validation of saved/imported files, filter safety, supported browsers, and git vs. music backups are all defined (§5, §6.5, §6.6, §7.3). | Closes the remaining gaps. |

---

## 1. Context and decisions already made

ChopDeck is a desktop-first browser instrument: upload a song, chop it onto 8 keyboard pads, build a drum groove, record a short performance, export audio + MIDI. It runs entirely in the browser: no server, no accounts, no running costs.

Today the repository contains only the design handoff (`design_handoff_chopdeck/README.md` = written spec; `ChopDeck.dc.html` = clickable prototype with simulated audio). No app code, no git repository. The owner is not a developer.

**Owner decisions (final; do not re-ask):**

| Topic | Decision |
|---|---|
| Drum sounds | Generated in-app for kicks/snares/hats/808s; bundled free (CC0) recordings for claps/percussion, added in the expanded release after the owner approves the exact sources. |
| Chords & built-in instruments | Prototype behaviour first (one note per step). Chords + 2–3 instruments later (Milestone 14), design shown first. |
| Sync to BPM | Vinyl-style speed change first; pitch-preserving stretch later (Milestone 13). |
| Pad overlap | Switchable. Default: a new pad cuts the previous one. |
| Re-recording | **Layers on top** of the existing performance. One Undo removes the whole take. |
| Loop pads | **Press to loop** (owner decision, 15 Nov 2026, replacing hold-to-loop): one press starts the loop and it repeats until interrupted: the same pad pressed again, another pad (Overlap off), Stop, or all-sounds-off. Letting go of the key does nothing. A recorded loop note ends where it was interrupted. |

---

## 2. Feasibility — honest assessment

**Low risk:** decoding MP3/WAV, drawing waveforms, seeking/zooming; playing chops from keys with pitch, filters, fades, reverse, loop; a 16-step sequencer with swing and velocity; piano roll on shared data; writing WAV, MIDI and ZIP; local saving.

**Medium risk (needs the rules in this document):**
- **Timing.** Under normal conditions notes are placed on the sound card's clock to within a fraction of a millisecond. This is *not* an unconditional guarantee: if the browser freezes the page for longer than the look-ahead window, or the computer sleeps, notes will be missed. §6.4 defines exactly what happens then (notes are dropped, never bunched or shifted; long gaps stop playback cleanly).
- **Recording feel.** Depends on the machine's audio delay; we compensate using the delay the browser reports.
- **BPM detection.** Often right, sometimes half/double or wrong; always editable.
- **Export matching playback.** Solved structurally (§6.3) and checked automatically (§11).
- **Memory.** Decoded audio is large (about 23 MB per stereo minute). Managed by a budget (§9).

**High risk → deferred to the expanded release:** pitch-preserving stretch, key detection, chords/instruments, bundled recordings (licence checks), MP3, Safari/Firefox polish.

---

## 3. Tech stack (plain language)

| Job | Tool | Why |
|---|---|---|
| App framework | **React + TypeScript + Vite** | Most common combination, so AI builders make the fewest mistakes. TypeScript catches wrong data shapes early. |
| App memory | **Zustand** | One shared notebook every screen reads, so rack, piano roll and export always agree. |
| Sound | **Browser Web Audio API directly (no Tone.js)** | Fewer layers. One small scheduler we fully control and can test. |
| Checking saved/imported files | **zod** | Describes the project's shape once; the same description checks files at load/import *and* generates the TypeScript types. |
| Waveform | **`<canvas>` + Web Worker** | Smooth drawing; heavy maths off the main thread. |
| BPM detection | **`web-audio-beat-detector`** (verify current docs at install) | Small, purpose-built. |
| Saving | **IndexedDB via `idb`** | Browser's built-in local database. |
| ZIP (exports and backups) | **`fflate`** | Small, fast, can build large files in pieces. |
| MIDI | **`@tonejs/midi`** | Reliable standard MIDI writer. |
| WAV | Own writer (~60 lines) | Simple format. |
| Styling / fonts | **CSS Modules + CSS variables**; `@fontsource-variable/geist`, `@fontsource-variable/geist-mono` | Exact prototype values defined once; fonts bundled so the app works offline. |
| Automated checks | **Vitest** (+ `fake-indexeddb` for storage tests) and an in-app **self-test page** (§11) | Logic is checked in seconds; real audio is measured in the real browser. |
| Expanded release only | `lamejs` (MP3), a stretch library chosen in Milestone 13 | Not installed before they are needed. |

No other libraries without asking the owner. No backend, no analytics, **zero network requests at runtime**.

---

## 4. Design: preserved, with these proposed additions

The prototype is the visual source of truth. Each addition below is shown to the owner in the running app during its milestone and only kept if approved.

| # | Addition | Why necessary | Milestone |
|---|---|---|---|
| D1 | Empty state ("Upload a song to start"); library starts empty | Prototype ships fake songs | 2 |
| D2 | Track BPM chip is editable, with ½ and ×2 | Detection can be wrong; Sync and capture length depend on it | 2 |
| D3 | Key chip is editable (pick from list); shows "—" until set | Auto-detection is deferred; used in export filename | 2 |
| D4 | Project name is editable; a small ▾ menu beside it holds **Download backup** and **Restore from backup…** | Prototype hard-codes the name; backup needs a home | 1, 5 |
| D5 | "Overlap" switch (same style as "Reverse") in the Chop header beside Capture/Perform and under "Sample pads" in Sketch | Owner decision | 4 |
| D6 | Messages: sound-locked hint, unsupported/too-large/undecodable file, storage problems, interrupted playback, missing file + **Relink** | Real files and real browsers fail | 2, 5 |
| D7 | Status bar right side: real sample rate · save state · backup state (§8.2) | Prototype text is static | 5 |
| D8 | Undo/redo by keyboard (Cmd/Ctrl+Z, Shift+Cmd/Ctrl+Z); no new buttons | README lists it as to-be-built | 1 |
| D9 | Waveform bars on canvas (same look) | Performance | 2 |
| D10 | **One-shot / Hold** two-option switch in the piano-roll header | Needed by the note-length rule (§6.5) | 7 |
| D11 | **Shift+Space = all sounds off**, shown as a key hint in the status bar | Safety action | 1 |
| D12 | Remove a song: small × on a library row (hover/focus), with confirmation | Needed to free memory and storage | 5 |
| D13 | Visible keyboard-focus ring on all controls (2 px accent outline, 2 px offset) | Basic accessibility | 1 |

**Deviations from the prototype/README (builder: follow this document; owner: these are the differences):**
- Loop pads stop on release (prototype: latched). Owner decision.
- LOOP button: prototype stores it but it does nothing. Here: in Sketch, on = repeat; off = play the performance length once, then stop. No effect in Chop.
- Recorded velocity: fixed 100 (prototype: random 96–120).
- Clicking a piano-roll key plays the channel **at that pitch** (prototype only flashes).
- Drum keys (Z X C V B N M) are active in Sketch only (prototype: everywhere). This is what resolves the M-key conflict.
- Per-pattern melodic MIDI files replace the README's single `{channel}_melody_A-D.mid` (§10).
- Keys are read by physical position (`event.code`) so non-US keyboards work.

---

## 5. Running the app, offline use, browsers, git

**5.1 How the owner launches it**
- **One fixed address: `http://localhost:5173`.** Both the development server and the everyday launcher use this exact address (`--port 5173 --strictPort`). Reason: the browser files saved work under the address; a different port would look like an empty app.
- While building: Claude starts the dev server and opens the Browser pane.
- Everyday use (from Milestone 1): double-click **`Start ChopDeck.command`** in the project folder. It builds the app if needed, serves it at the fixed address (or reuses it if already running), and opens the default browser. Closing its Terminal window stops it.
- Requires Node.js (current LTS). Milestone 0 checks `node -v` and, if missing, gives the owner the nodejs.org installer link and waits.
- Saved work belongs to **that address in that browser profile**. Another browser, a private window, or another computer starts empty; move work between them with a backup file (§8.3).

**5.2 Offline:** all code, fonts and kit sounds are inside the project folder; the app never contacts the internet. After the one-time `npm install`, it runs with no connection. An installable web-app version and optional free hosting are a later option (Milestone 12), not needed for offline use.

**5.3 Supported browsers:** first usable version: **desktop Chrome and Edge, version 130 or newer**, macOS and Windows. Other browsers see a one-line notice ("ChopDeck is tested on Chrome and Edge") and the app still tries to run. Safari 17.4+ and Firefox 128+ are tested in Milestone 12. No phones/tablets.

**5.4 Git checkpoints and rollback**
- `git init` (branch `main`) in Milestone 0. `.gitignore`: `node_modules/`, `dist/`, `*.chopdeck`, `.DS_Store`.
- After the owner approves a milestone: one commit with the message given in §12, plus a tag (`m0`, `m1`, …). Never commit a milestone the owner has not approved; never push anywhere unless asked.
- **Looking at or returning to an older version safely:** `git switch -c look-at-m5 m5` (a side copy; `main` is untouched). To undo a bad change on `main`: `git revert <commit>`. The builder must **not** run `git reset --hard`, `git clean`, or force anything without the owner's explicit yes after being told what will be lost.
- **Git is not a music backup.** Git stores the app's *code*. Songs, chops and beats live in the browser's storage and in `.chopdeck` backup files. Rolling the code back does not roll music back, and an older app version will refuse (not damage) a project saved by a newer one. **Download a backup before any rollback.**

---

## 6. Architecture (strict)

### 6.1 Layers

```
 UI (React)  ──reads/writes──▶  Store (Zustand: project document + UI state)
     │ live triggers                         │ one subscriber
     ▼                                       ▼
     └──────────────▶  Bridge  ─────▶  Audio Engine (plain TypeScript)
                                             │ events + pollable position
                         UI visuals  ◀───────┘
```

1. `src/engine/` imports nothing from React, the store or the UI.
2. The engine never reads the store. `src/bridge/engineBridge.ts` is the only file that knows both: it pushes a plain-data snapshot with `engine.sync(snapshot)` on every project change and forwards engine events to the store.
3. Key/pointer handlers call the engine directly, then update the store. Sound never waits for a re-render.
4. Every sound start/stop time is an `AudioContext.currentTime` value. `requestAnimationFrame` only draws. Timers only *wake* the scheduler; they never decide when a sound plays.
5. Moving visuals (playheads, step ring, flashes) are driven by one rAF loop that reads `engine.getPosition()` and writes to element styles through refs, not React state.
6. Live playback and export use the **same event converter** (§6.3) and the **same voice functions** (§6.5).

### 6.2 Folder layout

```
src/
  engine/
    index.ts            # public API (§6.8); the only file the bridge imports
    context.ts          # AudioContext, unlock, master gain -> limiter -> output, interruption detection
    buffers.ts          # audioId -> AudioBuffer registry, memory accounting, eviction (§9)
    timeline.ts         # PURE: snapshot -> timed events (§6.3). No Web Audio. Used live AND offline
    clock.ts            # lookahead scheduler; takes injected now() and VoiceSink so it is testable
    clockWorker.ts      # worker posting a tick every 25 ms
    songPlayer.ts       # linear song playback (Chop)
    recorder.ts         # count-in, takes, trigger IDs -> take positions
    liveSink.ts         # VoiceSink that creates real voices
    voices/padVoice.ts  voices/drumVoice.ts  voices/click.ts
    drums/synth.ts      # PURE: recipe -> Float32Array at 48 kHz (deterministic)
    drums/kits.ts       # kit manifest
    render/             # OfflineAudioContext: renderChop, renderDrum, renderPreview (uses timeline + voices)
    diag/               # self-test tap (AudioWorklet) and test runners (§11)
    math.ts             # PURE helpers: steps<->seconds, swing, knob->Hz/ms/gain, velocity curve
  model/   schema.ts (zod) · defaults.ts · patterns.ts (PURE note edits) · migrate.ts · limits.ts
  store/   projectStore.ts · uiStore.ts · history.ts (undo/redo)
  bridge/  engineBridge.ts · keyboard.ts · input.ts (trigger sources) · visualClock.ts
  persistence/  db.ts · autosave.ts · backup.ts · restore.ts
  workers/ peaks.worker.ts
  export/  wav.ts · midi.ts · zip.ts · noteMap.ts · package.ts
  ui/      tokens.css · chrome/ · chop/ · sketch/ · export/ · shared/ · diag/
public/kits/            # bundled CC0 samples + CREDITS.md (Milestone 10)
test-audio/             # generated test files
Start ChopDeck.command
```

### 6.3 One converter: project → timed events (`engine/timeline.ts`)

Plain language: one small piece of code reads the project and writes out a list saying "at this moment, play this sound, for this long, and it gets cut off here". The live player and the exporter both read that same list, so they cannot disagree.

```ts
type TimedEvent =
  | { kind:'drum';  id:string; tStep:number; channel:number; pitch:number; vel:number;
      endStep:number|null;   // Hold channels: when the note is released. One-shot: null
      cutStep:number|null }  // when the next note on the same channel cuts it. null = never
  | { kind:'pad';   id:string; tStep:number; pad:number; vel:number;
      endStep:number|null;   // gate/loop: note end. one-shot: null (plays region in full)
      cutStep:number|null }  // overlap off: start of the next pad event (any pad). null = never
  | { kind:'click'; id:string; tStep:number; accent:boolean };

eventsForWindow(s: EngineSnapshot, windowStep: number, opts:{ includePerformance:boolean; includeClick:boolean }): TimedEvent[]
```

Rules (all in this one file):
- Time unit is the **step** (16th note), fractional allowed. `windowStep` is an absolute integer step counted from the loop origin; the window covers `[windowStep, windowStep+1)`.
- Loop length `total = perfBars × 16`. Drum position `= windowStep mod 16`; performance position `= windowStep mod total`.
- **Swing:** a drum note on an odd step (1, 3, 5 …) gets `tStep += (swing/100) × 0.5`. Swing never applies to performance notes or the click. Because the shift is under half a step, an event never leaves its window.
- **Hold drum note:** `endStep = start + len` (unswung), limited to the next note start on that channel (looking across the bar line, using swung starts).
- **Every drum note:** `cutStep` = swung start of the next note on the same channel (a channel plays one voice at a time).
- **Pad note:** `endStep = start + len` for gate/loop pads; `cutStep` as above when `padOverlap` is false. Notes with `start ≥ total` are skipped; `endStep` is limited to `total`.
- Muted channels and empty pads produce no events. `cutStep`/`endStep` lookups scan at most one loop ahead.
- **Order** within a window: by `tStep`, then kind (`drum`, `pad`, `click`), then channel/pad index, then `id`.
- Seconds: live `time = anchorTime + (tStep − anchorStep) × stepDur`; offline `time = tStep × stepDur`; `stepDur = 60 / bpm / 4`.
- The click is produced only when `includeClick` is true. Exports always pass `false`.

`VoiceSink` (what the clock/exporter hands events to): `play(event, startTime, endTime|null, cutTime|null): handle` and `cancel(handle)`. `liveSink.ts` and the offline renderer both implement it by calling the same voice functions; tests use a recording sink.

### 6.4 The clock: realistic rules

Plain language: a helper wakes 40 times a second and books every sound due in the next 0.15 s onto the sound card's own clock. Booked sounds are immune to a busy screen. If the helper itself is delayed for longer than that window, some notes are lost; the rules below make that loss small and predictable.

**Constants:** tick 25 ms (from `clockWorker.ts`); lookahead 150 ms; start delay 60 ms; stop fade 10 ms; cut fade 5 ms; gap threshold 1 s.

**Normal operation.** On each tick: `while (timeOf(nextWindow) < now + 0.15) { schedule eventsForWindow(nextWindow); nextWindow++ }`. So a sound is booked between 0.15 s and (0.15 s + one step) ahead. Every booked voice is kept in a registry `{handle, startTime, source:'seq'|'live'}` until it ends.

**What happens to already-booked notes**

| Action | Rule |
|---|---|
| **Stop** (Space) | Booked-but-not-started sequencer voices are cancelled silently. Sounding sequencer voices fade out over 10 ms. Voices the user is physically holding (live) continue until released. Position returns to step 0. |
| **Natural end** (LOOP off, end reached) | Nothing new is booked; sounding voices finish naturally. |
| **Back to start while playing** | Same as Stop, then playback restarts from step 0 after 60 ms. |
| **Tempo change** | Booked notes keep their booked start and end times. The new tempo applies from the first unbooked window: `anchorStep = nextWindow`, `anchorTime = timeOf(nextWindow)` (old tempo), `stepDur` = new. Sounding synced chops keep their speed; the new speed applies to the next trigger. |
| **Step / note / pattern A–D / groove / swing / mute / volume edit** | Booked notes play as booked. The edit applies from the first unbooked window (heard within about 0.15–0.4 s). Volume and mute also apply immediately to sounding voices of that channel. |
| **Kit or sample swap** | Booked and sounding notes keep the old sound. The new sound is used from the first unbooked window, and only once all its buffers are ready (the swap is all-at-once, never half a kit). |
| **Seek in the song (Chop)** | The song voice fades 5 ms and restarts at the new point. Not scheduler-driven. |
| **Workspace switch** | Chop ↔ Sketch/Export: both transports stop (Stop rule); a take in progress is discarded. Sketch ↔ Export: loop keeps playing. |

**Recovery**

| Situation | Detection | Rule |
|---|---|---|
| Scheduler woke late | An event's time is `< now + 5 ms` when it is about to be booked | That event is **skipped** (counted in `stats.skipped`). Never played late, never bunched. The beat's position is unaffected because it is derived from the audio clock, so playback resumes exactly in phase. |
| Long gap | Gap between ticks `> 1 s`, **or** elapsed audio time and elapsed wall time differ by `> 0.2 s` | **Interrupt:** stop transport and song, cancel everything booked, fade all voices 10 ms, release all held triggers, discard a take in progress, show "Playback stopped because the browser paused audio. Press Space to play." |
| Browser suspended audio / computer slept | `AudioContext` `statechange` to anything but `running`, or the gap rule on wake | Interrupt (above). Then show "Click or press a key to re-enable sound" and call `resume()` on the next key/click. If still not running after 1 s: "Sound could not restart. Reload the page (your work is saved)." |
| Tab hidden | — | Sound continues (worker ticks). Visual loop pauses and catches up on return. |

`engine.getStats()` exposes `maxTickLatenessMs`, `skipped`, `interruptions` for the self-test page.

### 6.5 Sound rules (exact)

**Velocity curve (pads and drums):** gain factor `= (vel/127)^1.5`.

**Volume:** `gain = vol / 0.8` (0.8 = 0 dB).

**Filters (pads):** always in the chain (never switched in/out, so no clicks and identical live/offline). `Hz = 20 × 1000^v`, then clamped to `[20, min(20000, sampleRate × 0.45)]`. `Q = 0.707` fixed (no resonance). High-pass "Off" (`v ≤ 0.01`) = 10 Hz. Low-pass "Off" (`v ≥ 0.99`) = `sampleRate × 0.49`. If HP would exceed LP, HP is limited to LP. Live knob changes glide with a 10 ms time constant.

**Pad voice**
- Source: region `[start, end]` of the pad's track. Reverse uses a cached reversed copy of the region.
- Speed `= 2^(pitch/12) × (sync && trackBpm ? projectBpm/trackBpm : 1)`.
- Attack `= attack × 500 ms` (min 3 ms). Release `= release × 2000 ms` (min 3 ms), applied when a gate/loop note ends.
- **One-shot:** plays the whole region; key-up and note length are ignored. **Gate:** stops at key-up/note end or region end, whichever is first. **Loop:** repeats the region until key-up/note end.
- Overlap off: starting any pad fades all other pad voices in 5 ms. Pressing the same pad again always restarts it.

**Drum voice** — each channel has `play: 'oneshot' | 'hold'`

| | One-shot | Hold |
|---|---|---|
| Default for | Kick, Snare, Hi-hat, Perc, Clap, Open hat | 808 (channel 5) |
| Duration | Whole sample, whatever length is drawn | Exactly the drawn length: a 1-step note lasts 1 step, then a 30 ms fade |
| Sample shorter than the note | n/a | Silence for the remainder (no looping, no stretching) |
| Next note on the same channel | Cuts the previous with a 5 ms fade | Same |
| Rack/piano-roll display | Length is shown but does not affect sound | Length is what you hear |

- Pitch: `rate = 2^((pitch − root)/12)`. Gain: `channel.vol/0.8 × velocity curve`.
- A user-swapped sample keeps the channel's current mode; the owner can flip it with the D10 switch.

**Root note** = "the key that plays the sample exactly as recorded". Default 60 (shown "C5") for every channel, generated or uploaded. Generated tonal sounds (808s, sub, bass pluck) are synthesised **tuned to C**, so note names in the piano roll are true pitches. Uploaded samples are not pitch-detected: if the sample is, say, an F, the owner sets Root to F with the ‹ › control. Changing Root does not move existing notes (they sound re-pitched), as in the prototype.

**Generated drums (`drums/synth.ts`)**: pure arithmetic (no Web Audio nodes), fixed 48 000 Hz, noise from a seeded generator with a fixed seed per sound. Same recipe → bit-identical samples on every machine. Sound IDs carry a version (`trap.kick@1`); a shipped recipe is never changed, only superseded by `@2`, so old projects sound the same forever.

### 6.6 Input: keyboard routing, triggers, focus loss, all sounds off

**Routing order (first match wins):**
1. Focus is in a text field, select or editable name → app shortcuts are off (Esc leaves the field, Enter commits).
2. Cmd/Ctrl held → only Z (undo) and Shift+Z / Ctrl+Y (redo) are handled; everything else goes to the browser. Pressing Cmd/Ctrl also releases all held pads (macOS can swallow key-ups).
3. Auto-repeat (`event.repeat`) → ignored.
4. A focused knob/slider → arrow keys adjust it (Shift = ×10).
5. Global: **Space** = play/pause; **Shift+Space** = all sounds off; **1 / 2 / 3** = workspaces; **R** = record (switches to Sketch).
6. Workspace keys (table).
7. Selection keys: piano-roll note first, else performance note: ⌫/Delete, ← →, ↑ ↓ (Shift = octave).
8. **Esc**: close piano roll if open, else clear selection.

| Keys | Chop | Sketch | Export |
|---|---|---|---|
| A S D F J K L ; | Capture mode: set cue. Perform mode: play chop | Play chop (recorded during a take) | — |
| Z X C V B, N, M | — | Drum channels 1–5, 6, 7 (N/M only if that channel exists) | — |
| M | Capture ↔ Perform | (7th drum channel, above) | — |
| Space | If the song or any chop is sounding: silence it. Otherwise play the song from the playhead | Start/stop the loop | Start/stop the loop (preview) |

Space is always the transport, even when a button has focus; focused buttons are activated with Enter.

**Triggers.** `engine.padDown(i)` returns a unique, ever-increasing `triggerId`; `engine.padUp(triggerId)` ends exactly that press. `bridge/input.ts` keeps `Map<source, triggerId>` where source is a key code or a pointer ID; a second down from a source that is already held is ignored. Recording events carry the `triggerId`, so every note-off is paired with its own note-on; an off with no matching on is ignored.

**Lost focus.** On window blur, tab hidden, `pointercancel`, context menu, or Cmd/Ctrl down: `engine.releaseAll()` ends every held trigger at that moment (gate/loop chops stop; notes being recorded get their end). The loop transport keeps running.

**All sounds off (`engine.panic()`, Shift+Space).** Stops both transports, cancels everything booked, fades every voice in 10 ms, releases all triggers, discards a take in progress.

### 6.7 Recording (exact)

- **Starting.** From stopped: one count-in bar, then the take. While playing: the take starts at the next bar line. During the count-in: drums play, the click is forced on, the existing performance is silent, pads sound but are not recorded. At the take's first step the step counter is reset to 0 so the performance grid lines up with the take.
- **During the take.** Drums and the **existing performance play** (layering). The click follows the metronome button. BPM, bar length and quantize controls are disabled.
- **Take buffer.** Notes go into a temporary take list (drawn in the grid as they arrive). Nothing is written to the project until the take ends.
- **Note start.** `pressTime = currentTime − outputLatency` (the browser-reported delay, limited to 0–100 ms). `start = (pressTime − takeStartTime) / stepDur`.
  - A press up to half a grid step (quantize on) or 0.25 step (quantize Off) **before** the take starts is recorded at step 0.
  - Quantize on (grid `q` = 2, 1 or 0.5 steps): `start = round(start/q) × q`. **If that rounds to the end boundary (`= total`), the note goes to step 0** (it is a loop; the note was aimed at the downbeat).
  - Quantize Off: `start` rounded to 0.001 step.
- **Note length.** `len = releaseStep − unquantizedStart`; quantize on: `max(q, round(len/q) × q)`; Off: `max(0.25, len)`. Then limited so `start + len ≤ total`: **a note never crosses the end of the take.**
- **End of the take** (after 4/8 bars): recording stops; any key still held gets its note closed at the boundary, but its *sound* continues until the key is released; if LOOP is on the transport keeps going and now plays the result, otherwise it stops (natural end).
- **Committing.** The take is added to the project as **one undo step**. If a new note has the same pad and the same start as an existing note, the new one replaces it. Zero notes → nothing changes; toast "Nothing recorded".
- **Ending early.** Pressing Record or Space during the take keeps what was played so far (commit). Pressing Record/Space during the count-in cancels. All-sounds-off, an interruption (§6.4) or leaving Sketch **discards** the take.
- **"Quantize" button** applies the same start, boundary-wrap, length and duplicate rules to all notes, as one undo step.
- Velocity is 100 for every recorded note.

### 6.8 Engine API

```ts
init(): Promise<void>;  getInfo(): { sampleRate:number; state:'locked'|'running'|'interrupted' };  getStats()

loadAudio(audioId, bytes: ArrayBuffer): Promise<{ durationSec; sampleRate; channels; decodedBytes }>
releaseAudio(audioId): void                 // drop decoded buffer + caches
getMono(audioId): Float32Array              // transferable copy for workers
ensureSounds(soundIds: string[]): Promise<void>   // generate/load drum buffers
memoryUsage(): { usedBytes:number; budgetBytes:number }

sync(s: EngineSnapshot): void
type EngineSnapshot = {
  bpm; swing; loop; metronome; padOverlap; variation: PatternId; perfBars: 4|8;
  pads: (Pad & { audioId:string; trackBpm:number|null; ready:boolean } | null)[];
  channels: { bufferId:string; vol; mute; root; play:'oneshot'|'hold'; notes: Note[] /* current variation */ }[];
  perfNotes: PerfNote[];
}

padDown(i): number /*triggerId*/;  padUp(triggerId): void;  releaseAll(): void;  panic(): void
drumHit(channel, pitch?): void

songPlay(audioId, fromSec);  songPause();  songSeek(sec)
loopStart();  loopStop();  loopToStart()
recordToggle()

getPosition(): { transport:'idle'|'song'|'loop'; songSec; step; padPlayhead:{pad;sec}|null }

on('step', {step; channels:number[]}) · on('padStart'|'padEnd', {pad; triggerId|null})
on('transport', {transport}) · on('interrupted', {reason})
on('rec', {phase:'off'|'count'|'rec'; beatsLeft?})
on('recNoteOn', {triggerId; lane; start}) · on('recNoteOff', {triggerId; end}) · on('recEnd', {reason:'done'|'early'|'cancelled'|'discarded'})

renderChop(pad): Promise<AudioBuffer>;  renderDrum(channel): Promise<AudioBuffer>
renderPreview({ loops:2 }): Promise<AudioBuffer>;  cancelRender(): void
```

---

## 7. Data model

### 7.1 Shapes (defined once in `model/schema.ts` with zod; TypeScript types are generated from it)

```ts
type PatternId = 'A'|'B'|'C'|'D';

interface TrackMeta { id; audioId; title; artist; fileName; durationSec; sampleRate;
                      bpm: number|null; bpmSource:'detected'|'manual'; key: string|null; sha256; addedAt }

interface Pad { name; trackId; start; end;          // seconds; 0.05 ≤ end−start ≤ 30
                pitch /*−12…12 int*/; vol /*0–1, 0.8*/; hp /*0*/; lp /*1*/; attack /*0.04*/; release /*0.3*/;
                mode:'oneshot'|'gate'|'loop'; reverse:boolean; sync:boolean /*true*/ }

interface Note { id; step /*int 0–15*/; len /*int 1…16−step*/; pitch /*0–127*/; vel /*1–127*/ }

type SoundRef = { kind:'kit'; soundId:string } | { kind:'user'; audioId:string };

interface Channel { id; name; sound: SoundRef; sampleName; custom:boolean;
                    vol; mute; root /*24–96, 60*/; play:'oneshot'|'hold';
                    patterns: Record<PatternId, Note[]> }      // THE note data

interface PerfNote { id; lane /*0–7*/; start /*steps ≥0, fractional*/; len /*>0*/; vel /*1–127*/ }

interface Project { schemaVersion: 1; id; name; bpm /*60–180*/; loop; metronome; padOverlap;
                    tracks: TrackMeta[]; currentTrackId: string|null; pads: (Pad|null)[] /*8*/;
                    groove; kit; variation: PatternId; swing /*0–75*/; quantize:'Off'|'1/8'|'1/16'|'1/32';
                    channels: Channel[] /*5–7*/; perfBars: 4|8; perfNotes: PerfNote[];
                    export: ExportSettings }
```

No audio and no waveform data inside the project: it is small JSON. The top-bar Key shows the current track's key.

### 7.2 One authoritative note model

`channel.patterns[variation]` (a list of `Note`) is the **only** place drum/melody notes exist. There are no separate step, pitch or length arrays.

- **Rule for this version:** within one channel and pattern, at most one note may *start* on a given step.
- **Drum rack = a view:** step *i* is lit if a note starts there; brightness = its velocity; the label shows its pitch name if `pitch ≠ root`; the thin bar shows on steps covered by a longer note.
- **Piano roll = a view** of the same list, drawn by pitch and length.
- **All edits go through `model/patterns.ts`** (pure functions, used by both views): `toggleStep` (on → `{pitch: root, len: 1, vel: 100}`), `setVelocity`, `drawNote`, `moveNote` (replaces a note already starting at the destination), `resizeNote`, `transpose`, `deleteNote`, `clearPattern`, `applyGroove` (channels 1–5, all four patterns; prototype's `variations()` ported exactly; 808 notes get `len: 2`), `applyKit` (channels 1–5 where `custom` is false).
- **Chords later (Milestone 14):** the rule relaxes to "one note per step *and pitch*". The rack then lights a step if any note starts there; switching a lit step off removes all notes starting there. Same list, same functions, no migration, no second model.

### 7.3 Validation and migration

- Everything read from IndexedDB or from a backup file passes: `migrate(raw)` (upgrades by `schemaVersion`) → zod parse → range clamps and limits (`limits.ts`: 8 pads, ≤ 7 channels, ≤ 16 notes per pattern, ≤ 2000 performance notes, ≤ 24 tracks) → reference check (every `trackId`, `audioId` and `soundId` resolves). Unknown fields are dropped.
- `schemaVersion` newer than the app understands → refuse with "This project was made with a newer version of ChopDeck"; nothing is overwritten.
- **Saved project fails validation at startup:** the raw data is kept untouched under a `quarantine` key, the app opens a new empty project, and a message offers "Download the damaged data" and "Restore from backup…".
- **Imported file fails:** specific message (not a ChopDeck backup / damaged / newer version / audio missing); the current project is untouched.

---

## 8. Saving, backup and restore

### 8.1 Local storage (IndexedDB `chopdeck`, v1)

| Store | Key | Value |
|---|---|---|
| `project` | `'current'` | `{ rev, savedAt, data: Project }` |
| `audio` | `audioId` | `{ bytes /*original uploaded file*/, fileName, mime, sha256, addedAt }` |
| `meta` | name | `lastBackupRev`, `lastBackupAt`, `quarantine` |

- Order rule: audio is written **before** any project that refers to it; a project stops referring to audio **before** the audio is deleted. Unreferenced audio is removed at startup.
- One tab only: a browser lock (`navigator.locks`) makes a second tab show "ChopDeck is already open in another tab".
- On first upload the app asks the browser to protect its storage from automatic clean-up (`navigator.storage.persist()`).

### 8.2 When "All changes saved" may appear

Every project change increases a revision number. Status states:

| Text | Shown when |
|---|---|
| Unsaved changes | A change exists that no completed save includes (normally < 0.5 s) |
| Saving… | A write is in progress |
| **All changes saved** | The database confirmed completion of a write containing the **latest** revision, and no audio write is pending |
| **Not saved — storage problem** (red) + "Download backup" button | A write failed (storage full, storage blocked/private mode, database error). Retries every 10 s and on each change. Never falls back to "saved". |

Tooltip on the saved text: "Saved in this browser only. Download a backup to keep a safe copy." Beside it: **"Backed up"** or **"Not backed up"** (amber, clickable → downloads a backup) whenever the project has changed since the last backup.

Storage full on upload: the song is not added; message "Not enough browser storage for this file. Remove a song or free disk space."

### 8.3 Backup file

- `{project-slug}_{YYYY-MM-DD_HHmm}.chopdeck` (a ZIP): `manifest.json` (`format: 'chopdeck-backup'`, `formatVersion: 1`, `schemaVersion`, app version, date, list of audio with `audioId`, file name, size, `sha256`), `project.json` (the complete project), `audio/{audioId}.{ext}` (**every** source song and every user-swapped drum sample, original bytes).
- Generated and bundled kit sounds are not included: they are part of the app and reproducible by versioned ID (§6.5).
- Built in pieces (streaming) so a large library does not need one giant block of memory.

### 8.4 Restore

1. Choose a `.chopdeck` file (▾ menu → Restore from backup…).
2. Check without changing anything: ZIP readable → manifest format/version → `project.json` passes §7.3 → every referenced audio present with matching `sha256`.
3. Show a summary (name, songs, chops, date) and "This replaces the current project" with **Download backup of current project first**, **Replace**, **Cancel**.
4. Replace = one all-or-nothing database transaction (audio + project). On failure the current project is untouched. On success the app reloads the project, decodes audio, clears undo history.

### 8.5 Missing or undecodable audio

The project still opens. The song's library row shows "Missing file · **Relink**"; its pads are dimmed and silent; everything else works. Relink = choose a file: same `sha256` → accepted silently; otherwise accepted only after "This file looks different (length differs by x s). Use anyway?". Chop positions are kept.

---

## 9. Resource limits

| Limit | Value | Behaviour at the limit |
|---|---|---|
| One song | ≤ 150 MB file, ≤ 12 minutes | Refused with a clear message |
| User drum sample | ≤ 20 MB, ≤ 15 s | Refused |
| Chop length | ≤ 30 s | Trim handle stops |
| Songs in library | ≤ 24 | Upload refused: "Remove a song first" |
| **Audio memory budget** (decoded songs + reversed copies + user samples + later stretch caches) | **600 MB**; warning toast at 80 % | Upload refused at 100 %: "Not enough memory. Remove a song or clear pads using other songs." |
| Stored source files | ≤ 1 GB and within the browser's reported free quota | Upload refused |
| Performance notes | ≤ 2000 | Recording/drawing stops adding; toast |

- **Accounting** (`buffers.ts`): decoded bytes = frames × channels × 4. An upload needs `1.5 ×` its decoded size free (the extra covers temporary analysis copies).
- **What stays decoded:** the current song and every song used by a pad. A song that is neither is released as soon as another song is selected, and re-decoded (with a short progress line) when selected again. Its file stays in storage.
- **Loading order at startup:** current song first (app becomes usable), then songs used by pads (those pads show a dim "loading" state and are silent until ready), one decode at a time.
- **Caches:** waveform peaks (tiny) per decoded song; reversed copy only for pads with Reverse on, rebuilt on pointer-up after a trim, dropped when Reverse is turned off, the pad is cleared or its song removed. Generated drum buffers (~10 MB total) are kept.
- **Temporary copies** (mono mix for peaks/BPM) are transferred to the worker and freed when the job ends.
- **Cancelling:** every background job carries a token. Selecting another song or removing one makes the old job's result ignored (decoding cannot be aborted mid-way; peaks workers are terminated). Export has a Cancel button: the current render's result is discarded, no file is downloaded.
- **Export memory:** files are rendered, encoded and released one at a time; the ZIP is built in pieces. Largest single buffer is the preview (≤ ~70 s).

---

## 10. Export: an audio + MIDI package

The ZIP is an **interchange package** (audio files + MIDI files + a text guide) that any DAW can import by drag-and-drop. **It does not create Ableton, FL Studio or Logic project files.** The "Prepare for" choice (expanded release) only changes octave naming in the guide.

**Fixed for all exports:** 48 000 Hz; metronome never included; nothing is exported while a take is in progress.

| Output | Content |
|---|---|
| **Chop WAVs** `audio/chops/{a…l,semi}_{slug}.wav` | One pass of the chop with **sound-shaping printed**: trim, reverse, pitch, sync speed at the current BPM, high/low-pass, attack. **Not printed:** pad volume, release (it only happens when a note is let go early; your DAW's sampler does that), velocity. **Loop pads:** one clean cycle with 3 ms edge fades and no attack, so it loops seamlessly in a sampler. Stereo, 24-bit. If shaping pushes a peak above full scale, the file is turned down to −0.1 dB and the amount is noted in `project.json`. |
| **Drum WAVs** `audio/drums/{nn}_{slug}.wav` | Each channel's sound at its root pitch, full length, no volume. |
| **Drum MIDI** `midi/drums_pattern_{A–D}.mid` | One bar per file; one file for each pattern that has notes. General MIDI drum notes (Kick 36, Snare 38, Hi-hat 42, Perc 37, Clap 39, Open hat 46). Contains only **drum-type channels**. |
| **Pitched MIDI** `midi/{channel-slug}_pattern_{A–D}.mid` | For each **pitched channel**: real pitches and drawn lengths. A channel is *pitched* if it is in Hold mode or has any note off its root in any pattern; otherwise it is drum-type. **Each channel goes to exactly one of the two places**, so the 808 can never be doubled. |
| **Performance MIDI** `midi/performance_{n}bars.mid` | Pad *i* → note `48 + i`, as recorded (never swung). |
| **Preview** `preview/{slug}_pattern-{X}_{bpm}bpm.wav` | Exactly what Sketch plays: the **currently selected** pattern under the performance, loop rendered twice plus up to 2 s of ring-out, with volumes, velocities, swing and the master limiter. |
| `project.json` | The full project data plus note map, per-pad/channel volume in dB, release times, swing %. (Not a backup: it has no source songs.) |
| `README.txt` | Plain-language guide: what each file is, tempo, swing, which sample goes with which MIDI file and at which root note, "load the 808 in a sampler, not the drum rack", volume table. |

- **Swing:** drum and pitched MIDI are written **with swing baked into note positions** (so MIDI lines up with the preview audio). The swing % is also in `project.json`/README. A "straight timing" option comes with the full export screen.
- **MIDI details:** 480 ticks per quarter (120 per step), tempo and 4/4 written in every file, each file exactly its bar length. Drum-type notes last one step. Pitched notes end at their drawn length or at the next note's start, whichever is first.
- **Velocity:** MIDI carries the note velocities. In ChopDeck loudness = `(velocity/127)^1.5`; the README says so, because DAW samplers apply their own curve.
- **Patterns:** MIDI covers all of A–D; the preview covers only the selected pattern (the app plays one pattern at a time).
- **Later (expanded/after):** aligned audio stems (drums, 808, chops as full-length WAVs all starting at bar 1), MP3 preview, 16-bit option, per-file selection.

Both the preview render and the MIDI writer take their notes from `timeline.ts` (§6.3).

---

## 11. Testing

**A. Automatic logic checks (Vitest, run by the builder with `npm test` before every hand-over).** Named suites that must exist and pass by the milestone shown:

| Suite | Proves | From |
|---|---|---|
| `timeline` | Swing offsets, ordering, cut/end times, loop wrap, muted channels | M0 |
| `clock.fake` | With a fake clock and recording sink: no duplicates; **stop cancels every unstarted event and nothing from the old run fires after restart**; tempo change re-anchors without a jump; late tick → events skipped not bunched; gap → interrupt | M0 |
| `agreement` | Events the live clock hands to the sink over N loops are **identical** (kind, target, start, end, cut) to the offline renderer's list | M0 |
| `synth` | Generated drums are bit-identical across runs (stored checksum) | M0 |
| `wav` / `midi` | File bytes and round-trip content; swing ticks; exactly-one-place rule for 808 | M0 / M9 |
| `patterns` | Every edit keeps the one-note-per-step rule; rack view and roll view derive the same data | M6–M7 |
| `hold808` | A 1-step Hold note ends at 1 step; longer sample is released; shorter sample leaves silence; next note cuts | M7 |
| `recording` | Early-press window, quantize wrap at the final boundary, no note crosses the end, trigger-ID pairing, unmatched offs ignored, duplicate replacement, discard vs commit | M8 |
| `schema` / `backup` | Bad data rejected or quarantined; **backup → restore into an empty database gives an identical project and byte-identical audio** | M5 |
| `limits` | Budget accounting, refusal at limits, release of unreferenced songs | M2/M5 |

**B. Self-test page (`http://localhost:5173/?diag=1`), real audio in the real browser.** A small recorder inside the audio pipeline (AudioWorklet) captures the actual output with exact sample positions. One "Run all" button; each test shows PASS/FAIL with numbers. The builder runs it in the Browser pane each milestone; the owner can too.

| Test | Pass condition |
|---|---|
| T1 Export timing | Offline render of a click pattern (swing 0 and 50 %): every onset within ±2 samples of expected |
| T2 Live timing | 4 bars at 120 BPM captured live: every onset within ±1 ms of its booked time, none missing. Measured against the audio clock, **not** against the metronome |
| T3 Live vs export | Same test project captured live and rendered offline: onset lists agree within ±1 ms and loudness curves within 1 dB |
| T4 Stop/restart | 20 fast start/stop cycles: active voices return to 0 within 50 ms; output silent from 30 ms after each stop; no stray notes |
| T5 One-step 808 | Energy of a 1-step Hold note ends within one step + 32 ms |
| T6 Busy screen | Main thread deliberately blocked in 60 ms bursts during T2: still 0 missed |
| T7 Recovery | Main thread blocked 400 ms: some notes skipped, **none bunched**, later onsets still on the grid |

**C. Owner's browser checklist** per milestone (§12): short, click-by-click.

---

## 12. Roadmap

**Every milestone, the builder:** re-reads `CLAUDE.md`, this file and the relevant README/prototype sections → builds only that milestone → runs `npm test`, `npm run build` and the self-test page → opens the app in the Browser pane and does the checklist itself → explains in plain language what changed and how to test → **waits for the owner's OK → commits and tags.** If something breaks, fix before adding. Design additions (§4) are shown and approved in their milestone.

### Release 1 — first usable version (Milestones 0–9)

**M0 — Technical proof** *(no design; one plain test page)*
Build: Node check, `git init`, Vite + TypeScript + Vitest; engine skeleton (`context`, `buffers`, `timeline`, `clock` + worker, `liveSink`, `padVoice` basic, `drumVoice` both modes, `synth` kick/snare/hat/808, `render`, `wav`), self-test page with T1–T7; plain buttons: Load audio file · Play chop (first 2 s) with key A · Start/Stop a fixed beat · Export beat as WAV.
Automated: `timeline`, `clock.fake`, `agreement`, `synth`, `wav`; self-tests T1–T7.
Owner checklist:
- [ ] Load one of your MP3s; press A: the first two seconds play instantly, every time.
- [ ] Start beat: a simple drum loop plays. Stop: it goes silent at once. Start/stop quickly ten times: never a stray hit.
- [ ] Export beat as WAV: the downloaded file plays and sounds like the loop.
- [ ] Open the self-test page, click Run all: every line says PASS.
Commit: `M0: technical proof — engine core, scheduler, WAV export, self-tests` · tag `m0`

**M1 — App shell, keyboard, undo, accessibility baseline**
Build: tokens, fonts, top bar, tabs, status bar, toast, empty workspace frames; `projectStore` with default project and **undo/redo history** (max 100; a drag or a typed edit = one step; uploads, removals and restores are not undoable and clear history); keyboard router exactly per §6.6 incl. Shift+Space; focus ring and `aria-label`/`aria-pressed` conventions used by all later components; editable project name; `Start ChopDeck.command`; unsupported-browser notice.
Automated: keyboard routing table tests; history tests.
Owner checklist:
- [ ] Double-click `Start ChopDeck.command`: the app opens and matches the prototype's top and bottom bars.
- [ ] Tabs and 1 / 2 / 3 switch workspaces. BPM stops at 60 and 180.
- [ ] Rename the project; change BPM three times; Cmd+Z undoes each, Shift+Cmd+Z redoes.
- [ ] Press Tab repeatedly: a visible outline moves through the controls; Enter activates the focused one.
Commit: `M1: app shell, keyboard routing, undo/redo` · tag `m1`

**M2 — Upload, waveform, song playback**
Build: library + drop zone + progress; decode; limits and memory budget (§9); peaks worker; canvas waveform + overview (seek, zoom, paging); song transport; BPM detection + D2/D3; D1 empty state; file error messages; sound-locked hint; test-audio generator script.
Automated: `limits`, peaks/view maths.
Owner checklist:
- [ ] Drop `test-audio/click-120bpm.wav`: waveform appears, toast reports about 120 BPM.
- [ ] Upload your own MP3; Space plays/pauses; the white line moves smoothly.
- [ ] Click/drag on the big waveform and the thin strip to jump. Try 12s / 24s / 48s.
- [ ] Drop a PDF: a clear message, nothing breaks.
- [ ] Edit the BPM chip; try ½ and ×2.
Commit: `M2: upload, waveform, song playback` · tag `m2`

**M3 — Pads: capture and perform**
Build: Capture/Perform + M key; capture rule (start = playhead; end = start + 1 bar at the song's BPM, or 2 s if unknown; limited to song end and 30 s; keeps existing pad settings); pad row; regions with handles; overview flags; library chips; trigger IDs and lost-focus release (§6.6); cut behaviour.
Automated: capture maths; trigger source map; releaseAll.
Owner checklist:
- [ ] Capture mode, song playing: press A S D F at different moments: four pads and four coloured regions, song keeps playing.
- [ ] Press M, then A S D F: chops play instantly; holding a key does not repeat.
- [ ] A then quickly S: A is cut off.
- [ ] Drag a region's handles: the chop changes.
- [ ] Hold a pad and click another app's window: no sound gets stuck.
Commit: `M3: pads, capture/perform, regions` · tag `m3`

**M4 — Chop editor**
Build: editor panel, knobs (drag, double-click reset, arrow keys), all §6.5 pad rules, One-shot/Gate/Loop (hold-to-loop), Reverse, Sync, Clear pad, Overlap switch (D5).
Automated: knob maths, filter clamps, mode rules.
Owner checklist:
- [ ] Pitch, Low-pass, High-pass, Volume audibly change the chop; double-click resets.
- [ ] Gate: stops when you let go. Loop: repeats while held, stops on release.
- [ ] Reverse plays backwards. Sync on: changing BPM changes chop speed; off: it doesn't.
- [ ] Overlap on: A and S ring together.
- [ ] Shift+Space silences everything.
Commit: `M4: chop editor and playback modes` · tag `m4`

**M5 — Saving, backup, restore**
Build: §7.3 and all of §8; ▾ menu (D4); status states (D7); remove song (D12); missing-file Relink; one-tab lock.
Automated: `schema`, `backup` (round trip into an empty database), save-state machine, failure injection (write error → "Not saved").
Owner checklist:
- [ ] Make chops, tweak a knob: status shows "All changes saved". Refresh: everything returns and plays.
- [ ] ▾ → Download backup: a `.chopdeck` file appears in Downloads; status shows "Backed up".
- [ ] **Fresh-browser test:** open the app in a different browser (e.g. Edge) or a new Chrome profile: it is empty. ▾ → Restore from backup… → pick the file: the whole project returns and plays.
- [ ] Try restoring a random ZIP or a photo: clear refusal, current project unchanged.
- [ ] Remove a song: its pads clear after you confirm.
Commit: `M5: autosave, validation, backup and restore` · tag `m5`

**M6 — Basic drum sequencer**
Build: Sketch layout; one groove (Trap) and one kit (Trap Essentials, generated); 5 channels; steps on/off through `patterns.ts`; mute LED; volume; Pattern A–D; swing; quantize selector (stored); metronome; LOOP; current-step ring; drum keys Z X C V B; sidebar sample pads live; Sketch time display. Lists show only what exists (no greyed "coming soon" items).
Automated: `patterns`; self-tests re-run with the real project path.
Owner checklist:
- [ ] Press 2, Space: the beat plays; the ring moves in time.
- [ ] Click steps on/off; mute a channel; drag a volume; switch Pattern B; raise Swing.
- [ ] Change BPM while playing: smooth, no stumble.
- [ ] Z X C V B play drums; A S D F play chops over the beat.
- [ ] Stop and start quickly several times: no stray hits. Self-test page: all PASS.
- [ ] Refresh: the pattern is still there.
Commit: `M6: basic drum sequencer` · tag `m6`

**M7 — Pitched 808s and piano roll**
Build: piano roll per README on the shared note list; One-shot/Hold switch (D10); Root, Octave, Draw length, velocity lane, Clear, Collapse; rack labels and tail bars; note keys; pitch preview; Performance panel collapses while open.
Automated: `patterns` (both views), `hold808`, T5.
Owner checklist:
- [ ] Open the 808's piano roll, draw notes at different heights: the 808 plays a bassline.
- [ ] Draw a one-step note and a four-step note: you hear short and long. 
- [ ] Edit in the roll and watch the rack row change; click a rack step and watch the roll change.
- [ ] Drag, resize, delete notes; arrow keys move/transpose; Esc closes.
Commit: `M7: piano roll and pitched 808s` · tag `m7`

**M8 — Performance recording**
Build: §6.7 exactly; count-in overlay; performance grid, velocity lane, footer editor, Quantize, Clear, 4/8 bars; sequenced pad playback; flashes.
Automated: `recording`; agreement suite extended with performance notes.
Owner checklist:
- [ ] Press R: count-in, play pads for 4 bars, it stops recording by itself and plays your take back in time.
- [ ] Record again: the new notes are added on top. Cmd+Z removes just the last take.
- [ ] Hold a pad across the end of the take: the note ends at the last bar line.
- [ ] Record with Quantize Off, then press Quantize: notes snap.
- [ ] Move, lengthen and delete notes. LOOP off: playback stops at the end.
Commit: `M8: performance recording and editing` · tag `m8`

**M9 — Basic export → first usable version**
Build: §10 with fixed options (everything, 24-bit, ZIP, swing baked): Export screen in the designed layout showing the real file list (read-only) and the package card (folder tree, note map, Export button, progress, Cancel, success). Controls that do not work yet are not shown.
Automated: `midi`, filenames, exactly-one-place rule; T3 on a full project (live vs exported preview).
Owner checklist:
- [ ] Press 3 → Export: a ZIP downloads. Unzip it.
- [ ] Chop WAVs sound like your pads; the preview sounds like the Sketch loop (no metronome).
- [ ] In your DAW: set the tempo, drag in `drums_pattern_A.mid` with the drum WAVs and `808_pattern_A.mid` with the 808 WAV: it matches the preview and the 808 is not doubled.
- [ ] `README.txt` explains each file in plain words.
Commit: `M9: audio + MIDI package export` · tag `m9` and **`v0.1-first-usable`**. Download a backup of your project too.

### Release 2 — expanded (Milestones 10–14)

**M10 — Full drum rack:** velocity view; Swap (user samples, saved and included in backups); + Add channel (to 7, N and M keys); remaining 4 grooves and 4 kits; bundled CC0 recordings (builder lists exact sources and licences → owner approves → `public/kits/` + `CREDITS.md`).
Checklist: each groove/kit sounds distinct; swapped sound survives kit change, reload and backup-restore; self-tests PASS. Commit `M10: full drum rack, kits, grooves`.

**M11 — Full export screen:** presets, per-file checkboxes, 16/24-bit, DAW naming, straight-timing MIDI option, separate-file downloads, MP3 preview.
Checklist: counts/sizes update; MP3 plays; DAW choice changes octave names. Commit `M11: full export options`.

**M12 — Hardening:** Safari/Firefox pass; 1280×800 pass; full screen-reader labels; optional installable web app / free hosting (owner decides then).
Checklist: self-tests PASS in Safari and Firefox; app usable at 1280 wide. Commit `M12: browser and accessibility hardening`.

**M13 — Pitch-preserving sync and key detection (built; own stretcher in `engine/stretch.ts`, no library; falls back to vinyl outside 0.5×–2×):** stretched copy rendered once in the background and cached (counts toward the memory budget), vinyl method as instant fallback; key estimate on upload, still editable; library chosen after a listening comparison.
Checklist: Sync on + BPM change keeps pitch; key estimate is plausible and correctable. Commit `M13: time-stretch and key detection`.

**M14 — Chords and built-in instruments (built):** instrument rack tab, 8 synthesised instruments, chords on instrument channels, triplet grids (1/3 and 1/6 of a beat) and scale highlighting in the piano roll. Original note: design proposal first (2–3 options); relax the one-note-per-step rule per §7.2; add `instrument` to channels (`schemaVersion` 2, additive).
Commit `M14: chords and instruments`.

**Later candidates (not scheduled):** aligned audio stems; replace-mode recording option; multiple projects.

---

## 13. Product questions still open

None block the build. The two that needed a decision (re-recording, loop pads) are answered and written in. Decisions that will be asked **at their milestone**, not now: approval of each design addition in §4 when it is visible; the CC0 sample sources (M10); the stretch library after a listening test (M13); the chords design (M14); whether to host the app online (M12).

## 14. Immediately after approval
1. Save this document as `/Users/molu/Projects/ChopDeck/PLAN.md`. No application code.
2. Stop. The owner starts the build with: *"Read CLAUDE.md and PLAN.md, then build Milestone 0 only."*


---

## 15. Owner requests after Milestone 14 (built 15 Nov 2026)

These change earlier sections; where they differ, this section wins.

- **Patterns are 4 bars** (were 1). "Repeat bars 1–2" is on by default: bars 1–2 play twice and bars 3–4 are kept but not played. Off: bars 3–4 are editable (each channel's bars 3–4 start as a copy of its bars 1–2 if empty). Notes never cross the middle of the pattern. `schemaVersion` 2; version-1 projects are upgraded so they sound identical.
- **One grid** for recording, the performance, the piano roll and the rack: 1/2, 1/3, 1/4, 1/6 of a beat and of a step (a step is a quarter of a beat), plus "Free recording". The rack shows one bar at a time and cannot show cells finer than 1/6 beat; finer grids use the nearest size that fits.
- **Channels** can be renamed and deleted (the last one cannot); grooves and kits find the five core channels by ID. Right-click on a channel light solos it; again restores all.
- **Performance** has its own notes per pattern A–D (`perfNotes` = the selected pattern, `perfStash` = the others). Export writes one performance MIDI per pattern.
- **Selection** is a list: right-button drag draws a selection box in the performance and the piano roll; group move, resize, delete, copy and paste (Cmd/Ctrl+C, V).
- **Recording** also captures drum keys and MIDI-keyboard notes into the current pattern, written when the take ends, in the same undo step.
- **MIDI keyboard input** (Web MIDI) plays the channel whose piano roll is open, else the first instrument. Status-bar chip.
- **Song pitch** (per song, −12…+12 semitones) shifts every chop from that song without changing speed, using the stretcher. The full-song preview is not pitched.
- **Find samples** fills all eight pads at random places spread through the song (one per eighth), pulled onto nearby hits.
- **Project BPM** can be typed.
- **Follow-up (same day):** drum keys belong to the drum (Z kick, X snare, C hat, V perc, B 808, N clap, M open hat) and do not move when a channel is deleted. Selection boxes are drawn with the left button (a plain click still draws a note). The rack shows all four bars side by side and scrolls; with Repeat on, bars 3–4 are faded, non-editable copies of bars 1–2. Swing sits in the drum rack and moves drum notes only. The piano roll has a bar/beat ruler and its own Bars 1–2 / 3–4 buttons.
- **Follow-up 2:** chops can be starred (bottom right of the pad tile in Chop); Find samples keeps starred chops. The piano roll is one sheet, 4 bars wide and C1–B8 tall, that scrolls both ways (bars 3–4 are faded repeats while Repeat is on). Instrument piano rolls show the other instruments' notes of the same pattern in grey. The rack's Sound button opens a list of the instruments.
