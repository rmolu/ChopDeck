import { useEffect } from 'react';
import { useUi, type ToastTone, type UiState } from '../../store/uiStore';
import styles from './StatusBar.module.css';

type Hint = [keys: string, text: string];

const PANIC: Hint = ['⇧ Space', 'All sounds off'];

function status(s: Pick<UiState, 'workspace' | 'chopMode' | 'recPhase' | 'pianoRoll'>): { text: string; color: string; hints: Hint[] } {
  if (s.workspace === 'chop') {
    const capture = s.chopMode === 'capture';
    return {
      text: capture ? 'Capture: keys drop cue points' : 'Perform: keys play chops',
      color: capture ? 'var(--record)' : 'var(--accent)',
      hints: [['Space', 'Play'], ['A–;', 'Pads'], ['M', 'Capture / Perform'], ['1 2 3', 'Workspaces'], PANIC],
    };
  }
  if (s.workspace === 'sketch') {
    const text = s.recPhase === 'rec' ? 'Recording performance' : s.recPhase === 'count' ? 'Count-in' : 'Sketch: pads and drums are live';
    const hints: Hint[] =
      s.pianoRoll !== null
        ? [['Space', 'Play loop'], ['↑ ↓', 'Transpose'], ['⇧ ↑', 'Octave'], ['← →', 'Move'], ['⌫', 'Delete'], ['Esc', 'Close piano roll']]
        : [['Space', 'Play loop'], ['A–;', 'Chops'], ['Z–B', 'Drums'], ['R', 'Record'], ['⌫', 'Delete note'], ['← →', 'Nudge']];
    return { text, color: s.recPhase !== 'off' ? 'var(--record)' : 'var(--led-on)', hints: [...hints, PANIC] };
  }
  return { text: 'Export', color: 'var(--accent)', hints: [['Space', 'Preview'], ['1 2 3', 'Workspaces'], PANIC] };
}

export function StatusBar() {
  const workspace = useUi((s) => s.workspace);
  const chopMode = useUi((s) => s.chopMode);
  const recPhase = useUi((s) => s.recPhase);
  const pianoRoll = useUi((s) => s.pianoRoll);
  const sampleRate = useUi((s) => s.sound.sampleRate);
  const soundState = useUi((s) => s.sound.state);
  const { text, color, hints } = status({ workspace, chopMode, recPhase, pianoRoll });
  const rate =
    soundState === 'locked'
      ? 'Sound is off: click or press a key to switch it on'
      : soundState === 'interrupted'
        ? 'Click or press a key to re-enable sound'
        : `${+(sampleRate / 1000).toFixed(1)} kHz`;

  return (
    <footer className={styles.bar}>
      <span className={styles.mode} style={{ color }}>
        {text}
      </span>
      {hints.map(([keys, label]) => (
        <span className={styles.hint} key={keys}>
          <span className={styles.keyChip}>{keys}</span>
          {label}
        </span>
      ))}
      {/* "All changes saved" may only appear when it is true; saving arrives in Milestone 5. */}
      <span className={styles.right}>{rate} · Changes are not saved yet</span>
    </footer>
  );
}

const TONES: Record<ToastTone, string> = {
  accent: 'var(--accent)',
  dim: 'var(--dim)',
  record: 'var(--record)',
  success: 'var(--success)',
};

export function Toast() {
  const toast = useUi((s) => s.toast);
  const clearToast = useUi((s) => s.clearToast);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => clearToast(toast.id), 1900);
    return () => clearTimeout(timer);
  }, [toast, clearToast]);
  return (
    <div role="status" aria-live="polite">
      {toast && (
        <div className={styles.toast} style={{ '--toast-dot': toast.color ?? TONES[toast.tone] } as React.CSSProperties}>
          {toast.text}
        </div>
      )}
    </div>
  );
}
