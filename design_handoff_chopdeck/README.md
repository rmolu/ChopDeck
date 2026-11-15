# Handoff: ChopDeck — browser sampler & beat sketchpad

## Overview
ChopDeck is a desktop-first browser instrument. A user uploads a song, captures chops by tapping keys while it plays, builds a drum groove around them, records a short performance, and exports DAW-ready audio and MIDI.

Core loop: **Upload → Chop → Create → Refine → Export.**

The app has three workspaces sharing one global transport (play, BPM, record, loop, metronome):
1. **Chop** — waveform, cue capture, 8 sample pads, chop editing.
2. **Sketch** — drum rack (16-step sequencer), per-channel piano roll, performance recording and MIDI editing. Sample pads stay accessible.
3. **Export** — selectable audio/MIDI outputs, packaged as a ZIP for a chosen DAW.

## About the design files
The files in this bundle are **design references built in HTML**. They are prototypes that show the intended look and behaviour; they are not production code to copy. The job is to **recreate these designs in a real app**, choosing a suitable stack (a recommendation is below). The prototype has **no audio engine**: playback, analysis, rendering and downloads are simulated with timers and generated waveform data.

- `ChopDeck.dc.html` — the full interactive prototype. Open it in a browser. All UI state and interaction logic is in the `class Component` script near the bottom of the file; the markup is the template above it. Treat the logic class as a readable spec of behaviour.
- `ChopDeck Deck.dc.html` + `deck-stage.js` — a 9-slide overview deck (includes the prototype embedded on each workspace slide).
- `support.js` — runtime needed to open the `.dc.html` files locally. Not relevant to the implementation.

## Fidelity
**High fidelity.** Colours, typography, spacing, radii and interactions are final intent. Recreate pixel-accurately at 1440×900; it must remain usable at 1280×800 (min-width 1200px).

---

## Recommended stack (starting point, adjust to taste)

| Concern | Recommendation | Why |
|---|---|---|
| App | **React + TypeScript + Vite** | Component model matches the prototype; fast dev loop |
| State | **Zustand** (or Redux Toolkit) with a single project store | Rack, piano roll, pads and export all read one sequence model |
| Audio engine | **Web Audio API**, optionally **Tone.js** for transport/scheduling | Sample-accurate scheduling, `AudioBufferSourceNode` for chops, `BiquadFilterNode` for HP/LP, `playbackRate`/`detune` for pitch |
| Timing | Lookahead scheduler (Chris Wilson "A Tale of Two Clocks" pattern) or `Tone.Transport` | UI rAF loop must never drive audio timing |
| Waveform | Precompute peaks in a **Web Worker**, draw on **`<canvas>`** | The prototype uses DOM bars; production should be canvas for 60fps zoom/scroll |
| Decoding | `AudioContext.decodeAudioData` (MP3/WAV) | |
| BPM/key detection | `web-audio-beat-detector` / Essentia.js (WASM) | Shown as "BPM · key detected" on upload |
| Time-stretch ("Sync to BPM") | SoundTouch.js / Rubber Band WASM, or rate-based resample as v1 | |
| Offline render | `OfflineAudioContext` | WAV chops, drum one-shots, beat preview |
| WAV/MP3 encode | Custom WAV writer (16/24-bit PCM); `lamejs` for MP3 | |
| MIDI write | `@tonejs/midi` | Drum patterns, melodic channels, performance |
| ZIP | `JSZip` or `fflate` | Project package |
| Persistence | **IndexedDB** (via `idb`) for audio blobs + project JSON | "All changes saved" status, library survives reload |
| Styling | CSS Modules or Tailwind with the tokens below as CSS variables | Colours are authored in OKLCH |
| Fonts | Geist + Geist Mono (Google Fonts / `geist` npm) | |

Keep the audio engine as a framework-agnostic module (`engine/`) with an imperative API (`loadBuffer`, `triggerPad`, `startTransport`, `setStep`, `render…`). The React store calls it; the engine never reads React state directly.

### Suggested build order
1. App shell: top bar, workspace tabs, status bar, design tokens, keyboard router.
2. Audio upload → decode → peaks worker → canvas waveform with playhead, scrub, zoom, overview.
3. Pads + Capture/Perform modes (A S D F J K L ;), chop regions on waveform, trim handles.
4. Chop editor: pitch, volume, HP/LP, attack/release, one-shot/gate/loop, reverse, sync.
5. Transport + scheduler; drum rack with kits, grooves, patterns A–D, swing, velocity.
6. Piano roll sharing the drum-rack sequence.
7. Performance recording (count-in, quantize) + note editor.
8. Export: offline render, MIDI writers, ZIP, DAW note mapping.
9. Persistence, undo/redo, error states.

