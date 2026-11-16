import { useEffect, useRef } from 'react';
import { padPress, padRelease, toggleOverlap } from '../../bridge/pads';
import { drumPress } from '../../bridge/sketch';
import { PAD_HUES, PAD_LABELS, padColor, padInk } from '../../model/pads';
import { useProject } from '../../store/projectStore';
import { useUi } from '../../store/uiStore';
import { drumKeyLabel } from '../../model/patterns';
import { flashChannel } from './DrumRack';
import styles from './Sketch.module.css';

function PadTile({ index }: { index: number }) {
  const pad = useProject((s) => s.project.pads[index]);
  const audioId = useProject((s) => (pad ? s.project.tracks.find((t) => t.id === pad.trackId)?.audioId : undefined));
  // Until its song is decoded (or if the file is missing) a pad is dimmed and silent.
  const dim = useUi((s) => (audioId ? s.audioStatus[audioId] !== 'ready' : false));
  const hits = useUi((s) => s.padHits[index]);
  const el = useRef<HTMLButtonElement>(null);
  const label = PAD_LABELS[index];
  const hue = PAD_HUES[index];

  useEffect(() => {
    if (hits === 0) return;
    el.current?.animate([{ transform: 'scale(0.965)', filter: pad ? 'brightness(1.3)' : 'none' }, { transform: 'none', filter: 'none' }], {
      duration: 150,
      easing: 'ease-out',
    });
  }, [hits, pad]);

  const source = `sketch-pad-${index}`;
  return (
    <button
      ref={el}
      className={styles.padTile}
      data-pad={index}
      data-empty={!pad}
      data-dim={dim}
      aria-label={pad ? `Pad ${label}: ${pad.name}${dim ? ', not ready' : ''}` : `Pad ${label}: empty`}
      style={pad ? { background: padColor(index), color: padInk(index), boxShadow: `inset 0 1px 0 oklch(1 0 0 / 0.35), 0 2px 0 oklch(0.45 0.1 ${hue})` } : undefined}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        padPress(index, source, true);
      }}
      onPointerUp={() => padRelease(source)}
      onPointerCancel={() => padRelease(source)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.repeat) padPress(index, `${source}-enter`, true);
      }}
      onKeyUp={(e) => {
        if (e.key === 'Enter') padRelease(`${source}-enter`);
      }}
    >
      <span className={styles.padKey} style={pad ? { background: `oklch(0.2 0.03 ${hue} / 0.2)`, color: `oklch(0.18 0.03 ${hue})` } : undefined}>
        {label}
      </span>
      <span className={styles.padName}>{pad ? pad.name : 'Empty'}</span>
    </button>
  );
}

function DrumKey({ index }: { index: number }) {
  const name = useProject((s) => s.project.channels[index]?.name);
  const keyLabel = useProject((s) => drumKeyLabel(s.project.channels[index]?.id ?? ''));
  const hits = useUi((s) => s.drumHits[index]);
  const el = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (hits > 0 && el.current?.parentElement) flashChannel(el.current.parentElement, index);
  }, [hits, index]);
  return (
    <button
      ref={el}
      className={styles.drumKey}
      data-flash-channel={index}
      aria-label={`Play ${name}${keyLabel ? ` (${keyLabel})` : ''}`}
      onPointerDown={(e) => {
        if (e.button === 0) drumPress(index);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.repeat) drumPress(index);
      }}
    >
      <span className={styles.keyChip}>{keyLabel}</span>
      <span>{name}</span>
    </button>
  );
}

export function LiveSidebar() {
  const filled = useProject((s) => s.project.pads.filter(Boolean).length);
  const channels = useProject((s) => s.project.channels.filter((c) => c.instrument === null).length);
  const overlap = useProject((s) => s.project.padOverlap);
  return (
    <aside className={`${styles.side} ${styles.sideRight}`} aria-label="Sample pads and drum keys">
      <div className={styles.sideHead}>
        <span className={styles.sideTitle}>Sample pads</span>
        <span className={styles.padCount}>{filled} / 8</span>
      </div>
      <button className={styles.toggle} role="switch" aria-checked={overlap} title="Let chops ring over each other instead of cutting off" onClick={toggleOverlap}>
        Overlap
        <span className={styles.toggleTrack} data-on={overlap}>
          <span className={styles.toggleDot} />
        </span>
      </button>
      <div className={styles.padGrid} role="group" aria-label="Sample pads">
        {PAD_LABELS.map((_, i) => (
          <PadTile key={i} index={i} />
        ))}
      </div>
      <span className={styles.sideText}>Tap pads or press A S D F J K L ; to play chops in time with the drums.</span>
      <div className={styles.rule} />
      <span className={styles.sideTitle}>Drum keys</span>
      <div className={styles.drumKeys}>
        {Array.from({ length: channels }, (_, i) => (
          <DrumKey key={i} index={i} />
        ))}
      </div>
    </aside>
  );
}
