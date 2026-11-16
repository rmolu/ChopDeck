import { useState } from 'react';
import { backToStart, goToWorkspace, record, togglePlay } from '../../bridge/engineBridge';
import { BPM_MAX, BPM_MIN } from '../../model/limits';
import { useProject } from '../../store/projectStore';
import { useUi, type Workspace } from '../../store/uiStore';
import { ProjectMenu } from './ProjectMenu';
import { ProjectName } from './ProjectName';
import { TimeDisplay } from './TimeDisplay';
import styles from './TopBar.module.css';

/** The project tempo: click the number to type a new one (Enter to set, Esc to cancel). */
function BpmField({ bpm, locked, onSet }: { bpm: number; locked: boolean; onSet(bpm: number): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const showToast = useUi((s) => s.showToast);
  if (draft === null) {
    return (
      <button className={styles.bpmNumber} title="Click to type a tempo" aria-label={`Tempo ${bpm} BPM. Click to type a new one`} disabled={locked} onClick={() => setDraft(String(bpm))}>
        {bpm}
      </button>
    );
  }
  const commit = (): void => {
    const value = Number(draft);
    if (draft.trim() !== '' && Number.isFinite(value) && value >= BPM_MIN && value <= BPM_MAX) onSet(Math.round(value));
    else if (draft.trim() !== '') showToast(`Tempo must be between ${BPM_MIN} and ${BPM_MAX} BPM`, 'dim');
    setDraft(null);
  };
  return (
    <input
      className={styles.bpmInput}
      aria-label="Tempo in BPM"
      inputMode="numeric"
      autoFocus
      value={draft}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.target.value.replace(/[^0-9.]/g, '').slice(0, 5))}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setDraft(null);
      }}
      onBlur={commit}
    />
  );
}

const TABS: { id: Workspace; label: string }[] = [
  { id: 'chop', label: 'Chop' },
  { id: 'sketch', label: 'Sketch' },
  { id: 'export', label: 'Export' },
];

export function TopBar() {
  const workspace = useUi((s) => s.workspace);
  const transport = useUi((s) => s.transport);
  const recPhase = useUi((s) => s.recPhase);
  const bpm = useProject((s) => s.project.bpm);
  const loop = useProject((s) => s.project.loop);
  const metronome = useProject((s) => s.project.metronome);
  const track = useProject((s) => s.project.tracks.find((t) => t.id === s.project.currentTrackId));
  const chops = useProject((s) => s.project.pads.filter(Boolean).length);
  const setBpm = useProject((s) => s.setBpm);
  const toggleLoop = useProject((s) => s.toggleLoop);
  const toggleMetronome = useProject((s) => s.toggleMetronome);
  const playing = transport !== 'idle';

  return (
    <header className={styles.bar}>
      <div className={styles.left}>
        <div className={styles.brand}>
          <div className={styles.logo} aria-hidden="true" />
          <span className={styles.brandName}>ChopDeck</span>
        </div>
        <div className={styles.divider} />
        <div className={styles.project}>
          <div className={styles.projectRow}>
            <ProjectName />
            <ProjectMenu />
          </div>
          <span className={styles.projectSub}>
            {track ? track.title : 'No song yet'} · {chops} {chops === 1 ? 'chop' : 'chops'}
          </span>
        </div>
        <div className={styles.tabs} role="tablist" aria-label="Workspaces">
          {TABS.map((t, i) => (
            <button
              key={t.id}
              className={styles.tab}
              role="tab"
              aria-selected={workspace === t.id}
              title={`${t.label} (${i + 1})`}
              onClick={() => goToWorkspace(t.id)}
            >
              <span className={styles.tabNum}>0{i + 1}</span>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.transport}>
        <button className={styles.iconButton} aria-label="Back to start" title="Back to start" onClick={backToStart}>
          <span className={styles.toStartIcon} />
        </button>
        <button
          className={`${styles.iconButton} ${styles.play}`}
          aria-label={playing ? 'Pause' : 'Play'}
          aria-pressed={playing}
          title="Play / pause (Space)"
          onClick={togglePlay}
        >
          <span className={playing ? styles.pauseIcon : styles.playIcon} />
        </button>
        <button
          className={`${styles.iconButton} ${styles.rec}`}
          data-phase={recPhase}
          aria-label="Record performance"
          aria-pressed={recPhase !== 'off'}
          title="Record performance (R)"
          onClick={record}
        >
          <span className={styles.recDot} />
        </button>
        <button className={styles.loop} aria-label="Loop" aria-pressed={loop} title="Loop" onClick={toggleLoop}>
          LOOP
        </button>
        <TimeDisplay />
      </div>

      <div className={styles.right}>
        <div className={styles.bpm} role="group" aria-label="Tempo">
          <button className={styles.bpmStep} aria-label="Slower" disabled={bpm <= BPM_MIN || recPhase !== 'off'} onClick={() => setBpm(bpm - 1)}>
            –
          </button>
          <div className={styles.bpmValue} aria-live="polite">
            <BpmField bpm={bpm} locked={recPhase !== 'off'} onSet={setBpm} />
            <span className={styles.unit}>BPM</span>
          </div>
          <button className={styles.bpmStep} aria-label="Faster" disabled={bpm >= BPM_MAX || recPhase !== 'off'} onClick={() => setBpm(bpm + 1)}>
            +
          </button>
        </div>
        <div className={styles.key} aria-label={`Key: ${track?.key ?? 'not set'}`}>
          <span className={styles.keyValue}>{track?.key ?? '—'}</span>
          <span className={styles.unit}>KEY</span>
        </div>
        <button className={styles.click} aria-label="Metronome click" aria-pressed={metronome} onClick={toggleMetronome}>
          Click
        </button>
        <button className={styles.export} onClick={() => goToWorkspace('export')}>
          Export
        </button>
      </div>
    </header>
  );
}
