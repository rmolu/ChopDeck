import { useEffect, useRef } from 'react';
import { playPosition } from '../../bridge/engineBridge';
import { useProject } from '../../store/projectStore';
import { useUi } from '../../store/uiStore';
import { formatBarPosition, formatDuration, formatSongTime } from '../format';
import styles from './TopBar.module.css';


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
      const text = workspace === 'chop' ? formatSongTime(pos.padPlayhead?.sec ?? pos.songSec) : formatBarPosition(pos.step, perfBars);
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
