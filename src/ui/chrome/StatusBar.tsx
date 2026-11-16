import { useEffect } from 'react';
import { downloadBackup } from '../../bridge/session';
import { useProject } from '../../store/projectStore';
import { useUi, type ToastTone, type UiState } from '../../store/uiStore';
import { connectMidi } from '../../bridge/midi';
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

/** MIDI keyboard status. Click to connect (the browser may ask for permission). */
function MidiChip() {
  const midi = useUi((s) => s.midi);
  if (midi.state === 'unsupported') return <span title="This browser cannot use MIDI keyboards. Chrome, Edge and Firefox can.">MIDI not available here</span>;
  const on = midi.state === 'on' && midi.devices.length > 0;
  const label = on ? midi.devices.join(', ') : midi.state === 'on' ? 'no keyboard found' : midi.state === 'denied' ? 'blocked · try again' : 'connect keyboard';
  return (
    <button
      className={styles.midi}
      data-on={on}
      title={on ? 'Your MIDI keyboard plays the instrument whose piano roll is open, or the first instrument. Click to look for keyboards again.' : 'Connect a MIDI keyboard to play the instruments'}
      onClick={() => void connectMidi()}
    >
      <span className={styles.midiDot} data-midi-dot data-on={on} />
      MIDI · {label}
    </button>
  );
}

export function StatusBar() {
  const workspace = useUi((s) => s.workspace);
  const chopMode = useUi((s) => s.chopMode);
  const recPhase = useUi((s) => s.recPhase);
  const pianoRoll = useUi((s) => s.pianoRoll);
  const sampleRate = useUi((s) => s.sound.sampleRate);
  const soundState = useUi((s) => s.sound.state);
  const saveState = useUi((s) => s.saveState);
  const backupRev = useUi((s) => s.backupRev);
  const rev = useProject((s) => s.rev);
  const { text, color, hints } = status({ workspace, chopMode, recPhase, pianoRoll });
  const backedUp = backupRev !== null && backupRev === rev;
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
      <span className={styles.right}>
        <MidiChip />
        <span>·</span>
        <span>{rate}</span>
        <span>·</span>
        {saveState === 'error' ? (
          <>
            <span className={styles.saveError} role="alert">
              Not saved — storage problem
            </span>
            <button className={`${styles.statusButton} ${styles.errorButton}`} onClick={() => void downloadBackup()}>
              Download backup
            </button>
          </>
        ) : (
          // "All changes saved" only appears when the database has confirmed the latest change.
          <span title="Saved in this browser only. Download a backup to keep a safe copy." aria-live="polite">
            {saveState === 'saved' ? 'All changes saved' : saveState === 'saving' ? 'Saving…' : 'Unsaved changes'}
          </span>
        )}
        <span>·</span>
        {backedUp ? (
          <span>Backed up</span>
        ) : (
          <button className={`${styles.statusButton} ${styles.notBackedUp}`} title="Download a backup file" onClick={() => void downloadBackup()}>
            Not backed up
          </button>
        )}
      </span>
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