---

## Data model (shared across workspaces)

```ts
type Track = { id; title; artist; durationSec; bpm; key; buffer: AudioBuffer; peaks: Float32Array };

type Pad = {               // 8 pads, index 0–7, null = empty
  name: string; trackId: string;
  start: number; end: number;          // seconds in source track
  pitch: number;                       // semitones −12…+12
  vol: number;                         // 0–1 (0.8 = 0 dB)
  hp: number; lp: number;              // 0–1 normalised; Hz = 20 * 1000^v (hp 0 = off, lp 1 = off)
  attack: number; release: number;     // 0–1 → 0–500 ms, 0–2000 ms
  mode: 'oneshot' | 'gate' | 'loop';
  reverse: boolean; sync: boolean;
};

type PatternId = 'A' | 'B' | 'C' | 'D';
type Channel = {           // drum rack row, max 7
  name: string; sample: string; custom: boolean;  // custom = user-swapped, survives kit change
  vol: number; mute: boolean;
  root: number;            // MIDI note, default 60 (shown as "C5")
  steps: Record<PatternId, number[16]>;   // velocity 0–127, 0 = off
  notes: Record<PatternId, number[16]>;   // MIDI pitch per step
  lens:  Record<PatternId, number[16]>;   // length in steps
};

type PerfNote = { id; lane: 0–7 /* pad index */; start: number /* steps */; len: number; vel: 1–127 };

type Project = {
  name; bpm /*60–180*/; key; loop; metronome;
  tracks: Track[]; currentTrackId; pads: Pad[8];
  groove: GrooveId; kit: KitId; variation: PatternId; swing /*0–75 %*/; quantize: 'Off'|'1/8'|'1/16'|'1/32';
  channels: Channel[]; perfBars: 4 | 8; perfNotes: PerfNote[];
  export: {...} ;
};
```

**Key rule: the drum rack and piano roll edit the same `steps/notes/lens` arrays.** Turning a step on writes velocity 100 at `root` pitch, length 1. Moving a note in the piano roll moves the step. One note per step (monophonic per channel), like a channel rack.

Grooves (rhythm) and kits (sounds) are independent: picking a groove rewrites `steps/notes/lens` on channels 0–4 only; picking a kit rewrites `sample` on channels where `custom === false` only.

---

## Global chrome

### Top bar (height 54px, bg panel, bottom border)
3-column grid `1fr auto 1fr`, padding 0 14px, gap 16px.
- **Left:** logo (22px amber rounded square with dark rotated 8px diamond) + "ChopDeck" 15px/700, −0.02em · divider · project name 13px/500 + sub-line "{track} · {n} chops" 11px dim · **workspace tabs**: segmented control (bg `bg`, radius 9, padding 3). Tab 30px tall, radius 7, 13px/500, prefixed with mono number "01/02/03" 10px (amber when active). Active tab bg `raised`, text `text`; inactive text `muted`.
- **Centre (transport):** 34px buttons, radius 8, bg `raised`: Back-to-start, Play/Pause (46px wide; amber bg when playing), Record (red dot; button turns red when recording, dark red during count-in), LOOP (mono 10px, amber when on). Time display 168px min, mono: Chop shows `m:ss.ss / m:ss`; Sketch shows `bar.beat.sixteenth  bar of N`.
- **Right:** BPM stepper (− value +, mono 15px, "BPM" label 10px), Key readout ("F♯m"), Click/metronome toggle, **Export** primary button (amber bg, dark ink, 600).

### Status bar (height 28px, bg panel, top border, 11px)
Left: coloured dot + mode text (e.g. "Capture: keys drop cue points" red, "Perform: keys play chops" amber, "Recording performance" red, "Sketch: pads and drums are live" green). Then context-specific key hints as mono key chips (`raised` bg, radius 4). Right: "48 kHz · All changes saved".

### Toast
Centred, 44px above bottom, bg `border`, 1px `#34…` border, radius 9, 13px, coloured dot. Auto-dismiss 1.9s. Used for: cue captured, empty pad, groove/kit loaded, upload done, recording finished, quantized, channel added.

---

## Screen 1 — Chop workspace
Grid `236px | 1fr`.

