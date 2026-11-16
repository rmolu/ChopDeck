import { pickGroove, pickKit, setQuantize, setSwing } from '../../bridge/sketch';
import { GRID_LABELS } from '../../bridge/snapshot';
import { GROOVES, KITS, parseRow } from '../../model/grooves';
import type { Project } from '../../model/schema';
import { projectStore, useProject } from '../../store/projectStore';
import { useUi } from '../../store/uiStore';
import styles from './Sketch.module.css';

const FRACTIONS = ['2', '3', '4', '6'] as const;
export function FeelSidebar() {
  const groove = useProject((s) => s.project.groove);
  const kit = useProject((s) => s.project.kit);
  const swing = useProject((s) => s.project.swing);
  const quantize = useProject((s) => s.project.quantize);
  // The grid cannot change while a take is counting in or recording.
  const locked = useUi((s) => s.recPhase !== 'off');

  return (
    <aside className={styles.side} aria-label="Groove, kit and feel">
      <section aria-label="Groove" className={styles.sideSection}>
        <div className={styles.sideHead}>
          <span className={styles.sideTitle}>Groove</span>
          <span className={styles.sideNote}>Rhythm</span>
        </div>
        <div className={styles.list}>
          {GROOVES.map((g) => {
            const kick = parseRow(g.rows[0]);
            const snare = parseRow(g.rows[1]);
            return (
              <button key={g.id} className={styles.grooveRow} aria-pressed={groove === g.id} onClick={() => pickGroove(g.id)}>
                <span className={styles.rowTop}>
                  <span className={styles.rowName}>{g.name}</span>
                  <span className={styles.rowMeta}>{g.bpmRange}</span>
                </span>
                <span className={styles.dots} aria-hidden="true">
                  {kick.map((k, i) => (
                    <span key={i} className={styles.dot} data-on={k ? 'kick' : snare[i] ? 'snare' : 'off'} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section aria-label="Kit" className={styles.sideSection}>
        <div className={styles.sideHead}>
          <span className={styles.sideTitle}>Kit</span>
          <span className={styles.sideNote}>Sounds</span>
        </div>
        <div className={styles.list}>
          {KITS.map((k) => (
            <button key={k.id} className={styles.kitRow} aria-pressed={kit === k.id} onClick={() => pickKit(k.id)}>
              <span className={styles.rowName}>{k.name}</span>
              <span className={styles.kitSub}>{k.sounds[0].sampleName}</span>
            </button>
          ))}
        </div>
        <span className={styles.sideText}>Grooves and kits are independent. Swap either one and the other stays put.</span>
      </section>

      <section aria-label="Feel" className={`${styles.sideSection} ${styles.feel}`}>
        <span className={styles.sideTitle}>Feel</span>
        <label className={styles.field}>
          <span className={styles.fieldTop}>
            <span>Swing</span>
            <span className={styles.swingValue}>{swing}%</span>
          </span>
          <input
            className={styles.range}
            type="range"
            min={0}
            max={75}
            value={swing}
            aria-label="Swing"
            aria-valuetext={`${swing} percent`}
            // One drag of the slider is one undo step.
            onPointerDown={() => projectStore.getState().beginGesture()}
            onPointerUp={() => projectStore.getState().endGesture()}
            onPointerCancel={() => projectStore.getState().endGesture()}
            onChange={(e) => setSwing(+e.target.value)}
          />
        </label>
        <div className={styles.field}>
          <span className={styles.fieldTop}>
            <span>Grid</span>
            <button className={styles.gridOff} aria-pressed={quantize === 'Off'} disabled={locked} title="Record exactly as played. Drawing still snaps to 1/4 beat." onClick={() => setQuantize(quantize === 'Off' ? 'b/4' : 'Off')}>
              Free recording
            </button>
          </span>
          {(['b', 's'] as const).map((unit) => (
            <div key={unit} className={styles.gridRow}>
              <span className={styles.gridUnit}>{unit === 'b' ? 'Beat' : 'Step'}</span>
              <div className={styles.segFour} role="group" aria-label={unit === 'b' ? 'Grid: fractions of a beat' : 'Grid: fractions of a step'}>
                {FRACTIONS.map((f) => {
                  const id = `${unit}/${f}` as Project['quantize'];
                  return (
                    <button key={id} className={styles.segMono} aria-pressed={quantize === id} disabled={locked} title={GRID_LABELS[id]} onClick={() => setQuantize(id)}>
                      1/{f}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <span className={styles.sideText}>One grid for recording, the piano roll, the performance and the rack. A step is a quarter of a beat.</span>
        </div>
      </section>
    </aside>
  );
}
