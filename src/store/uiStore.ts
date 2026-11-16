// Screen state that is not part of the saved project and is never undone.
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

export type Workspace = 'chop' | 'sketch' | 'export';
export type ChopMode = 'capture' | 'perform';
export type ToastTone = 'accent' | 'dim' | 'record' | 'success';

export type AudioStatus = 'loading' | 'ready' | 'missing';

export interface DialogAction {
  label: string;
  kind?: 'primary' | 'danger';
  /** Runs when chosen. The dialog closes first unless `keepOpen` is set. */
  run?(): void;
  keepOpen?: boolean;
}

export interface DialogSpec {
  title: string;
  lines: string[];
  actions: DialogAction[];
}

export interface UiState {
  workspace: Workspace;
  chopMode: ChopMode;
  transport: 'idle' | 'song' | 'loop';
  recPhase: 'off' | 'count' | 'rec';
  /** Notes of the take being recorded, drawn as they arrive. Not in the project until the take ends. */
  takeNotes: { triggerId: number; lane: number; start: number; len: number | null }[];
  /** Index of the channel whose piano roll is open (Milestone 7). */
  pianoRoll: number | null;
  /** The selected notes: in the open piano roll, or in the performance. */
  selection: { kind: 'roll' | 'perf'; ids: string[] } | null;
  /** Notes copied with Cmd/Ctrl+C. `pastes` counts how often they have been pasted, so each paste lands further along. */
  clipboard: { kind: 'roll' | 'perf'; notes: unknown[]; pastes: number } | null;
  /** Which bar (0–3) of the 4-bar pattern the rack shows. The piano roll shows the two bars around it. */
  rackBar: number;
  /** MIDI keyboard: not asked yet, connected (with the device names), refused, or not available in this browser. */
  midi: { state: 'off' | 'on' | 'denied' | 'unsupported'; devices: string[] };
  /** Lowest note shown in the piano roll (a two-octave window). */
  rollLow: number;
  /** Length, in steps, of a note drawn in the piano roll. */
  rollDrawLen: 1 | 2 | 4 | 8;
  rollVelocityLane: boolean;
  /** Which rack is shown in Sketch. */
  rackTab: 'drums' | 'instruments';
  /** Drum rack: steps on/off, or velocity bars. */
  rackView: 'steps' | 'velocity';
  sound: { sampleRate: number; state: 'locked' | 'running' | 'interrupted' };
  toast: { id: number; text: string; tone: ToastTone; color?: string } | null;
  /** The pad shown in the editor and outlined in the pad row. */
  selectedPad: number;
  /** Counts presses per pad; a change makes that pad flash. */
  padHits: number[];
  /** Counts live hits per drum channel; a change makes that channel flash. */
  drumHits: number[];
  /** Waveform zoom: seconds visible in the main waveform. */
  zoom: 12 | 24 | 48;
  /** A song being read, decoded and analysed. */
  upload: { name: string; percent: number; stage: string } | null;
  uploadError: string | null;
  /** Goes up whenever new waveform data is ready, so views redraw. */
  peaksVersion: number;
  /** Is each song's audio decoded and playable, still loading, or missing from this browser? */
  audioStatus: Record<string, AudioStatus>;
  saveState: 'saved' | 'unsaved' | 'saving' | 'error';
  /** Project revision at the time of the last downloaded backup (null = never). */
  backupRev: number | null;
  /** The app cannot be used: open in another tab, or the saved project is from a newer version. */
  blocked: 'other-tab' | 'newer' | null;
  dialog: DialogSpec | null;
  /** The export in progress, finished or failed. */
  exportRun: { phase: 'idle' | 'running' | 'done' | 'error'; stage: string; percent: number; message: string };

  setWorkspace(ws: Workspace): void;
  toggleChopMode(): void;
  /** `color` overrides the dot colour (e.g. a pad's colour). */
  showToast(text: string, tone?: ToastTone, color?: string): void;
  clearToast(id: number): void;
}

let toastId = 0;

export const uiStore = createStore<UiState>()((set) => ({
  workspace: 'chop',
  chopMode: 'capture',
  transport: 'idle',
  recPhase: 'off',
  takeNotes: [],
  pianoRoll: null,
  selection: null,
  rollLow: 48,
  rollDrawLen: 2,
  rollVelocityLane: false,
  clipboard: null,
  rackBar: 0,
  midi: { state: 'off', devices: [] },
  rackTab: 'drums',
  rackView: 'steps',
  sound: { sampleRate: 0, state: 'locked' },
  toast: null,
  selectedPad: 0,
  padHits: [0, 0, 0, 0, 0, 0, 0, 0],
  drumHits: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  zoom: 24,
  upload: null,
  uploadError: null,
  peaksVersion: 0,
  audioStatus: {},
  saveState: 'saved',
  backupRev: null,
  blocked: null,
  dialog: null,
  exportRun: { phase: 'idle', stage: '', percent: 0, message: '' },

  setWorkspace: (workspace) => set({ workspace }),
  toggleChopMode: () => set((s) => ({ chopMode: s.chopMode === 'capture' ? 'perform' : 'capture' })),
  showToast: (text, tone = 'accent', color) => set({ toast: { id: ++toastId, text, tone, color } }),
  clearToast: (id) => set((s) => (s.toast?.id === id ? { toast: null } : s)),
}));

export const useUi = <T>(selector: (s: UiState) => T): T => useStore(uiStore, selector);