### Library sidebar (236px, bg panel)
- Header "LIBRARY" (11px/600 uppercase, 0.08em) + "{n} files".
- **Upload drop zone:** dashed 1px border, radius 10, padding 14. "Upload audio" / "Drop an MP3 or WAV, or click to browse". Drag-over → amber border + 8% amber tint. While processing: filename, % and 3px progress bar, stage text "Decoding audio → Drawing waveform → Detecting BPM and key". On complete, track is prepended, selected, and a toast shows detected BPM/key.
- **Track rows:** title 13px/500, duration mono, artist + "bpm · key" 11px, and a row of 14×4px colour chips for each pad chopped from this track. Selected row bg `raised`.
- Footer: "Pads filled  n / 8".

### Main column (padding 14/16, vertical gap 12)
1. **Header row:** track title 20px/600 + artist; mono meta chips (BPM, key, duration, "Chops sync to {bpm}" amber-tinted). Right: hint text that changes with mode, and **Capture / Perform** segmented toggle (Capture has red dot, Perform amber square).
2. **Overview strip** (46px, well bg): whole-track waveform, translucent window showing the zoomed region, pad start flags (2px line + 7px square in pad colour), white playhead. Click/drag to seek.
3. **Main waveform** (flex 1, min 160px, well bg, radius 10): 22px time ruler with 8 ticks; bars centred on a midline; played portion brighter. **Chop regions** tinted in pad colour (6% alpha, 16% when selected) with 2px left edge and a label tab (pad key + name). Selected region shows right edge and two drag handles (10×22px, radius 3) for start/end. Playhead: white 2px with glow and a triangular cap. Click/drag empty waveform to seek. Zoom segmented control bottom-right: 12s / 24s / 48s. The view pages to follow the playhead.
4. **Chop editor** (146px, bg panel, radius 10). Empty pad: "Pad X is empty. In Capture mode, play the track and press X to fill it." Filled pad, 3 columns `256px | 1fr | 216px`:
   - Pad badge + editable name input; "From {track} · {bpm} BPM"; Start / End rows with ‹ › nudge (±10 ms); Length "x.xx s · n beats".
   - **6 knobs** (46px): Pitch (st), Volume (dB), High-pass, Low-pass (Hz/kHz, "Off" at extremes), Attack (ms), Release (ms). 270° arc in pad colour, drag vertically (160px = full range), double-click resets.
   - Playback: One-shot / Gate / Loop segmented; toggles Reverse, "Sync to {bpm} BPM"; "Clear pad" link (red on hover).
5. **Pad row** (104px, 8 equal columns, gap 8). Filled pad: solid pad colour, radius 10, inset top highlight + 2px bottom "lip" shadow in darker hue; key chip, length, mini waveform from the chop, name. Empty pad: dashed border, "Press X while playing" hint in Capture mode. Selected pad gets 2px outline. Press: scale 0.965 + brightness 1.3 for ~150ms.

### Chop interactions
- **Capture mode:** pressing a pad key (or clicking an *empty* pad) sets that pad to `start = playhead`, `end = start + 1 bar of track tempo`, without stopping playback. Existing pad settings are kept, only the region moves. Toast "Cue X captured at m:ss.ss".
- **Perform mode** (or clicking a filled pad): plays the chop from its start. One-shot plays to end; Gate stops on key-up; Loop repeats until another action.
- Selecting a pad switches the waveform to its source track.
- M toggles mode. Key repeat is ignored.

---

## Screen 2 — Sketch workspace
Grid `236px | 1fr | 216px`. Centre column scrolls vertically when content exceeds height.

### Left sidebar
- **Groove** list (Trap 130–150, Afrobeats 100–115, Jerk 140–160, Boom Bap 85–95, House 120–128). Each row shows a 16-cell mini pattern: kick cells amber, snare cells light grey. Patterns are in the prototype source (`GROOVES`; `X`=127, `x`=96, `o`=64).
- **Kit** list (Trap Essentials, Lagos Bounce, Jerk Kit, Dusty 90s, Warehouse) with first sample name. Note text: "Grooves and kits are independent…"
- **Feel:** Swing slider 0–75% (amber value), Quantize grid segmented Off / 1/8 / 1/16 / 1/32.

