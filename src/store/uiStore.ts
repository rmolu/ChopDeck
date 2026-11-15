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
  toast: { id: number; text: string; tone: ToastTone } | null;

  setWorkspace(ws: Workspace): void;
  toggleChopMode(): void;
  showToast(text: string, tone?: ToastTone): void;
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

  setWorkspace: (workspace) => set({ workspace }),
  toggleChopMode: () => set((s) => ({ chopMode: s.chopMode === 'capture' ? 'perform' : 'capture' })),
  showToast: (text, tone = 'accent') => set({ toast: { id: ++toastId, text, tone } }),
  clearToast: (id) => set((s) => (s.toast?.id === id ? { toast: null } : s)),
}));

export const useUi = <T>(selector: (s: UiState) => T): T => useStore(uiStore, selector);
