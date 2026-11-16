import { useEffect, useRef } from 'react';
import * as engine from '../../engine';
import {
  clearRoll,
  deleteRackChannel,
  drumPress,
  nudgeRoot,
  selectRollNote,
  selectRollNotes,
  setInstrument,
  setPlayMode,
  setRollNotes,
  setScale,
  togglePianoRoll,
} from '../../bridge/sketch';
import { playFrom } from '../../bridge/engineBridge';
import { GRID_LABELS, gridSteps } from '../../bridge/snapshot';
import { onFrame } from '../../bridge/visualClock';
import { deleteNotes, drawNote, isPoly, moveNotes, newNoteId, noteName, resizeNote, setVelocity, snapDown, snapTo } from '../../model/patterns';
import { KEY_NAMES, scaleDegree, scaleFromKey, SCALES } from '../../model/scales';
import type { Note, Scale } from '../../model/schema';
import { projectStore, useProject } from '../../store/projectStore';
import { uiStore, useUi } from '../../store/uiStore';
import { marqueeJustEnded, startMarquee } from './marquee';
import styles from './Sketch.module.css';

const ROW_H = 13;
/** Every key from C1 to B8 (as the app names them) is there; the roll scrolls up and down through them. */
const LOW_PITCH = 12;
const HIGH_PITCH = 107;
const ROWS = HIGH_PITCH - LOW_PITCH + 1;
/** All four bars; two are visible at a time and the roll scrolls sideways. */
const SPAN = 64;
const HALF_SPAN = 32;
const KEYS_W = 62;
const BLACK = [1, 3, 6, 8, 10];
const DRAW_LENGTHS: [1 | 2 | 4 | 8, string][] = [
  [1, '1/4 beat'],
  [2, '1/2 beat'],
  [4, '1 beat'],
  [8, '2 beats'],
];
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Follow the pointer until it is released. The whole drag is one undo step. */
function drag(onMove: (e: PointerEvent) => void): void {
  projectStore.getState().beginGesture();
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
  const selected = useUi((s) => (s.selection?.kind === 'roll' ? s.selection.ids : null)) ?? [];
  const quantize = useProject((s) => s.project.quantize);
  const repeat = useProject((s) => s.project.repeatHalf);
  const scale = useProject((s) => s.project.scale);
  const songKey = useProject((s) => s.project.tracks.find((t) => t.id === s.project.currentTrackId)?.key ?? null);
  /** Grid size in steps (a step is a quarter of a beat). */
  const g = gridSteps(quantize);
  const from = 0;
  const grid = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  /** Notes of the other instruments in this pattern, drawn faintly behind so parts can be written against each other. */
  const others = useProject((s) => s.project.channels);

  // Open on the octaves the roll used to start at.
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = (HIGH_PITCH - (uiStore.getState().rollLow + 23)) * ROW_H;
  }, [index]);
  const playhead = useRef<HTMLDivElement>(null);

  // Playhead: drawing only.
  useEffect(
    () =>
      onFrame((pos) => {
        const el = playhead.current;
        if (!el) return;
        const p = projectStore.getState().project;
        void p;
        // The line runs through all four bars, the repeated ones included.
        const at = pos.step % 64;
        const on = pos.transport === 'loop';
        el.style.opacity = on ? '1' : '0';
        if (on) el.style.left = `${((at - from) / SPAN) * 100}%`;
      }),
    [],
  );

  if (!ch) return null;
  const poly = isPoly(ch);
  const high = HIGH_PITCH;
  /** Where editing stops: with Repeat on, bars 3–4 only show what bars 1–2 play. */
  const editEnd = repeat ? HALF_SPAN : SPAN;
  const current = (): Note[] => {
    const p = projectStore.getState().project;
    return p.channels[index]?.patterns[p.variation] ?? [];
  };
  const selectedNow = (): string[] => {
    const sel = uiStore.getState().selection;
    return sel?.kind === 'roll' ? sel.ids : [];
  };
  const stepAt = (clientX: number, rect: DOMRect): number => from + ((clientX - rect.left) / rect.width) * SPAN;

  /** Drag a note (and every other selected note with it) in time and pitch, from the notes as they were at the start. */
  const startMove = (e: React.PointerEvent, id: string, original: Note[]): void => {
    const rect = grid.current!.getBoundingClientRect();
    const note = original.find((n) => n.id === id)!;
    const ids = selectedNow().includes(id) ? selectedNow() : [id];
    const x0 = e.clientX;
    const y0 = e.clientY;
    let lastPitch = note.pitch;
    drag((ev) => {
      const dStep = snapTo(note.step + ((ev.clientX - x0) / rect.width) * SPAN, g) - note.step;
      const dPitch = -Math.round((ev.clientY - y0) / ROW_H);
      setRollNotes(index, moveNotes(original, ids, dStep, dPitch, poly));
      const pitch = clamp(note.pitch + dPitch, 0, 127);
      if (pitch !== lastPitch) {
        lastPitch = pitch;
        drumPress(index, pitch, note.len); // hear the new pitch
      }
    });
  };

  const onGridDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX;
    const y = e.clientY;
    // Hold and drag: a box that selects every note it touches. A plain click draws a note.
    startMarquee(
      e,
      e.currentTarget,
      styles.marquee,
      (box) => {
        const a = from + box.x0 * SPAN;
        const b = from + box.x1 * SPAN;
        const top = high - Math.floor((box.y0 * rect.height) / ROW_H);
        const bottom = high - Math.floor((box.y1 * rect.height - 0.01) / ROW_H);
        selectRollNotes(current().filter((n) => n.step < b && n.step + n.len > a && n.pitch <= top && n.pitch >= bottom).map((n) => n.id));
      },
      () => {
        if (stepAt(x, rect) >= editEnd) return uiStore.getState().showToast('Bars 3–4 repeat bars 1–2. Switch "Repeat bars 1–2" off (above the rack) to edit them.', 'dim');
        const step = clamp(snapDown(stepAt(x, rect), g), 0, editEnd - g);
        const pitch = clamp(high - Math.floor((y - rect.top) / ROW_H), LOW_PITCH, HIGH_PITCH);
        // The Draw length applies when it is longer than a grid cell; a new note is never shorter than one cell.
        const drawn = drawNote(current(), step, pitch, Math.max(g, drawLen), newNoteId(), poly);
        const note = drawn.find((n) => Math.abs(n.step - step) < 1e-3 && n.pitch === pitch)!;
        setRollNotes(index, drawn);
        selectRollNote(note.id);
        drumPress(index, pitch, note.len);
      },
    );
  };

  const onNoteDown = (e: React.PointerEvent, note: Note): void => {
    e.stopPropagation();
    if (e.button !== 0) return;
    if (e.shiftKey) return selectRollNote(note.id, true);
    if (!selectedNow().includes(note.id)) selectRollNote(note.id);
    startMove(e, note.id, current());
    drumPress(index, note.pitch, note.len);
  };

  /** Drag the right edge: this note, and every other selected note, gets longer or shorter by the same amount. */
  const onResizeDown = (e: React.PointerEvent, note: Note): void => {
    e.stopPropagation();
    if (e.button !== 0) return;
    if (!selectedNow().includes(note.id)) selectRollNote(note.id);
    const ids = selectedNow().includes(note.id) ? selectedNow() : [note.id];
    const rect = grid.current!.getBoundingClientRect();
    const original = current();
    drag((ev) => {
      const d = snapTo(stepAt(ev.clientX, rect) - (note.step + note.len), g);
      let next = original;
      for (const n of original) if (ids.includes(n.id)) next = resizeNote(next, n.id, Math.max(g, n.len + d), poly);
      setRollNotes(index, next);
    });
  };

  const remove = (e: React.SyntheticEvent, note: Note): void => {
    e.stopPropagation();
    e.preventDefault();
    if (marqueeJustEnded()) return;
    const ids = selectedNow().includes(note.id) ? selectedNow() : [note.id];
    setRollNotes(index, deleteNotes(current(), ids));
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

  const inRange = (n: Note): boolean => n.pitch >= LOW_PITCH && n.pitch <= HIGH_PITCH;
  const shown = notes.filter((n) => n.step < editEnd);
  const visible = shown.filter(inRange);
  /** Faded, not editable: bars 1–2 again in bars 3–4 (Repeat on), and the other instruments' notes. */
  const repeats = repeat ? visible.map((n) => ({ ...n, id: `${n.id}~ghost`, step: n.step + HALF_SPAN })) : [];
  const otherNotes = poly
    ? others.flatMap((c, ci) => (ci !== index && isPoly(c) ? (c.patterns[variation] ?? []).filter((n) => n.step < editEnd && inRange(n)).flatMap((n) => (repeat ? [n, { ...n, id: `${n.id}~g`, step: n.step + HALF_SPAN }] : [n])).map((n) => ({ n, name: c.name })) : []))
    : [];
  const scrollOctave = (dir: number): void => scroller.current?.scrollBy({ top: -dir * 12 * ROW_H, behavior: 'smooth' });
  const scrollToBars = (page: number): void => {
    const el = scroller.current;
    if (el) el.scrollTo({ left: page * (el.scrollWidth - KEYS_W) / 2, behavior: 'smooth' });
  };
  void low;
  const setUi = uiStore.setState;
  const left = (step: number): string => `${((step - from) / SPAN) * 100}%`;
  const song = scaleFromKey(songKey);

  return (
    <div className={styles.roll} aria-label={`${ch.name} piano roll`} role="region">
      <div className={styles.rollHead}>
        <span className={styles.rollTitle}>Piano roll</span>
        <span className={styles.cardSub}>
          {ch.name} · {ch.sampleName} · Pattern {variation}
        </span>
        <div className={styles.rollControls}>
          {poly ? (
            <label className={styles.stepper}>
              <span className={styles.headLabel}>Sound</span>
              <select className={styles.select} aria-label="Instrument sound" value={ch.instrument ?? ''} onChange={(e) => setInstrument(index, e.target.value)}>
                {engine.INSTRUMENTS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <>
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
            </>
          )}
          <div className={styles.stepper} role="group" aria-label="Scroll by octave" title="Or scroll up and down inside the piano roll">
            <span className={styles.headLabel}>Octave</span>
            <button className={styles.stepperButton} aria-label="Scroll one octave down" onClick={() => scrollOctave(-1)}>
              –
            </button>
            <button className={styles.stepperButton} aria-label="Scroll one octave up" onClick={() => scrollOctave(1)}>
              +
            </button>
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
          {poly && (
            <button className={styles.smallButton} title="Delete this instrument and its notes (Undo brings it back)" onClick={() => deleteRackChannel(index)}>
              Remove
            </button>
          )}
          <button className={styles.collapse} onClick={() => togglePianoRoll(null)}>
            Collapse
          </button>
        </div>
      </div>
      <div className={styles.rollTools}>
        <div className={styles.seg} role="group" aria-label="Scroll the piano roll to">
          {[0, 1].map((page) => (
            <button key={page} className={styles.segButton} style={{ whiteSpace: 'nowrap' }} title="Or scroll sideways inside the piano roll" onClick={() => scrollToBars(page)}>
              Bars {page * 2 + 1}–{page * 2 + 2}
            </button>
          ))}
        </div>
        <span className={styles.rollGridNote} title="Change the grid under Feel on the left. The same grid is used everywhere.">
          Grid <b>{GRID_LABELS[quantize === 'Off' ? 'b/4' : quantize]}</b>
        </span>
        <div className={styles.stepper}>
          <span className={styles.headLabel}>Draw</span>
          <div className={styles.segWell} role="group" aria-label="Length of a new note">
            {DRAW_LENGTHS.map(([len, label]) => (
              <button key={len} className={styles.segMonoSmall} aria-pressed={drawLen === len} title={`New notes are ${label} long (never shorter than one grid cell)`} onClick={() => setUi({ rollDrawLen: len })}>
                {label.replace(' beats', '').replace(' beat', '')}
              </button>
            ))}
          </div>
        </div>
        <div className={styles.stepper}>
          <span className={styles.headLabel}>Scale</span>
          <select className={styles.select} aria-label="Scale key" value={scale.root} disabled={scale.type === 'off'} onChange={(e) => setScale({ root: +e.target.value })}>
            {KEY_NAMES.map((k, i) => (
              <option key={k} value={i}>
                {k}
              </option>
            ))}
          </select>
          <select className={styles.select} aria-label="Scale type" value={scale.type} onChange={(e) => setScale({ type: e.target.value as Scale['type'] })}>
            {SCALES.map((sc) => (
              <option key={sc.id} value={sc.id}>
                {sc.name}
              </option>
            ))}
          </select>
          {song && (
            <button className={styles.smallButton} title="Highlight the scale of the current song's key" onClick={() => setScale(song)}>
              Use song key ({songKey})
            </button>
          )}
        </div>
      </div>

      <div className={styles.rollScroll} ref={scroller}>
        <div className={styles.rollInner}>
          <span className={styles.rollCorner} />
          <div
            className={styles.rollRuler}
            role="button"
            tabIndex={-1}
            aria-label="Bar ruler: click to play from that point"
            title="Click to play from here"
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              const rect = e.currentTarget.getBoundingClientRect();
              playFrom(snapDown(clamp(((e.clientX - rect.left) / rect.width) * SPAN, 0, SPAN - 1), Math.max(1, g)));
            }}
          >
            {Array.from({ length: 16 }, (_, beat) => (
              <span key={beat} className={styles.rollRulerMark} data-bar={beat % 4 === 0 || undefined} style={{ left: `${(beat / 16) * 100}%` }}>
                {beat % 4 === 0 ? `Bar ${beat / 4 + 1}${repeat && beat >= 8 ? ' (repeat)' : ''}` : (beat % 4) + 1}
              </span>
            ))}
          </div>
          <div className={styles.keys}>
            {Array.from({ length: ROWS }, (_, r) => {
              const pitch = high - r;
              const kind = !poly && pitch === ch.root ? 'root' : BLACK.includes(pitch % 12) ? 'black' : 'white';
              return (
                <button
                  key={pitch}
                  className={styles.pianoKey}
                  data-kind={kind}
                  data-scale={scaleDegree(pitch, scale) ?? undefined}
                  aria-label={`Play ${noteName(pitch)}`}
                  tabIndex={pitch % 12 === 0 ? 0 : -1}
                  onPointerDown={(e) => {
                    if (e.button === 0) drumPress(index, pitch, drawLen);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.repeat) drumPress(index, pitch, drawLen);
                  }}
                >
                  {noteName(pitch)}
                </button>
              );
            })}
          </div>
          <div className={styles.rollGrid} style={{ height: ROWS * ROW_H }} ref={grid} onPointerDown={onGridDown} onContextMenu={(e) => e.preventDefault()}>
            {Array.from({ length: ROWS }, (_, r) => {
              const pitch = high - r;
              return (
                <div
                  key={pitch}
                  className={styles.rollRow}
                  data-kind={!poly && pitch === ch.root ? 'root' : BLACK.includes(pitch % 12) ? 'black' : 'white'}
                  data-scale={scaleDegree(pitch, scale) ?? undefined}
                  style={{ top: r * ROW_H }}
                />
              );
            })}
            {/* Lines, strongest first: the bar line, every beat, every grid cell. */}
            <div
              className={styles.rollLines}
              style={{
                background: `linear-gradient(90deg, oklch(0.82 0.14 78 / 0.7) 2px, transparent 2px) 0 0 / 25% 100%, linear-gradient(90deg, oklch(0.4 0.008 265) 1px, transparent 1px) 0 0 / ${100 / 16}% 100%, linear-gradient(90deg, oklch(0.27 0.008 265) 1px, transparent 1px) 0 0 / ${(g / SPAN) * 100}% 100%`,
              }}
            />
            {repeat && <div className={styles.rollRepeatShade} title='Bars 3–4 repeat bars 1–2. Switch "Repeat bars 1–2" off (above the rack) to edit them.' />}
            {otherNotes.map(({ n, name }) => (
              <div
                key={`o-${name}-${n.id}`}
                className={styles.rollGhostOther}
                title={`${noteName(n.pitch)} in ${name}`}
                style={{ left: left(n.step), top: (high - n.pitch) * ROW_H, width: `calc(${(n.len / SPAN) * 100}% - 2px)` }}
              />
            ))}
            {repeats.map((n) => (
              <div key={n.id} className={styles.rollGhost} style={{ left: left(n.step), top: (high - n.pitch) * ROW_H, width: `calc(${(n.len / SPAN) * 100}% - 2px)` }}>
                {noteName(n.pitch)}
              </div>
            ))}
            {visible.map((n) => (
              <div
                key={n.id}
                className={styles.rollNote}
                role="button"
                tabIndex={0}
                aria-label={`${noteName(n.pitch)}, bar ${Math.floor(n.step / 16) + 1}, step ${Number(((n.step % 16) + 1).toFixed(2))}, ${Number(n.len.toFixed(2))} ${n.len === 1 ? 'step' : 'steps'} long`}
                data-selected={selected.includes(n.id)}
                style={{
                  left: left(n.step),
                  top: (high - n.pitch) * ROW_H,
                  width: `calc(${(n.len / SPAN) * 100}% - 2px)`,
                  background: `oklch(0.82 0.14 78 / ${(0.45 + (0.55 * n.vel) / 127).toFixed(2)})`,
                }}
                onPointerDown={(e) => onNoteDown(e, n)}
                onFocus={() => {
                  if (!selectedNow().includes(n.id)) selectRollNote(n.id);
                }}
                onDoubleClick={(e) => remove(e, n)}
                onContextMenu={(e) => remove(e, n)}
              >
                {noteName(n.pitch)}
                <div className={styles.rollResize} onPointerDown={(e) => onResizeDown(e, n)} />
              </div>
            ))}
            <div className={styles.rollPlayhead} ref={playhead} />
          </div>
          {velLane && (
            <>
              <span className={styles.rollVelLabel}>Vel</span>
              <div className={styles.rollVelLane}>
                {shown.map((n) => (
                  <div
                    key={n.id}
                    className={styles.velBar}
                    role="slider"
                    aria-label={`Velocity of ${noteName(n.pitch)} on step ${Number((n.step + 1).toFixed(2))}`}
                    aria-valuemin={1}
                    aria-valuemax={127}
                    aria-valuenow={n.vel}
                    data-selected={selected.includes(n.id)}
                    style={{ left: `calc(${left(n.step)} + 2px)`, width: `max(3px, calc(${100 / SPAN}% - 3px))`, height: `${(n.vel / 127) * 100}%` }}
                    onPointerDown={(e) => onVelDown(e, n)}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      </div>
      <div className={styles.rollHint}>
        Click to draw, drag a note to move it, drag its right edge to resize, right-click it to delete. Hold and drag on empty space to select several, Shift-click
        to add one; then move, resize, delete, or copy and paste them (Cmd/Ctrl+C, V). Scroll sideways for bars 3–4 and up or down for other octaves. Click the bar ruler to play from there. Cmd/Ctrl+A selects all, X cuts, D duplicates, ↑ ↓ moves an octave.{poly && otherNotes.length ? ' Grey notes belong to your other instruments.' : ''}{poly ? ' Notes on the same step make a chord.' : ''}
      </div>
    </div>
  );
}