### Drum rack (panel card)
- Header: "Drum rack", "{groove} groove · {kit} kit", Pattern A/B/C/D selector (active amber), Steps / Velocity view toggle.
- Column grid: `14px LED | 180px name | 64px volume | 48px Swap | 30px piano-roll | 16 steps`.
- **Mute LED:** 12px circle, green with glow when on, grey when muted (row dims to 40%).
- **Name button:** key chip (Z X C V B N M), channel name 12px/600, sample name 10px (amber if user-swapped). Click/press = trigger, flashes lighter.
- **Volume:** horizontal drag bar.
- **Swap:** opens file picker, loads a one-shot, marks `custom`.
- **Piano-roll button:** small 3-key icon; amber bg when that channel's roll is open.
- **Steps:** 30px, radius 5, alternating beat-group backgrounds. On = amber with opacity 0.35–1 by velocity. Current step gets a 2px white inset ring while playing. Steps pitched away from root show the note name (mono 9px, e.g. "D♯5"). Steps covered by a longer note show a 3px amber bar along the bottom. Velocity view: bars from bottom; click sets velocity by vertical position.
- "+ Add channel" (dashed; adds Clap, then Open hat; max 7).

### Piano roll (expands directly under its channel row)
- Container: bg `#…` (oklch 0.165), 1px amber @35% border, radius 9.
- Header: "Piano roll", "{channel} · {sample} · Pattern X"; **Root** ‹ C5 › (MIDI 24–96); **Octave** – C4 – B5 + (2-octave window, 12-semitone steps); **Draw** length 1/16, 1/8, 1/4, 1/2; Velocity lane toggle; Clear; **Collapse** (amber).
- Body: 62px vertical keyboard (24 rows × 13px; white/black keys; root key amber; C labels) + 312px grid (16 columns, beat lines every 4). Black-key rows slightly darker; root row amber-tinted. Notes: 12px tall, radius 3, amber with velocity-based opacity, note name label, 7px resize handle on right edge, selected = 2px white outline. Indicators "n above / n below" when notes fall outside the visible octave range. Playhead follows the loop.
- Optional velocity lane: 40px, bars per note, drag vertically.
- Interactions: click empty → draw note of current draw length (and select it); drag note → move in time/pitch (snaps to steps and semitones; triggers preview sound on pitch change); drag right edge → resize; double-click or right-click → delete; keyboard ↑/↓ transpose (Shift = octave), ←/→ move one step, Delete removes, Esc collapses. Clicking a key plays the channel.
- While a roll is open, the Performance panel collapses to its header.

### Performance panel
- Header: "Performance", 4 bars / 8 bars, "Quantize 1/16" (applies grid to all notes), Clear, **Record n bars** (count-in → recording → stop).
- **Recording:** if stopped, starts transport with a 1-bar count-in (big red countdown overlay "Count-in. Play pads on the downbeat."); if playing, arms for the next bar. Pad key-down creates a note at the (quantized) position; key-up sets length. Ends automatically after the chosen length with toast "Recorded n bars · n notes".
- Grid: 8 lanes (one per pad, label chip in pad colour + name), bar/beat/step grid lines, notes in pad colour with velocity-based opacity. Click to draw, drag to move (time + lane). Velocity lane below (52px) with draggable bars.
- Footer: with a selected note: name, position "Bar · Beat · step", Length –/+, Velocity –/+ (±8), Delete. Otherwise a hint line.
- During playback, recorded notes flash their lane and pads.

### Right sidebar
- **Sample pads** 2×4 grid (60px tall), same visuals as Chop pads; tap or keys to play.
- **Drum keys** list (Z–B…) with trigger flash.

---

## Screen 3 — Export
Centred, max-width 1200, grid `1fr | 380px`, padding 24.

- Title "Export" 24px/600 + meta "Late Night Flip · 92 BPM · F♯m · 5 chops · 4-bar performance". Presets: Everything / Audio only / MIDI only.
- **Groups** (each a panel card with a master checkbox, title, description, "n files · size", and format options):
  1. Sample chops — WAV per pad, `{key}_{slug}.wav`; 16-bit / 24-bit.
  2. Drum one-shots — current rack sounds incl. swaps; 16/24-bit.
  3. Drum pattern MIDI — `drums_pattern_A…D.mid` (GM notes) **plus** `{channel}_melody_A-D.mid` for any channel with pitched or long notes from the piano roll.
  4. Performance MIDI — `performance_{n}bars.mid`.
  5. Beat preview — rendered mix; WAV / MP3.
  Each file row is individually toggleable (2-column list, checkbox, colour chip, mono filename, size).
