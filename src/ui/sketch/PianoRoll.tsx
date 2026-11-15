import { useEffect, useRef } from 'react';
import { clearRoll, drumPress, nudgeRoot, selectRollNote, setPlayMode, setRollNotes, togglePianoRoll } from '../../bridge/sketch';
import { onFrame } from '../../bridge/visualClock';
import { deleteNote, drawNote, moveNote, noteName, resizeNote, setVelocity } from '../../model/patterns';
import type { Note } from '../../model/schema';
import { projectStore, useProject } from '../../store/projectStore';
import { uiStore, useUi } from '../../store/uiStore';
import styles from './Sketch.module.css';

const ROWS = 24;
const ROW_H = 13;
const BLACK = [1, 3, 6, 8, 10];
const DRAW_LENGTHS: [1 | 2 | 4 | 8, string][] = [
  [1, '1/16'],
  [2, '1/8'],
  [4, '1/4'],
  [8, '1/2'],
];
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Follow the pointer until it is released. The whole drag is one undo step. */
function drag(onMove: (e: PointerEvent) => void): void {
  const store = projectStore.getState();
  store.beginGesture();
  const end = (): void => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    projectStore.getState().endGesture();
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

export function PianoRoll({ index }: { index: number }) {
  const ch = useProject((s) => s.project.channels[index]);
  const variation = useProject((s) => s.project.variation);
  const notes = useProject((s) => s.project.channels[index]?.patterns[s.project.variation]) ?? [];
  const low = useUi((s) => s.rollLow);
  const drawLen = useUi((s) => s.rollDrawLen);
  const velLane = useUi((s) => s.rollVelocityLane);
  const selectedId = useUi((s) => (s.selection?.kind === 'roll' ? s.selection.id : null));
  const grid = useRef<HTMLDivElement>(null);
  const playhead = useRef<HTMLDivElement>(null);

  // Playhead: drawing only.
  useEffect(
    () =>
      onFrame((pos) => {
        const el = playhead.current;
        if (!el) return;
        const on = pos.transport === 'loop';
        el.style.opacity = on ? '1' : '0';
        if (on) el.style.left = `${((pos.step % 16) / 16) * 100}%`;
      }),
    [],
  );

  if (!ch) return null;
  const high = low + ROWS - 1;
  const current = (): Note[] => {
    const p = projectStore.getState().project;
    return p.channels[index]?.patterns[p.variation] ?? [];
  };

  /** Drag a note in time and pitch. Every position is worked out from the notes as they were at the start. */
  const startMove = (e: React.PointerEvent, id: string, original: Note[]): void => {
    const rect = grid.current!.getBoundingClientRect();
    const note = original.find((n) => n.id === id)!;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let lastPitch = note.pitch;
    drag((ev) => {
      const step = clamp(note.step + Math.round((ev.clientX - x0) / (rect.width / 16)), 0, 15);
      const pitch = clamp(note.pitch - Math.round((ev.clientY - y0) / ROW_H), 0, 127);
      setRollNotes(index, moveNote(original, id, step, pitch));
      if (pitch !== lastPitch) {
        lastPitch = pitch;
        drumPress(index, pitch, note.len); // hear the new pitch
      }
    });
  };

  const onGridDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const step = clamp(Math.floor(((e.clientX - rect.left) / rect.width) * 16), 0, 15);
    const pitch = clamp(high - Math.floor((e.clientY - rect.top) / ROW_H), 0, 127);
    const drawn = drawNote(current(), step, pitch, drawLen);
    const note = drawn.find((n) => n.step === step)!;
    startMove(e, note.id, drawn);
    setRollNotes(index, drawn);
    selectRollNote(note.id);
    drumPress(index, pitch, note.len);
  };

  const onNoteDown = (e: React.PointerEvent, note: Note): void => {
    e.stopPropagation();
    if (e.button !== 0) return;
    selectRollNote(note.id);
    startMove(e, note.id, current());
    drumPress(index, note.pitch, note.len);
  };

  const onResizeDown = (e: React.PointerEvent, note: Note): void => {
    e.stopPropagation();
    if (e.button !== 0) return;
    selectRollNote(note.id);
    const rect = grid.current!.getBoundingClientRect();
    const original = current();
    drag((ev) => {
      const len = Math.round(((ev.clientX - rect.left) / rect.width) * 16) - note.step;
      setRollNotes(index, resizeNote(original, note.id, clamp(len, 1, 16 - note.step)));
    });
  };

  const remove = (e: React.SyntheticEvent, note: Note): void => {
    e.stopPropagation();
    e.preventDefault();
    setRollNotes(index, deleteNote(current(), note.id));
    selectRollNote(null);
  };

  const onVelDown = (e: React.PointerEvent<HTMLDivElement>, note: Note): void => {
    if (e.button !== 0) return;
    selectRollNote(note.id);
    const rect = e.currentTarget.parentElement!.getBoundingClientRect();
    const set = (y: number): void => setRollNotes(index, setVelocity(current(), note.id, clamp(Math.round((1 - (y - rect.top) / rect.height) * 127), 1, 127)));
    drag((ev) => set(ev.clientY));
    set(e.clientY);
  };

  const visible = notes.filter((n) => n.pitch >= low && n.pitch <= high);
  const above = notes.filter((n) => n.pitch > high).length;
  const below = notes.filter((n) => n.pitch < low).length;
  const setUi = uiStore.setState;

  return (
    <div className={styles.roll} aria-label={`${ch.name} piano roll`} role="region">
      <div className={styles.rollHead}>
        <span className={styles.rollTitle}>Piano roll</span>
        <span className={styles.cardSub}>
          {ch.name} · {ch.sampleName} · Pattern {variation}
        </span>
        <div className={styles.rollControls}>
          <div className={styles.seg} role="group" aria-label="Note length mode" title="One-shot: the whole sound plays. Hold: the sound lasts as long as the drawn note.">
            {(['oneshot', 'hold'] as const).map((m) => (
              <button key={m} className={styles.segButton} aria-pressed={ch.play === m} onClick={() => setPlayMode(index, m)}>
                {m === 'oneshot' ? 'One-shot' : 'Hold'}
              </button>
            ))}
          </div>
          <div className={styles.stepper} role="group" aria-label="Root note">
            <span className={styles.headLabel}>Root</span>
            <button className={styles.stepperButton} aria-label="Root down" disabled={ch.root <= 24} onClick={() => nudgeRoot(index, -1)}>
              ‹
            </button>
            <span className={styles.rootValue}>{noteName(ch.root)}</span>
            <button className={styles.stepperButton} aria-label="Root up" disabled={ch.root >= 96} onClick={() => nudgeRoot(index, 1)}>
              ›
            </button>
          </div>
          <div className={styles.stepper} role="group" aria-label="Octave range">
            <span className={styles.headLabel}>Octave</span>
            <button className={styles.stepperButton} aria-label="Octave down" disabled={low <= 0} onClick={() => setUi({ rollLow: Math.max(0, low - 12) })}>
              –
            </button>
            <span className={styles.rangeValue}>
              {noteName(low)} – {noteName(high)}
            </span>
            <button className={styles.stepperButton} aria-label="Octave up" disabled={low >= 104} onClick={() => setUi({ rollLow: Math.min(104, low + 12) })}>
              +
            </button>
          </div>
          <div className={styles.stepper}>
            <span className={styles.headLabel}>Draw</span>
            <div className={styles.segWell} role="group" aria-label="Draw length">
              {DRAW_LENGTHS.map(([len, label]) => (
                <button key={len} className={styles.segMonoSmall} aria-pressed={drawLen === len} onClick={() => setUi({ rollDrawLen: len })}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <button className={styles.toggle} role="switch" aria-checked={velLane} onClick={() => setUi({ rollVelocityLane: !velLane })}>
            Velocity
            <span className={styles.toggleTrack} data-on={velLane}>
              <span className={styles.toggleDot} />
            </span>
          </button>
          <button className={styles.smallButton} onClick={() => clearRoll(index)}>
            Clear
          </button>
          <button className={styles.collapse} onClick={() => togglePianoRoll(null)}>
            Collapse
          </button>
        </div>
      </div>

      <div className={styles.rollBody}>
        <div className={styles.keys}>
          {Array.from({ length: ROWS }, (_, r) => {
            const pitch = high - r;
            const kind = pitch === ch.root ? 'root' : BLACK.includes(pitch % 12) ? 'black' : 'white';
            return (
              <button
                key={pitch}
                className={styles.pianoKey}
                data-kind={kind}
                aria-label={`Play ${noteName(pitch)}`}
                onPointerDown={(e) => {
                  if (e.button === 0) drumPress(index, pitch, drawLen);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.repeat) drumPress(index, pitch, drawLen);
                }}
              >
                {pitch === ch.root || pitch % 12 === 0 ? noteName(pitch) : ''}
              </button>
            );
          })}
        </div>
        <div className={styles.rollGrid} ref={grid} onPointerDown={onGridDown} onContextMenu={(e) => e.preventDefault()}>
          {Array.from({ length: ROWS }, (_, r) => {
            const pitch = high - r;
            return <div key={pitch} className={styles.rollRow} data-kind={pitch === ch.root ? 'root' : BLACK.includes(pitch % 12) ? 'black' : 'white'} style={{ top: r * ROW_H }} />;
          })}
          <div className={styles.rollLines} />
          {visible.map((n) => (
            <div
              key={n.id}
              className={styles.rollNote}
              role="button"
              tabIndex={0}
              aria-label={`${noteName(n.pitch)}, step ${n.step + 1}, ${n.len} ${n.len === 1 ? 'step' : 'steps'} long`}
              data-selected={n.id === selectedId}
              style={{
                left: `${(n.step / 16) * 100}%`,
                top: (high - n.pitch) * ROW_H,
                width: `calc(${(n.len / 16) * 100}% - 2px)`,
                background: `oklch(0.82 0.14 78 / ${(0.45 + (0.55 * n.vel) / 127).toFixed(2)})`,
              }}
              onPointerDown={(e) => onNoteDown(e, n)}
              onFocus={() => selectRollNote(n.id)}
              onDoubleClick={(e) => remove(e, n)}
              onContextMenu={(e) => remove(e, n)}
            >
              {noteName(n.pitch)}
              <div className={styles.rollResize} onPointerDown={(e) => onResizeDown(e, n)} />
            </div>
          ))}
          {above > 0 && <span className={`${styles.rollMore} ${styles.rollMoreTop}`}>{above} above</span>}
          {below > 0 && <span className={`${styles.rollMore} ${styles.rollMoreBottom}`}>{below} below</span>}
          <div className={styles.rollPlayhead} ref={playhead} />
        </div>
        {velLane && (
          <>
            <span className={styles.velLabel}>Vel</span>
            <div className={styles.velLane}>
              {notes.map((n) => (
                <div
                  key={n.id}
                  className={styles.velBar}
                  role="slider"
                  aria-label={`Velocity of the note on step ${n.step + 1}`}
                  aria-valuemin={1}
                  aria-valuemax={127}
                  aria-valuenow={n.vel}
                  data-selected={n.id === selectedId}
                  style={{ left: `calc(${(n.step / 16) * 100}% + 2px)`, height: `${(n.vel / 127) * 100}%` }}
                  onPointerDown={(e) => onVelDown(e, n)}
                />
              ))}
            </div>
          </>
        )}
      </div>
      <div className={styles.rollHint}>
        Click to draw, drag to move, drag a note's right edge to resize, double-click or right-click to delete. ↑ ↓ transposes the selected note. These
        are the same notes as the steps above.
      </div>
    </div>
  );
}
