import { useEffect, useRef } from 'react';
import { getPeaks } from '../../bridge/library';
import { padPress, padRelease, toggleStar } from '../../bridge/pads';
import { PAD_HUES, PAD_LABELS, padColor, padInk } from '../../model/pads';
import type { Pad, TrackMeta } from '../../model/schema';
import { useProject } from '../../store/projectStore';
import { useUi } from '../../store/uiStore';
import styles from './Chop.module.css';
import { barHeights } from './viewMath';

const MINI_BARS = 26;

function miniBars(pad: Pad, track: TrackMeta | undefined): number[] {
  const peaks = track && getPeaks(track.audioId);
  if (!peaks) return Array.from({ length: MINI_BARS }, () => 0.08);
  return Array.from(barHeights(peaks.values, peaks.perSec, pad.start, pad.end - pad.start, MINI_BARS), (h) => Math.max(0.08, h));
}

function PadTile({ index }: { index: number }) {
  const pad = useProject((s) => s.project.pads[index]);
  const track = useProject((s) => (pad ? s.project.tracks.find((t) => t.id === pad.trackId) : undefined));
  const selected = useUi((s) => s.selectedPad === index);
  const hits = useUi((s) => s.padHits[index]);
  const capture = useUi((s) => s.chopMode === 'capture');
  useUi((s) => s.peaksVersion); // redraw the mini waveform when its song's peaks arrive
  // Until its song is decoded (or if the file is missing) a pad is dimmed and silent.
  const dim = useUi((s) => (track ? s.audioStatus[track.audioId] !== 'ready' : false));
  const el = useRef<HTMLButtonElement>(null);
  const label = PAD_LABELS[index];

  // Press flash: ~150 ms, scale 0.965 and brighter.
  useEffect(() => {
    if (hits === 0) return;
    el.current?.animate(
      [{ transform: 'scale(0.965)', filter: pad ? 'brightness(1.3)' : 'none' }, { transform: 'none', filter: 'none' }],
      { duration: 150, easing: 'ease-out' },
    );
  }, [hits, pad]);

  const source = `pad-pointer-${index}`;
  const handlers = {
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      padPress(index, source, true);
    },
    onPointerUp: () => padRelease(source),
    onPointerCancel: () => padRelease(source),
    // Enter on a focused pad plays it like a click (Space stays the transport).
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && !e.repeat) padPress(index, `pad-enter-${index}`, true);
    },
    onKeyUp: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') padRelease(`pad-enter-${index}`);
    },
  };

  if (!pad) {
    return (
      <button ref={el} className={styles.pad} data-empty="true" data-selected={selected} aria-label={`Pad ${label}: empty`} {...handlers}>
        <span className={styles.padTop}>
          <span className={styles.padKey}>{label}</span>
        </span>
        <span className={styles.padBody}>
          <span className={styles.padHint}>{capture ? `Press ${label} while playing` : ''}</span>
        </span>
        <span className={styles.padName}>Empty</span>
      </button>
    );
  }
  const hue = PAD_HUES[index];
  return (
    <div className={styles.padWrap}>
    <button
      ref={el}
      className={styles.pad}
      data-selected={selected}
      data-dim={dim}
      aria-label={`Pad ${label}: ${pad.name}, ${(pad.end - pad.start).toFixed(2)} seconds${dim ? ', not ready' : ''}`}
      style={{
        background: padColor(index),
        color: padInk(index),
        boxShadow: `inset 0 1px 0 oklch(1 0 0 / 0.35), 0 2px 0 oklch(0.45 0.1 ${hue})`,
      }}
      {...handlers}
    >
      <span className={styles.padTop}>
        <span className={styles.padKey} style={{ background: `oklch(0.2 0.03 ${hue} / 0.2)`, color: `oklch(0.18 0.03 ${hue})` }}>
          {label}
        </span>
        <span className={styles.padDur}>{(pad.end - pad.start).toFixed(2)}s</span>
      </span>
      <span className={styles.padBody} aria-hidden="true">
        {miniBars(pad, track).map((h, k) => (
          <span key={k} className={styles.padBar} style={{ height: `${h * 100}%`, background: `oklch(0.22 0.04 ${hue} / 0.5)` }} />
        ))}
      </span>
      <span className={styles.padName}>{pad.name}</span>
    </button>
      <button
        className={styles.padStar}
        data-on={pad.starred}
        aria-pressed={pad.starred}
        aria-label={`${pad.starred ? 'Unstar' : 'Star'} ${pad.name}`}
        title={pad.starred ? 'Starred: Find samples will keep this chop. Click to unstar.' : 'Star this chop so Find samples keeps it'}
        style={{ color: padInk(index) }}
        onClick={() => toggleStar(index)}
      >
        <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true">
          <path d="M10 1.8l2.5 5.2 5.7.8-4.1 4 1 5.7L10 14.8 4.9 17.5l1-5.7-4.1-4 5.7-.8z" fill={pad.starred ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        </svg>
      </button>
    </div>
  );
}

export function PadRow() {
  return (
    <div className={styles.padRow} role="group" aria-label="Sample pads">
      {PAD_LABELS.map((_, i) => (
        <PadTile key={i} index={i} />
      ))}
    </div>
  );
}
