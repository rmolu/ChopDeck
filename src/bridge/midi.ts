// MIDI keyboard input (Web MIDI). Notes play the channel whose piano roll is open, or else the first
// instrument. While a take is being recorded, they are recorded into that channel.
import * as engine from '../engine';
import { isPoly } from '../model/patterns';
import { projectStore } from '../store/projectStore';
import { uiStore } from '../store/uiStore';
import { gridSteps } from './snapshot';
import { recordNoteEnd, recordNoteStart } from './takeNotes';

type Held = { id: number; rec: ReturnType<typeof recordNoteStart> };
const held = new Map<number, Held>(); // MIDI note number -> what it started
let access: MIDIAccess | null = null;
let warned = false;

/** Which channel a MIDI keyboard plays right now, or -1. */
export function midiTarget(): number {
  const ui = uiStore.getState();
  const channels = projectStore.getState().project.channels;
  if (ui.pianoRoll !== null && channels[ui.pianoRoll]) return ui.pianoRoll;
  return channels.findIndex(isPoly);
}

function onMessage(e: MIDIMessageEvent): void {
  const d = e.data;
  if (!d || d.length < 3) return;
  const kind = d[0] & 0xf0;
  const pitch = d[1];
  const vel = d[2];
  if (kind === 0x90 && vel > 0) {
    const channel = midiTarget();
    for (const el of document.querySelectorAll<HTMLElement>('[data-midi-dot]')) el.animate([{ opacity: 1, transform: 'scale(1.6)' }, { opacity: 0.5, transform: 'none' }], { duration: 180 });
    if (channel < 0) {
      if (!warned) uiStore.getState().showToast('Add an instrument in the Instrument rack (Sketch) to play it from your MIDI keyboard', 'dim');
      warned = true;
      return;
    }
    void engine.resume();
    off(pitch);
    held.set(pitch, { id: engine.noteOn(channel, pitch, vel), rec: recordNoteStart(channel, pitch, vel) });
    uiStore.setState((s) => ({ drumHits: s.drumHits.map((n, i) => (i === channel ? n + 1 : n)) }));
  } else if (kind === 0x80 || (kind === 0x90 && vel === 0)) {
    off(pitch);
  }
}

function off(pitch: number): void {
  const h = held.get(pitch);
  if (!h) return;
  held.delete(pitch);
  engine.noteOff(h.id);
  recordNoteEnd(h.rec, gridSteps(projectStore.getState().project.quantize));
}

function refresh(): void {
  if (!access) return;
  const devices: string[] = [];
  for (const input of access.inputs.values()) {
    input.onmidimessage = onMessage;
    if (input.state === 'connected') devices.push(input.name || 'MIDI keyboard');
  }
  uiStore.setState({ midi: { state: 'on', devices } });
}

/** Ask the browser for MIDI keyboards (it may show a permission question). */
export async function connectMidi(): Promise<void> {
  if (!('requestMIDIAccess' in navigator)) {
    uiStore.setState({ midi: { state: 'unsupported', devices: [] } });
    return;
  }
  try {
    access = await navigator.requestMIDIAccess();
    access.onstatechange = refresh;
    refresh();
    const n = uiStore.getState().midi.devices.length;
    uiStore.getState().showToast(n ? `MIDI keyboard connected: ${uiStore.getState().midi.devices.join(', ')}` : 'MIDI is on. Plug in a keyboard and it will appear.', n ? 'success' : 'dim');
  } catch {
    uiStore.setState({ midi: { state: 'denied', devices: [] } });
    uiStore.getState().showToast('The browser did not allow MIDI. Allow it in the site settings, then try again.', 'record');
  }
}

/** At startup: reconnect without asking if MIDI was already allowed; note it if this browser has none. */
export async function initMidi(): Promise<void> {
  if (!('requestMIDIAccess' in navigator)) {
    uiStore.setState({ midi: { state: 'unsupported', devices: [] } });
    return;
  }
  try {
    const status = await navigator.permissions.query({ name: 'midi' as PermissionName });
    if (status.state !== 'granted') return;
    access = await navigator.requestMIDIAccess();
    access.onstatechange = refresh;
    refresh();
  } catch {
    /* not allowed yet: the status bar offers a Connect button */
  }
}