- **Package card** (sticky): ZIP toggle; filename `late-night-flip_{bpm}bpm_Fsm.zip`; **Prepare for** Ableton Live / FL Studio / Logic Pro / Other DAW (changes middle-C octave naming in the note map: Ableton/Logic C3 = 60, FL C5 = 60); folder tree (`audio/chops/`, `audio/drums/`, `midi/`, `preview/`, `project.json`, `README.txt`); pad note map (pads → MIDI notes from 48 upward); drum GM map line; file count + total size; primary **Export project ZIP** button → progress (Rendering chops → Writing MIDI → Rendering preview → Packaging) → success banner + "Export again".
- `project.json` should contain BPM, key, swing, pattern data, pad settings and the note map.

---

## Keyboard map (global unless noted; ignored while typing in inputs)
| Key | Action |
|---|---|
| Space | Play / pause |
| 1 / 2 / 3 | Chop / Sketch / Export |
| A S D F J K L ; | Pads (capture or play; record notes in Sketch) |
| Z X C V B (N M) | Drum channels |
| M | Capture ↔ Perform (Chop) |
| R | Record performance (switches to Sketch) |
| ⌫ / Delete | Delete selected note |
| ← → | Nudge selected note |
| ↑ ↓ (⇧ = octave) | Transpose piano-roll note |
| Esc | Close piano roll |

---

## Design tokens
Authored in OKLCH (source of truth); hex values are approximate sRGB conversions.

| Token | OKLCH | Hex | Use |
|---|---|---|---|
| bg | 0.16 0.006 265 | #0c0d10 | app background |
| well | 0.13 0.005 265 | #060709 | waveform / overview backgrounds |
| panel | 0.195 0.007 265 | #131518 | top/status bars, sidebars, cards |
| raised | 0.235 0.008 265 | #1c1e22 | buttons, active segments |
| border | 0.27 0.008 265 | #24262a | 1px dividers |
| line | 0.29 0.008 265 | #292b2f | toggles off, bar tracks |
| text | 0.95 0.004 265 | #edeef1 | primary text |
| muted | 0.70 0.01 265 | #9b9ea5 | secondary text |
| dim | 0.55 0.01 265 | #6f7278 | tertiary / labels |
| accent | 0.82 0.14 78 | #f6b84d | primary action, active steps, playhead accents |
| accent-ink | 0.20 0.02 78 | #1b150c | text on accent |
| record | 0.66 0.21 25 | #f84b4b | record / capture |
| led-on | 0.78 0.17 145 | #68d36f | channel active LED |
| success | 0.78 0.15 150 | #67d283 | export done |

**Pad colours** (L 0.74, C 0.14, hue varies) — A 28 `#f68678` · S 62 `#e99541` · D 98 `#c2ab2c` · F 150 `#62c37a` · J 195 `#00c5c6` · K 245 `#54b3fd` · L 292 `#ad99fb` · ; 345 `#e885bf`. Ink on pad: `oklch(0.2 0.03 hue)`; pad lip shadow `0 2px 0 oklch(0.45 0.1 hue)`.

**Typography:** Geist (UI), Geist Mono (times, keys, values, filenames). Sizes: 24 (page title), 20 (track title), 15 (logo/BPM), 14 (section title), 13 (body/buttons), 12 (secondary), 11 (labels/meta), 10 (micro/uppercase, 0.06–0.08em tracking). Weights 400/500/600/700.

**Radii:** 4 (chips), 5–6 (small buttons, steps), 7–9 (segments, buttons), 10 (cards/pads), 12 (export package card).

**Spacing:** 2, 4, 6, 8, 10, 12, 14, 16, 20, 24 px. Main paddings: 14px (panels), 14/16 (workspace).

**Motion:** pad/drum hit flash ~150 ms (scale 0.965, brightness 1.3, 80 ms transform transition); toasts 1.9 s; no decorative animation.

## Assets
No images or icon files. Icons are simple CSS shapes (play triangle, pause bars, record dot, piano-roll glyph). Song titles, artists, kits and sample names are fictional placeholders. Fonts: Geist / Geist Mono (Google Fonts, OFL).

## Out of scope in the prototype (to be built)
Real audio playback and scheduling, decoding, BPM/key detection, time-stretch, offline rendering, MIDI/WAV/ZIP file writing, persistence, undo/redo, error states (unsupported file, decode failure, file too large), and accessibility (focus states, ARIA for pads/steps, screen-reader labels).
