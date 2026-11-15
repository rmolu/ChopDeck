import { useEffect, useRef } from 'react';
import { playPosition } from '../../bridge/engineBridge';
import { useProject } from '../../store/projectStore';
import { useUi } from '../../store/uiStore';
import styles from './TopBar.module.css';

export const formatSongTime = (sec: number): string => `${Math.floor(sec / 60)}:${(sec % 60).toFixed(2).padStart(5, '0')}`;
export const formatDuration = (sec: number): string => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
/** bar.beat.sixteenth, each counted from 1. */
export const formatBarPosition = (step: number, perfBars: number): string => {
  const s = Math.max(0, step);
  return `${(Math.floor(s / 16) % perfBars) + 1}.${(Math.floor(s / 4) % 4) + 1}.${(Math.floor(s) % 4) + 1}`;
};

/** Drawing only: reads the engine's position each frame and writes straight to the element. */
export function TimeDisplay() {
  const workspace = useUi((s) => s.workspace);
  const perfBars = useProject((s) => s.project.perfBars);
  const duration = useProject((s) => s.project.tracks.find((t) => t.id === s.project.currentTrackId)?.durationSec ?? 0);
  const main = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let frame = 0;
    let last = '';
    const draw = (): void => {
      const pos = playPosition();
      const text = workspace === 'chop' ? formatSongTime(pos.songSec) : formatBarPosition(pos.step, perfBars);
      if (text !== last && main.current) {
        main.current.textContent = text;
        last = text;
      }
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [workspace, perfBars]);

  return (
    <div className={styles.time} role="timer" aria-label="Position">
      <span className={styles.timeMain} ref={main} />
      <span className={styles.timeSub}>{workspace === 'chop' ? `/ ${formatDuration(duration)}` : `bar of ${perfBars}`}</span>
    </div>
  );
}
