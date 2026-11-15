// The one shared project document, with undo/redo. Every screen reads and writes this.
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { defaultProject } from '../model/defaults';
import { clampBpm, clampTrackBpm, cleanProjectName } from '../model/limits';
import type { Project } from '../model/schema';
import { emptyHistory, record, redo, undo, type History } from './history';

export interface ProjectState {
  project: Project;
  /** Goes up by one on every project change (used later for "All changes saved"). */
  rev: number;
  history: History<Project>;
  /** True while a drag is in progress: the whole drag is one undo step. */
  gesture: boolean;
  gestureRecorded: boolean;

  /** Change the project. Outside a gesture each call is one undo step. */
  update(change: (p: Project) => Project): void;
  /** Change the project without an undo step (e.g. choosing which song is shown). */
  updateSilently(change: (p: Project) => Project): void;
  beginGesture(): void;
  endGesture(): void;
  undo(): boolean;
  redo(): boolean;
  /** Swap in a whole project (upload, removal, restore): not undoable, clears history. */
  replace(project: Project): void;
  /** Open a project read from the database or a backup, at the revision it was saved with. */
  load(project: Project, rev: number): void;

  setBpm(bpm: number): void;
  setName(name: string): boolean;
  toggleLoop(): void;
  toggleMetronome(): void;
  setTrackBpm(trackId: string, bpm: number): void;
  setTrackKey(trackId: string, key: string | null): void;
}

export const createProjectStore = (initial: Project = defaultProject()) =>
  createStore<ProjectState>()((set, get) => ({
    project: initial,
    rev: 0,
    history: emptyHistory<Project>(),
    gesture: false,
    gestureRecorded: false,

    update(change) {
      const s = get();
      const next = change(s.project);
      if (next === s.project) return;
      const skipRecord = s.gesture && s.gestureRecorded;
      set({
        project: next,
        rev: s.rev + 1,
        history: skipRecord ? s.history : record(s.history, s.project),
        gestureRecorded: s.gesture ? true : s.gestureRecorded,
      });
    },
    updateSilently(change) {
      const s = get();
      const next = change(s.project);
      if (next !== s.project) set({ project: next, rev: s.rev + 1 });
    },
    beginGesture: () => set({ gesture: true, gestureRecorded: false }),
    endGesture: () => set({ gesture: false, gestureRecorded: false }),

    undo() {
      const s = get();
      const r = undo(s.history, s.project);
      if (!r) return false;
      set({ project: r.state, history: r.history, rev: s.rev + 1, gesture: false, gestureRecorded: false });
      return true;
    },
    redo() {
      const s = get();
      const r = redo(s.history, s.project);
      if (!r) return false;
      set({ project: r.state, history: r.history, rev: s.rev + 1, gesture: false, gestureRecorded: false });
      return true;
    },
    replace(project) {
      set((s) => ({ project, rev: s.rev + 1, history: emptyHistory<Project>(), gesture: false, gestureRecorded: false }));
    },

    load(project, rev) {
      set({ project, rev, history: emptyHistory<Project>(), gesture: false, gestureRecorded: false });
    },

    setBpm(bpm) {
      const value = clampBpm(bpm);
      get().update((p) => (p.bpm === value ? p : { ...p, bpm: value }));
    },
    setName(raw) {
      const name = cleanProjectName(raw);
      if (name === null) return false;
      get().update((p) => (p.name === name ? p : { ...p, name }));
      return true;
    },
    toggleLoop: () => get().update((p) => ({ ...p, loop: !p.loop })),
    toggleMetronome: () => get().update((p) => ({ ...p, metronome: !p.metronome })),
    setTrackBpm(trackId, bpm) {
      const value = clampTrackBpm(bpm);
      get().update((p) => {
        const t = p.tracks.find((x) => x.id === trackId);
        if (!t || (t.bpm === value && t.bpmSource === 'manual')) return p;
        return { ...p, tracks: p.tracks.map((x) => (x.id === trackId ? { ...x, bpm: value, bpmSource: 'manual' as const } : x)) };
      });
    },
    setTrackKey(trackId, key) {
      get().update((p) => {
        const t = p.tracks.find((x) => x.id === trackId);
        if (!t || t.key === key) return p;
        return { ...p, tracks: p.tracks.map((x) => (x.id === trackId ? { ...x, key } : x)) };
      });
    },
  }));

export const projectStore = createProjectStore();

export const useProject = <T>(selector: (s: ProjectState) => T): T => useStore(projectStore, selector);
