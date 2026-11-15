import { useEffect, useRef, useState } from 'react';
import { playPosition, seekSong } from '../../bridge/engineBridge';
import { getPeaks } from '../../bridge/library';
import { selectPad, trimPadEdge } from '../../bridge/pads';
import { PAD_LABELS, padAt, padColor } from '../../model/pads';
import type { Pad, TrackMeta } from '../../model/schema';
import { projectStore, useProject } from '../../store/projectStore';
import { uiStore, useUi } from '../../store/uiStore';
import styles from './Chop.module.css';
import { BAR_PLAYED, BAR_UNPLAYED, drawBars, fitCanvas } from './drawBars';
import { barHeights, rulerTicks, timeAtX, viewFor, ZOOMS } from './viewMath';

const MAIN_BARS = 240;
const OVERVIEW_BARS = 200;

/** Pointer down + drag on an element calls `onSeek` with the pointer's x position inside `area`. */
function startDrag(
  e: React.PointerEvent<HTMLElement>,
  area: HTMLElement,
  onMove: (x: number, width: number) => void,
  onEnd: () => void,
): void {
  const el = e.currentTarget;
  el.setPointerCapture(e.pointerId);
  const at = (ev: { clientX: number }): void => {
    const r = area.getBoundingClientRect();
    onMove(ev.clientX - r.left, r.width);
  };
  at(e);
  const move = (ev: PointerEvent): void => at(ev);
  const end = (): void => {
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', end);
    el.removeEventListener('pointercancel', end);
    onEnd();
  };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

export function Waveforms({ track }: { track: TrackMeta }) {
  const zoom = useUi((s) => s.zoom);
  const peaksVersion = useUi((s) => s.peaksVersion);
  const selectedPad = useUi((s) => s.selectedPad);
  const pads = useProject((s) => s.project.pads);
  const duration = track.durationSec;
  const [view, setView] = useState(() => viewFor(0, zoom, duration));

  const mainCanvas = useRef<HTMLCanvasElement>(null);
  const ovCanvas = useRef<HTMLCanvasElement>(null);
  const waveArea = useRef<HTMLDivElement>(null);
  const playhead = useRef<HTMLDivElement>(null);
  const ovPlayhead = useRef<HTMLDivElement>(null);
  const ovWindow = useRef<HTMLDivElement>(null);
  /** While dragging on the main waveform the view stays put (no paging under the pointer). */
  const frozenView = useRef<{ win: number; start: number } | null>(null);
  const padsRef = useRef(pads);
  const redraw = useRef(true);
  useEffect(() => {
    padsRef.current = pads;
    redraw.current = true;
  }, [pads]);

  // One drawing loop: it only reads the engine's position; it never drives sound.
  useEffect(() => {
    const peaks = getPeaks(track.audioId);
    let frame = 0;
    let drawn = { start: -1, win: -1, played: -1, ovPlayed: -1 };
    redraw.current = true;
    const observer = new ResizeObserver(() => (redraw.current = true));
    if (mainCanvas.current) observer.observe(mainCanvas.current);
    if (ovCanvas.current) observer.observe(ovCanvas.current);

    const draw = (): void => {
      const now = playPosition();
      // While a chop from this song is sounding, the playhead shows where the chop is.
      const chop = now.padPlayhead && padsRef.current[now.padPlayhead.pad]?.trackId === track.id ? now.padPlayhead.sec : null;
      const pos = Math.min(duration, chop ?? now.songSec);
      const v = frozenView.current ?? viewFor(pos, zoom, duration);
      if (v.start !== drawn.start || v.win !== drawn.win) setView(v);
      const main = mainCanvas.current;
      const ov = ovCanvas.current;
      if (main && ov) {
        if (fitCanvas(main)) redraw.current = true;
        if (fitCanvas(ov)) redraw.current = true;
        const force = redraw.current;
        const played = v.win > 0 ? Math.floor(((pos - v.start) / v.win) * MAIN_BARS) : 0;
        const ovPlayed = duration > 0 ? Math.floor((pos / duration) * OVERVIEW_BARS) : 0;
        const colorOf = (count: number, from: number, span: number, playedBars: number, dim: number) => (j: number): string => {
          const isPlayed = j < playedBars;
          const pad = padAt(padsRef.current, track.id, from + ((j + 0.5) / count) * span);
          return pad >= 0 ? padColor(pad, isPlayed ? 1 : dim) : isPlayed ? BAR_PLAYED : BAR_UNPLAYED;
        };
        if (force || v.start !== drawn.start || v.win !== drawn.win || played !== drawn.played) {
          const heights = peaks ? barHeights(peaks.values, peaks.perSec, v.start, v.win, MAIN_BARS) : new Float32Array(0);
          drawBars(main, heights, colorOf(MAIN_BARS, v.start, v.win, played, 0.55), { insetTop: 26, insetBottom: 10 });
        }
        if (force || ovPlayed !== drawn.ovPlayed) {
          const heights = peaks ? barHeights(peaks.values, peaks.perSec, 0, duration, OVERVIEW_BARS) : new Float32Array(0);
          drawBars(ov, heights, colorOf(OVERVIEW_BARS, 0, duration, ovPlayed, 0.75), { insetTop: 5, insetBottom: 5 });
        }
        drawn = { start: v.start, win: v.win, played, ovPlayed };
        redraw.current = false;
      }
      if (playhead.current) {
        const frac = v.win > 0 ? (pos - v.start) / v.win : 0;
        playhead.current.style.left = `${frac * 100}%`;
        playhead.current.style.visibility = frac < 0 || frac > 1 ? 'hidden' : 'visible';
      }
      if (ovPlayhead.current) ovPlayhead.current.style.left = `${duration > 0 ? (pos / duration) * 100 : 0}%`;
      if (ovWindow.current && duration > 0) {
        ovWindow.current.style.left = `${(v.start / duration) * 100}%`;
        ovWindow.current.style.width = `${(v.win / duration) * 100}%`;
      }
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [track.audioId, track.id, duration, zoom, peaksVersion]);

  const seekOnMain = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return;
    const v = (frozenView.current = viewFor(playPosition().songSec, zoom, duration));
    startDrag(
      e,
      e.currentTarget,
      (x, width) => seekSong(timeAtX(x, width, v.start, v.win, duration)),
      () => (frozenView.current = null),
    );
  };
  const seekOnOverview = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return;
    startDrag(e, e.currentTarget, (x, width) => seekSong(timeAtX(x, width, 0, duration, duration)), () => undefined);
  };
  /** Dragging a handle is one undo step, however far it moves. */
  const dragHandle = (i: number, edge: 'start' | 'end') => (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0 || !waveArea.current) return;
    e.stopPropagation();
    const v = (frozenView.current = view);
    projectStore.getState().beginGesture();
    let first = true;
    startDrag(
      e,
      waveArea.current,
      (x, width) => {
        if (first) return void (first = false); // the press itself does not move the edge
        trimPadEdge(i, edge, timeAtX(x, width, v.start, v.win, duration));
      },
      () => {
        frozenView.current = null;
        projectStore.getState().endGesture();
      },
    );
  };

  const hasPeaks = getPeaks(track.audioId) !== undefined;
  const here = pads.map((p, i) => ({ p, i })).filter((x): x is { p: Pad; i: number } => x.p !== null && x.p.trackId === track.id);
  const visible = view.win > 0 ? here.filter(({ p }) => p.end > view.start && p.start < view.start + view.win) : [];

  return (
    <>
      <div className={styles.overview} onPointerDown={seekOnOverview} role="img" aria-label="Whole song. Click or drag to jump">
        <canvas ref={ovCanvas} className={styles.canvas} aria-hidden="true" />
        <div ref={ovWindow} className={styles.ovWindow} />
        {here.map(({ p, i }) => (
          <div key={i} className={styles.flag} style={{ left: `${(p.start / duration) * 100}%`, background: padColor(i) }} />
        ))}
        <div ref={ovPlayhead} className={styles.ovPlayhead} />
      </div>

      <div className={styles.wave}>
        <div className={styles.ruler} aria-hidden="true">
          {rulerTicks(view.start, view.win).map((t) => (
            <div key={t.left} className={styles.tick} style={{ left: t.left }}>
              {t.label}
            </div>
          ))}
        </div>
        <div ref={waveArea} className={styles.waveArea} onPointerDown={seekOnMain} role="group" aria-label="Waveform. Click or drag to jump">
          <div className={styles.midline} />
          <canvas ref={mainCanvas} className={styles.canvas} aria-hidden="true" />
          {visible.map(({ p, i }) => {
            const selected = selectedPad === i;
            const color = padColor(i);
            return (
              <div
                key={i}
                className={styles.region}
                style={{
                  left: `${((p.start - view.start) / view.win) * 100}%`,
                  width: `${((p.end - p.start) / view.win) * 100}%`,
                  background: padColor(i, selected ? 0.16 : 0.06),
                }}
              >
                <div className={styles.regionEdge} style={{ left: 0, background: color }} />
                <button
                  className={styles.regionLabel}
                  style={{ background: color }}
                  aria-label={`Select pad ${PAD_LABELS[i]}: ${p.name}`}
                  aria-pressed={selected}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => selectPad(i)}
                >
                  {PAD_LABELS[i]}
                  <span className={styles.regionName}>{p.name}</span>
                </button>
                {selected && (
                  <>
                    <div className={styles.regionEdge} style={{ right: 0, background: color }} />
                    <div className={styles.handle} style={{ left: -7 }} title="Drag start" onPointerDown={dragHandle(i, 'start')}>
                      <div className={styles.handleGrip} style={{ background: color }} />
                    </div>
                    <div className={styles.handle} style={{ right: -7 }} title="Drag end" onPointerDown={dragHandle(i, 'end')}>
                      <div className={styles.handleGrip} style={{ background: color }} />
                    </div>
                  </>
                )}
              </div>
            );
          })}
          <div ref={playhead} className={styles.playhead} />
          {!hasPeaks && <div className={styles.loading}>Loading waveform…</div>}
        </div>
        <div className={styles.zoom} role="group" aria-label="Zoom">
          {ZOOMS.map((z) => (
            <button key={z} className={styles.zoomButton} aria-pressed={zoom === z} onClick={() => uiStore.setState({ zoom: z })}>
              {z}s
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
