import { useEffect, useRef, useState } from 'react';
import { playPosition, seekSong } from '../../bridge/engineBridge';
import { getPeaks } from '../../bridge/library';
import type { TrackMeta } from '../../model/schema';
import { uiStore, useUi } from '../../store/uiStore';
import styles from './Chop.module.css';
import { drawBars, fitCanvas } from './drawBars';
import { barHeights, rulerTicks, timeAtX, viewFor, ZOOMS } from './viewMath';

const MAIN_BARS = 240;
const OVERVIEW_BARS = 200;

/** Pointer down + drag on an element calls `onSeek` with the pointer's x position inside it. */
function useSeekDrag(onStart: () => void, onSeek: (x: number, width: number) => void, onEnd: () => void) {
  return {
    onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
      if (e.button !== 0) return;
      const el = e.currentTarget;
      el.setPointerCapture(e.pointerId);
      onStart();
      const seek = (ev: { clientX: number }): void => {
        const r = el.getBoundingClientRect();
        onSeek(ev.clientX - r.left, r.width);
      };
      seek(e);
      const move = (ev: PointerEvent): void => seek(ev);
      const end = (): void => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', end);
        el.removeEventListener('pointercancel', end);
        onEnd();
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
    },
  };
}

export function Waveforms({ track }: { track: TrackMeta }) {
  const zoom = useUi((s) => s.zoom);
  const peaksVersion = useUi((s) => s.peaksVersion);
  const duration = track.durationSec;
  const [view, setView] = useState(() => viewFor(0, zoom, duration));

  const mainCanvas = useRef<HTMLCanvasElement>(null);
  const ovCanvas = useRef<HTMLCanvasElement>(null);
  const playhead = useRef<HTMLDivElement>(null);
  const ovPlayhead = useRef<HTMLDivElement>(null);
  const ovWindow = useRef<HTMLDivElement>(null);
  /** While dragging on the main waveform the view stays put (no paging under the pointer). */
  const frozenView = useRef<{ win: number; start: number } | null>(null);

  // One drawing loop: it only reads the engine's position; it never drives sound.
  useEffect(() => {
    const peaks = getPeaks(track.audioId);
    let frame = 0;
    let drawn = { start: -1, win: -1, played: -1, ovPlayed: -1 };
    let force = true;
    const observer = new ResizeObserver(() => (force = true));
    if (mainCanvas.current) observer.observe(mainCanvas.current);
    if (ovCanvas.current) observer.observe(ovCanvas.current);

    const draw = (): void => {
      const pos = Math.min(duration, playPosition().songSec);
      const v = frozenView.current ?? viewFor(pos, zoom, duration);
      if (v.start !== drawn.start || v.win !== drawn.win) setView(v);
      const main = mainCanvas.current;
      const ov = ovCanvas.current;
      if (main && ov) {
        if (fitCanvas(main)) force = true;
        if (fitCanvas(ov)) force = true;
        const played = v.win > 0 ? Math.floor(((pos - v.start) / v.win) * MAIN_BARS) : 0;
        const ovPlayed = duration > 0 ? Math.floor((pos / duration) * OVERVIEW_BARS) : 0;
        if (force || v.start !== drawn.start || v.win !== drawn.win || played !== drawn.played) {
          const heights = peaks ? barHeights(peaks.values, peaks.perSec, v.start, v.win, MAIN_BARS) : new Float32Array(0);
          drawBars(main, heights, played, { insetTop: 26, insetBottom: 10 });
        }
        if (force || ovPlayed !== drawn.ovPlayed) {
          const heights = peaks ? barHeights(peaks.values, peaks.perSec, 0, duration, OVERVIEW_BARS) : new Float32Array(0);
          drawBars(ov, heights, ovPlayed, { insetTop: 5, insetBottom: 5 });
        }
        drawn = { start: v.start, win: v.win, played, ovPlayed };
        force = false;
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
  }, [track.audioId, duration, zoom, peaksVersion]);

  const mainDrag = useSeekDrag(
    () => (frozenView.current = viewFor(playPosition().songSec, zoom, duration)),
    (x, width) => {
      const v = frozenView.current!;
      seekSong(timeAtX(x, width, v.start, v.win, duration));
    },
    () => (frozenView.current = null),
  );
  const ovDrag = useSeekDrag(
    () => undefined,
    (x, width) => seekSong(timeAtX(x, width, 0, duration, duration)),
    () => undefined,
  );
  const hasPeaks = getPeaks(track.audioId) !== undefined;

  return (
    <>
      <div className={styles.overview} {...ovDrag} aria-label="Whole song. Click or drag to jump">
        <canvas ref={ovCanvas} className={styles.canvas} />
        <div ref={ovWindow} className={styles.ovWindow} />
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
        <div className={styles.waveArea} {...mainDrag} aria-label="Waveform. Click or drag to jump">
          <div className={styles.midline} />
          <canvas ref={mainCanvas} className={styles.canvas} />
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
