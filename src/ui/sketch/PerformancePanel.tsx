import { useEffect, useRef } from 'react';
import { record } from '../../bridge/engineBridge';
import {
  changeSelectedLength,
  changeSelectedVelocity,
  clearPerformance,
  deleteSelectedPerfNote,
  quantizePerformance,
  selectPerfNote,
  selectPerfNotes,
  setPerfBars,
  setPerfNotes,
} from '../../bridge/performance';
import { setVariation } from '../../bridge/sketch';
import { GRID_LABELS, gridSteps } from '../../bridge/snapshot';
import { onFrame } from '../../bridge/visualClock';
import { PAD_LABELS, padColor } from '../../model/pads';
import { drawPerfNote, movePerfNotes, perfPosition, resizePerfNotes, setPerfVelocity } from '../../model/performance';
import { PATTERN_IDS, type PerfNote } from '../../model/schema';
import { marqueeJustEnded, startMarquee } from './marquee';
import { projectStore, useProject } from '../../store/projectStore';
import { uiStore, useUi } from '../../store/uiStore';
import styles from './Sketch.module.css';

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

/** Briefly light a lane and its pad tile (a recorded note just played). */
function flashLane(lane: number): void {
  for (const el of document.querySelectorAll<HTMLElement>(`[data-lane-row="${lane}"]`)) {
    el.animate([{ background: padColor(lane, 0.12) }, { background: 'transparent' }], { duration: 150, easing: 'ease-out' });
  }
  for (const el of document.querySelectorAll<HTMLElement>(`[data-pad="${lane}"]:not([data-empty="true"])`)) {
    el.animate([{ transform: 'scale(0.965)', filter: 'brightness(1.3)' }, { transform: 'none', filter: 'none' }], { duration: 150, easing: 'ease-out' });
  }
}

function RecordButton({ bars }: { bars: number }) {
  const phase = useUi((s) => s.recPhase);
  const count = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (phase !== 'count') return;
    return onFrame((pos) => {
      if (count.current && pos.countBeatsLeft !== null) count.current.textContent = String(pos.countBeatsLeft);
    });
  }, [phase]);
  return (
    <button className={styles.recButton} data-phase={phase} aria-pressed={phase !== 'off'} title="Record performance (R)" onClick={record}>
      <span className={styles.recDot} />
      {phase === 'rec' ? (
        'Recording · stop'
      ) : phase === 'count' ? (
        <>
          Count-in <span ref={count} />
        </>
      ) : (
        `Record ${bars} bars`
      )}
    </button>
  );
}

function Footer({ note, grid, count }: { note: PerfNote | undefined; grid: number | null; count: number }) {
  const padName = useProject((s) => (note ? (s.project.pads[note.lane]?.name ?? 'Empty pad') : ''));
  if (count > 1) {
    return (
      <div className={styles.perfFoot}>
        <span className={styles.footName}>{count} notes selected</span>
        <span className={styles.perfHint}>Drag to move them together, drag a right edge to resize, Cmd/Ctrl+C then V to copy and paste.</span>
        <button className={styles.footDelete} onClick={deleteSelectedPerfNote}>
          Delete
        </button>
      </div>
    );
  }
  if (!note) {
    return (
      <div className={styles.perfFoot}>
        <span className={styles.perfHint}>
          Click to draw, drag to move, drag a note's right edge to resize, right-click to delete. Hold and drag on empty space to select several. Press R to record.
        </span>
      </div>
    );
  }
  const step = grid ?? 1;
  return (
    <div className={styles.perfFoot}>
      <span className={styles.footName}>
        <span className={styles.footChip} style={{ background: padColor(note.lane) }} />
        {PAD_LABELS[note.lane]} · {padName}
      </span>
      <span className={styles.footMono}>{perfPosition(note.start)}</span>
      <div className={styles.stepper} role="group" aria-label="Note length">
        <span>Length</span>
        <button className={styles.footButton} aria-label="Shorter" onClick={() => changeSelectedLength(-1)}>
          –
        </button>
        <span className={styles.footValue} style={{ minWidth: 60 }}>
          {Number(note.len.toFixed(2))} {note.len === 1 ? 'step' : 'steps'}
        </span>
        <button className={styles.footButton} aria-label={`Longer by ${step} step`} onClick={() => changeSelectedLength(1)}>
          +
        </button>
      </div>
      <div className={styles.stepper} role="group" aria-label="Note velocity">
        <span>Velocity</span>
        <button className={styles.footButton} aria-label="Softer" onClick={() => changeSelectedVelocity(-8)}>
          –
        </button>
        <span className={styles.footValue} style={{ minWidth: 30 }}>
          {note.vel}
        </span>
        <button className={styles.footButton} aria-label="Louder" onClick={() => changeSelectedVelocity(8)}>
          +
        </button>
      </div>
      <button className={styles.footDelete} onClick={deleteSelectedPerfNote}>
        Delete
      </button>
    </div>
  );
}

