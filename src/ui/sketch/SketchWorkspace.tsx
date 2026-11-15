import { DrumRack } from './DrumRack';
import { FeelSidebar } from './FeelSidebar';
import { LiveSidebar } from './LiveSidebar';
import { PerformancePanel } from './PerformancePanel';
import styles from './Sketch.module.css';

export function SketchWorkspace() {
  return (
    <div className={styles.grid}>
      <FeelSidebar />
      <div className={styles.centre}>
        <DrumRack />
        <PerformancePanel />
      </div>
      <LiveSidebar />
    </div>
  );
}
