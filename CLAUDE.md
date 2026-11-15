# ChopDeck — project instructions for Claude

## What we're building
ChopDeck is a desktop-first browser instrument: upload a song, chop it onto 8 keyboard-triggered pads, build a drum groove, record a short performance, and export DAW-ready audio and MIDI.

## Source of truth
- **`design_handoff_chopdeck/README.md`** is the full spec: screens, interactions, data model, design tokens, keyboard map, recommended stack and build order. Read it before planning or changing anything.
- **`design_handoff_chopdeck/ChopDeck.dc.html`** is the interactive HTML prototype. Open it in a browser to see intended look and behaviour. Its logic lives in the `class Component` script near the bottom; treat that as a readable behaviour spec. It is a design reference, not code to copy.
- If the README and prototype disagree, follow the prototype and tell me about the difference.

## About me
I'm not a developer and this is my first app.
- Explain plans and changes in plain language. Avoid jargon, or define it in one line when you have to use it.
- When you need a decision from me, give 2–3 options with a recommendation.
- Tell me exactly what to click or look at to test each change.

## How to work
- **Plan before code.** At the start, propose the stack and a phased plan based on the README's "Recommended stack" and "Suggested build order". Wait for my approval.
- **One phase at a time.** Finish a phase, run the app, tell me how to test it, and wait for my OK before starting the next.
- **Save progress.** Use git. Commit after each working phase with a clear message, so we can always roll back.
- **Keep it running.** After changes, start or restart the dev server and open the app in the Browser pane.
- **Fix, don't pile on.** If something breaks, fix it before adding features.
- Don't add features, screens or libraries that aren't in the spec without asking me first.

## Design rules
- Match the prototype closely at 1440×900; must stay usable at 1280×800 (min width 1200px).
- Use the design tokens from the README exactly (OKLCH colours, Geist + Geist Mono, radii, spacing). Define them once as CSS variables.
- Dark UI, restrained accent (amber), 8 colour-coded pads. No generic dashboard styling, gradients or emoji.
- Keyboard is the main instrument: A S D F J K L ; = pads, Z X C V B = drums, Space = play. Keys must respond instantly and ignore key-repeat.

## Technical guardrails
- Keep the audio engine in its own module (e.g. `src/engine/`), separate from UI components. The UI calls the engine; the engine never reads UI state.
- Audio timing must come from the Web Audio clock (lookahead scheduler or Tone.js Transport), never from `requestAnimationFrame` or `setTimeout`.
- The drum rack and piano roll must edit the **same** pattern data (see "Data model" in the README).
- Draw waveforms on `<canvas>`; compute waveform peaks off the main thread.
- Save projects and uploaded audio locally (IndexedDB) so work survives a page reload.
- Test with short WAV and MP3 files. Handle bad or unsupported files with a clear message.