export function PerformancePanel() {
  const rollOpen = useUi((s) => s.pianoRoll !== null);
  const phase = useUi((s) => s.recPhase);
  const takeNotes = useUi((s) => s.takeNotes);
  const selectedIds = useUi((s) => (s.selection?.kind === 'perf' ? s.selection.ids : null)) ?? [];
  const variation = useProject((s) => s.project.variation);
  const perfBars = useProject((s) => s.project.perfBars);
  const quantize = useProject((s) => s.project.quantize);
  const allNotes = useProject((s) => s.project.perfNotes);
  const pads = useProject((s) => s.project.pads);
  /** The grid for drawing and snapping (a quarter of a beat when recording is set to Free). */
  const grid = gridSteps(quantize);
  const total = perfBars * 16;
  const notes = allNotes.filter((n) => n.start < total);
  const selected = selectedIds.length === 1 ? notes.find((n) => n.id === selectedIds[0]) : undefined;
  const selectedNow = (): string[] => {
    const sel = uiStore.getState().selection;
    return sel?.kind === 'perf' ? sel.ids : [];
  };
  const locked = phase !== 'off';

  const roll = useRef<HTMLDivElement>(null);
  const vel = useRef<HTMLDivElement>(null);
  const playhead = useRef<HTMLDivElement>(null);
  const countNum = useRef<HTMLSpanElement>(null);

  // Playhead, count-in number and the flash when a recorded note plays. Drawing only.
  useEffect(() => {
    let last = -1;
    return onFrame((pos) => {
      const ui = uiStore.getState();
      const p = projectStore.getState().project;
      const len = p.perfBars * 16;
      const playing = pos.transport === 'loop';
      const at = playing && ui.recPhase !== 'count' ? pos.step % len : 0;
      if (playhead.current) {
        playhead.current.style.left = `${(at / len) * 100}%`;
        playhead.current.style.background = ui.recPhase === 'rec' ? 'var(--record)' : 'var(--text)';
      }
      if (countNum.current && pos.countBeatsLeft !== null) countNum.current.textContent = String(pos.countBeatsLeft);
      if (playing && ui.recPhase !== 'count' && last >= 0) {
        // Notes whose start the playhead passed since the last frame (the loop may have wrapped).
        const moved = (at - last + len) % len;
        if (moved > 0 && moved < 4) {
          for (const n of p.perfNotes) {
            const ahead = (n.start - last + len) % len;
            if (n.start < len && ahead > 0 && ahead <= moved) flashLane(n.lane);
          }
        }
      }
      last = playing ? at : -1;
    });
  }, []);

  const current = (): PerfNote[] => projectStore.getState().project.perfNotes;

  /** Drag a note (and every other selected note with it) in time and lane. */
  const startMove = (e: React.PointerEvent, id: string, original: PerfNote[]): void => {
    const rect = roll.current!.getBoundingClientRect();
    const note = original.find((n) => n.id === id)!;
    const ids = selectedNow().includes(id) ? selectedNow() : [id];
    const x0 = e.clientX;
    const y0 = e.clientY;
    drag((ev) => {
      const target = note.start + ((ev.clientX - x0) / rect.width) * total;
      const dStart = Math.round(target / grid) * grid - note.start;
      const dLane = Math.round((ev.clientY - y0) / (rect.height / 8));
      setPerfNotes(movePerfNotes(original, ids, dStart, dLane, total));
    });
  };

  /** Drag the right edge: this note, and every other selected note, gets longer or shorter by the same amount. */
  const onResizeDown = (e: React.PointerEvent, note: PerfNote): void => {
    e.stopPropagation();
    if (e.button !== 0 || locked) return;
    if (!selectedNow().includes(note.id)) selectPerfNote(note.id);
    const ids = selectedNow().includes(note.id) ? selectedNow() : [note.id];
    const rect = roll.current!.getBoundingClientRect();
    const original = current();
    drag((ev) => {
      const end = ((ev.clientX - rect.left) / rect.width) * total;
      const d = Math.round((end - (note.start + note.len)) / grid) * grid;
      setPerfNotes(resizePerfNotes(original, ids, d, Math.min(grid, 1), total));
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
        const a = box.x0 * total;
        const b = box.x1 * total;
        const top = Math.floor(box.y0 * 8);
        const bottom = Math.min(7, Math.floor(box.y1 * 8 - 1e-6));
        selectPerfNotes(current().filter((n) => n.start < b && n.start + n.len > a && n.lane >= top && n.lane <= bottom && n.start < total).map((n) => n.id));
      },
      () => {
        if (locked) return;
        const lane = clamp(Math.floor(((y - rect.top) / rect.height) * 8), 0, 7);
        const drawn = drawPerfNote(current(), lane, ((x - rect.left) / rect.width) * total, grid, total);
        if (!drawn) return uiStore.getState().showToast('The performance is full (2000 notes)', 'dim');
        setPerfNotes(drawn.notes);
        selectPerfNote(drawn.id);
      },
    );
  };

  const onNoteDown = (e: React.PointerEvent, note: PerfNote): void => {
    e.stopPropagation();
    if (e.button !== 0) return;
    if (e.shiftKey) return selectPerfNote(note.id, true);
    if (!selectedNow().includes(note.id)) selectPerfNote(note.id);
    if (!locked) startMove(e, note.id, current());
  };

  /** Right-click: delete this note (or every selected note, if it is one of them). */
  const removeNote = (e: React.MouseEvent, note: PerfNote): void => {
    e.preventDefault();
    e.stopPropagation();
    if (locked || marqueeJustEnded()) return;
    const ids = selectedNow().includes(note.id) ? selectedNow() : [note.id];
    setPerfNotes(current().filter((n) => !ids.includes(n.id)));
    selectPerfNote(null);
  };

  const onVelDown = (e: React.PointerEvent, note: PerfNote): void => {
    if (e.button !== 0) return;
    selectPerfNote(note.id);
    if (locked) return;
    const rect = vel.current!.getBoundingClientRect();
    const set = (y: number): void => setPerfNotes(setPerfVelocity(current(), note.id, clamp(Math.round((1 - (y - rect.top) / rect.height) * 127), 1, 127)));
    drag((ev) => set(ev.clientY));
    set(e.clientY);
  };

  return (
    <section className={styles.perf} data-collapsed={rollOpen} aria-label="Performance">
      <div className={styles.perfHead}>
        <span className={styles.cardTitle}>Performance</span>
        <span className={styles.cardSub}>{rollOpen ? 'Collapsed while the piano roll is open. Esc returns to the rack.' : `Chops played over pattern ${variation}`}</span>
        <div className={styles.headRight}>
          <span className={styles.headLabel}>Pattern</span>
          <div className={styles.seg} role="group" aria-label="Performance pattern" title="Each pattern has its own performance, drums and instruments">
            {PATTERN_IDS.map((id) => (
              <button key={id} className={styles.patternButton} aria-pressed={variation === id} aria-label={`Pattern ${id}`} disabled={locked} onClick={() => setVariation(id)}>
                {id}
              </button>
            ))}
          </div>
          <div className={styles.seg} role="group" aria-label="Performance length">
            {([4, 8] as const).map((n) => (
              <button key={n} className={styles.segButton} aria-pressed={perfBars === n} disabled={locked} onClick={() => setPerfBars(n)}>
                {n} bars
              </button>
            ))}
          </div>
          <button className={styles.perfButton} disabled={locked} onClick={quantizePerformance}>
            Quantize <span className={styles.perfButtonMono}>{GRID_LABELS[quantize === 'Off' ? 'b/4' : quantize]}</span>
          </button>
          <button className={styles.perfButton} disabled={locked} onClick={clearPerformance}>
            Clear
          </button>
          <RecordButton bars={perfBars} />
        </div>
      </div>
      {!rollOpen && (
        <>
          <div className={styles.perfGrid}>
            <span />
            <div className={styles.barLabels} aria-hidden="true">
              {Array.from({ length: perfBars }, (_, b) => (
                <span key={b} className={styles.barLabel} style={{ left: `${(b / perfBars) * 100}%` }}>
                  {b + 1}
                </span>
              ))}
            </div>
            <div className={styles.laneLabels}>
              {pads.map((pad, i) => (
                <div key={i} className={styles.laneLabel} data-empty={!pad}>
                  <span className={styles.laneChip} style={pad ? { background: padColor(i) } : undefined}>
                    {PAD_LABELS[i]}
                  </span>
                  <span className={styles.laneName}>{pad ? pad.name : 'Empty'}</span>
                </div>
              ))}
            </div>
            <div className={styles.perfRoll} ref={roll} data-locked={locked} onPointerDown={onGridDown} onContextMenu={(e) => e.preventDefault()}>
              <div className={styles.laneRows}>
                {pads.map((_, i) => (
                  <div key={i} className={styles.laneRow} data-odd={i % 2 === 1}>
                    <div className={styles.laneFlash} data-lane-row={i} />
                  </div>
                ))}
              </div>
              <div
                className={styles.perfLines}
                style={{
                  background: `linear-gradient(90deg, oklch(0.36 0.008 265) 1px, transparent 1px) 0 0 / ${100 / perfBars}% 100%, linear-gradient(90deg, oklch(0.25 0.008 265) 1px, transparent 1px) 0 0 / ${100 / (perfBars * 4)}% 100%, linear-gradient(90deg, oklch(0.195 0.006 265) 1px, transparent 1px) 0 0 / ${100 / (total / Math.max(grid, 0.5))}% 100%`,
                }}
              />
              {notes.map((n) => (
                <div
                  key={n.id}
                  className={styles.perfNote}
                  role="button"
                  tabIndex={0}
                  aria-label={`Pad ${PAD_LABELS[n.lane]}, ${perfPosition(n.start)}, ${Number(n.len.toFixed(2))} steps`}
                  data-selected={selectedIds.includes(n.id)}
                  style={{
                    left: `${(n.start / total) * 100}%`,
                    width: `calc(${(n.len / total) * 100}% - 1px)`,
                    top: `calc(${n.lane * 12.5}% + 3px)`,
                    background: padColor(n.lane, +(0.4 + (0.6 * n.vel) / 127).toFixed(2)),
                  }}
                  onPointerDown={(e) => onNoteDown(e, n)}
                  onFocus={() => {
                    if (!selectedNow().includes(n.id)) selectPerfNote(n.id);
                  }}
                  onContextMenu={(e) => removeNote(e, n)}
                >
                  <div className={styles.perfResize} onPointerDown={(e) => onResizeDown(e, n)} />
                </div>
              ))}
              {takeNotes.map((n) => (
                <div
                  key={`take-${n.triggerId}`}
                  className={`${styles.perfNote} ${styles.takeNote}`}
                  style={{
                    left: `${(n.start / total) * 100}%`,
                    width: `calc(${((n.len ?? grid) / total) * 100}% - 1px)`,
                    top: `calc(${n.lane * 12.5}% + 3px)`,
                    background: padColor(n.lane),
                  }}
                />
              ))}
              {phase === 'count' && (
                <div className={styles.countIn} role="status">
                  <div className={styles.countInner}>
                    <span className={styles.countNum} ref={countNum} />
                    <span className={styles.countText}>Count-in. Play pads on the downbeat.</span>
                  </div>
                </div>
              )}
              <div className={styles.perfPlayhead} ref={playhead} />
            </div>
            <div className={styles.perfVelLabel}>Velocity</div>
            <div className={styles.perfVel} ref={vel}>
              {notes.map((n) => (
                <div
                  key={n.id}
                  className={styles.perfVelBar}
                  role="slider"
                  aria-label={`Velocity of pad ${PAD_LABELS[n.lane]} at ${perfPosition(n.start)}`}
                  aria-valuemin={1}
                  aria-valuemax={127}
                  aria-valuenow={n.vel}
                  style={{ left: `calc(${(n.start / total) * 100}% + 1px)`, height: `${(n.vel / 127) * 100}%`, background: selectedIds.includes(n.id) ? 'var(--text)' : padColor(n.lane) }}
                  onPointerDown={(e) => onVelDown(e, n)}
                />
              ))}
            </div>
          </div>
          <Footer note={selected} grid={grid} count={selectedIds.length} />
        </>
      )}
    </section>
  );
}
