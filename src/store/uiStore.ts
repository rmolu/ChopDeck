// Screen state that is not part of the saved project and is never undone.
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

export type Workspace = 'chop' | 'sketch' | 'export';
export type ChopMode = 'capture' | 'perform';
export type ToastTone = 'accent' | 'dim' | 'record' | 'success';

export interface UiState {
  workspace: Workspace;
  chopMode: ChopMode;
  transport: 'idle' | 'song' | 'loop';
  recPhase: 'off' | 'count' | 'rec';
  /** Index of the channel whose piano roll is open (Milestone 7). */
  pianoRoll: number | null;
  selection: { kind: 'roll' | 'perf'; id: string } | null;
  sound: { sampleRate: number; state: 'locked' | 'running' | 'interrupted' };
  toast: { id: number; text: string; tone: ToastTone; color?: string } | null;
  /** The pad shown in the editor and outlined in the pad row. */
  selectedPad: number;
  /** Counts presses per pad; a change makes that pad flash. */
  padHits: number[];
  /** Waveform zoom: seconds visible in the main waveform. */
  zoom: 12 | 24 | 48;
  /** A song being read, decoded and analysed. */
  upload: { name: string; percent: number; stage: string } | null;
  uploadError: string | null;
  /** Goes up whenever new waveform data is ready, so views redraw. */
  peaksVersion: number;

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
  pianoRoll: null,
  selection: null,
  sound: { sampleRate: 0, state: 'locked' },
  toast: null,
  selectedPad: 0,
  padHits: [0, 0, 0, 0, 0, 0, 0, 0],
  zoom: 24,
  upload: null,
  uploadError: null,
  peaksVersion: 0,

  setWorkspace: (workspace) => set({ workspace }),
  toggleChopMode: () => set((s) => ({ chopMode: s.chopMode === 'capture' ? 'perform' : 'capture' })),
  showToast: (text, tone = 'accent', color) => set({ toast: { id: ++toastId, text, tone, color } }),
  clearToast: (id) => set((s) => (s.toast?.id === id ? { toast: null } : s)),
}));

export const useUi = <T>(selector: (s: UiState) => T): T => useStore(uiStore, selector);
