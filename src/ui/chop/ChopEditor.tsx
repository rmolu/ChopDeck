import { useEffect, useState } from 'react';
import { clearPad, nudgePadEdge, updatePad } from '../../bridge/pads';
import { KNOBS } from '../../model/knobs';
import { PAD_LABELS, padColor } from '../../model/pads';
import { projectStore, useProject } from '../../store/projectStore';
import { useUi } from '../../store/uiStore';
import { formatSongTime } from '../format';
import { Knob } from '../shared/Knob';
import styles from './Chop.module.css';

const MODES = [
  ['oneshot', 'One-shot'],
  ['gate', 'Gate'],
  ['loop', 'Loop'],
] as const;

/** A small on/off switch with its label (same look for Reverse, Sync and Overlap). */
export function Toggle({ label, on, onToggle }: { label: string; on: boolean; onToggle(): void }) {
  return (
    <button className={styles.toggle} role="switch" aria-checked={on} onClick={onToggle}>
      <span>{label}</span>
      <span className={styles.toggleTrack} data-on={on}>
        <span className={styles.toggleDot} />
      </span>
    </button>
  );
}

function NameInput({ index, name }: { index: number; name: string }) {
  const [draft, setDraft] = useState(name);
  useEffect(() => setDraft(name), [name]);
  return (
    <input
      className={styles.nameInput}
      aria-label="Chop name"
      value={draft}
      maxLength={40}
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          setDraft(name);
          e.currentTarget.blur();
        }
      }}
      onBlur={() => {
        const clean = draft.replace(/\s+/g, ' ').trim();
        if (clean && clean !== name) updatePad(index, { name: clean });
        else setDraft(name);
      }}
    />
  );
}

export function ChopEditor() {
  const index = useUi((s) => s.selectedPad);
  const pad = useProject((s) => s.project.pads[index]);
  const track = useProject((s) => (pad ? s.project.tracks.find((t) => t.id === pad.trackId) : undefined));
  const projectBpm = useProject((s) => s.project.bpm);
  const label = PAD_LABELS[index];

  if (!pad) {
    return (
      <section className={styles.editor} aria-label={`Chop editor: pad ${label}`}>
        <div className={styles.editorEmpty}>
          <span className={styles.editorEmptyKey}>{label}</span>
          Pad {label} is empty. In Capture mode, play the track and press {label} to fill it.
        </div>
      </section>
    );
  }
  const length = pad.end - pad.start;
  const beats = track?.bpm ? ` · ${((length * track.bpm) / 60).toFixed(1)} beats` : '';
  const store = projectStore.getState();

  return (
    <section className={styles.editor} aria-label={`Chop editor: pad ${label}`}>
      <div className={styles.editorGrid}>
        <div className={styles.editorInfo}>
          <div className={styles.editorTitle}>
            <span className={styles.editorKey} style={{ background: padColor(index) }}>
              {label}
            </span>
            <NameInput index={index} name={pad.name} />
          </div>
          <span className={styles.editorSource}>
            From {track?.title ?? 'a missing song'}
            {track?.bpm ? ` · ${track.bpm} BPM` : ''}
          </span>
          <div className={styles.fields}>
            {(['start', 'end'] as const).map((edge) => (
              <div className={styles.field} key={edge}>
                <span className={styles.fieldLabel}>{edge === 'start' ? 'Start' : 'End'}</span>
                <span className={styles.fieldValue}>{formatSongTime(pad[edge])}</span>
                <div className={styles.nudges}>
                  <button className={styles.nudge} aria-label={`${edge} 10 ms earlier`} onClick={() => nudgePadEdge(index, edge, -0.01)}>
                    ‹
                  </button>
                  <button className={styles.nudge} aria-label={`${edge} 10 ms later`} onClick={() => nudgePadEdge(index, edge, 0.01)}>
                    ›
                  </button>
                </div>
              </div>
            ))}
            <div className={styles.field}>
              <span className={styles.fieldLabel}>Length</span>
              <span className={styles.fieldValue}>
                {length.toFixed(2)} s{beats}
              </span>
            </div>
          </div>
        </div>

        <div className={styles.knobs}>
          {KNOBS.map((k) => (
            <Knob
              key={k.id}
              def={k}
              value={pad[k.id]}
              color={padColor(index)}
              onChange={(v) => updatePad(index, { [k.id]: v })}
              onDragStart={store.beginGesture}
              onDragEnd={store.endGesture}
            />
          ))}
        </div>

        <div className={styles.playback}>
          <span className={styles.playbackTitle}>Playback</span>
          <div className={styles.modes} role="group" aria-label="Playback mode">
            {MODES.map(([id, text]) => (
              <button key={id} className={styles.mode} aria-pressed={pad.mode === id} onClick={() => updatePad(index, { mode: id })}>
                {text}
              </button>
            ))}
          </div>
          <Toggle label="Reverse" on={pad.reverse} onToggle={() => updatePad(index, { reverse: !pad.reverse })} />
          <span title="Plays the chop at the project tempo. The pitch stays the same (for very large tempo changes, the pitch moves with the speed).">
            <Toggle label={`Sync to ${projectBpm} BPM`} on={pad.sync} onToggle={() => updatePad(index, { sync: !pad.sync })} />
          </span>
          <button className={styles.clearPad} onClick={() => clearPad(index)}>
            Clear pad
          </button>
        </div>
      </div>
    </section>
  );
}
