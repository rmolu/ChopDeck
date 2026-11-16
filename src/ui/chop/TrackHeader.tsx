import { useState } from 'react';
import { MUSICAL_KEYS, TRACK_BPM_MAX, TRACK_BPM_MIN } from '../../model/limits';
import type { TrackMeta } from '../../model/schema';
import { useProject } from '../../store/projectStore';
import { uiStore, useUi } from '../../store/uiStore';
import { findSamples, setTrackPitch, toggleOverlap } from '../../bridge/pads';
import * as engine from '../../engine';
import { Toggle } from './ChopEditor';
import styles from './Chop.module.css';
import { formatClock } from './viewMath';

/** The song's tempo: click to type a new one; ½ and ×2 fix the usual detection mistakes. */
function BpmChip({ track }: { track: TrackMeta }) {
  const setTrackBpm = useProject((s) => s.setTrackBpm);
  const [draft, setDraft] = useState<string | null>(null);
  const bpm = track.bpm;

  const commit = (): void => {
    const value = Number(draft);
    if (draft !== null && draft.trim() !== '' && Number.isFinite(value) && value >= TRACK_BPM_MIN && value <= TRACK_BPM_MAX) {
      setTrackBpm(track.id, value);
    } else if (draft !== null && draft.trim() !== '') {
      uiStore.getState().showToast(`Song BPM must be between ${TRACK_BPM_MIN} and ${TRACK_BPM_MAX}`, 'dim');
    }
    setDraft(null);
  };

  return (
    <>
      {draft === null ? (
        <button className={styles.chip} title="Edit the song's BPM" aria-label={`Song tempo: ${bpm ?? 'not set'} BPM. Edit`} onClick={() => setDraft(bpm ? String(bpm) : '')}>
          {bpm ?? '—'} BPM
        </button>
      ) : (
        <input
          className={styles.chipInput}
          aria-label="Song BPM"
          inputMode="decimal"
          autoFocus
          value={draft}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              setDraft(null);
            }
          }}
          onBlur={commit}
        />
      )}
      <button className={styles.chip} title="Halve the song's BPM" aria-label="Halve song BPM" disabled={!bpm || bpm / 2 < TRACK_BPM_MIN} onClick={() => bpm && setTrackBpm(track.id, bpm / 2)}>
        ½
      </button>
      <button className={styles.chip} title="Double the song's BPM" aria-label="Double song BPM" disabled={!bpm || bpm * 2 > TRACK_BPM_MAX} onClick={() => bpm && setTrackBpm(track.id, bpm * 2)}>
        ×2
      </button>
    </>
  );
}

export function TrackHeader({ track }: { track: TrackMeta }) {
  const projectBpm = useProject((s) => s.project.bpm);
  const setTrackKey = useProject((s) => s.setTrackKey);
  return (
    <div className={styles.header}>
      <div className={styles.headerLeft}>
        <div className={styles.titleRow}>
          <span className={styles.title}>{track.title}</span>
          {track.artist && <span className={styles.artist}>{track.artist}</span>}
        </div>
        <div className={styles.chips}>
          <BpmChip track={track} />
          <select
            className={styles.chip}
            aria-label="Song key"
            title="The song's key. ChopDeck estimates it when you upload; change it here if it is wrong."
            value={track.key ?? ''}
            onChange={(e) => {
              setTrackKey(track.id, e.target.value || null);
              e.currentTarget.blur(); // give the keyboard back to the instrument
            }}
          >
            <option value="">— key</option>
            {MUSICAL_KEYS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
          {!track.key && (
            <button
              className={styles.chip}
              title="Estimate the key from the audio. It is a best guess; you can change it."
              onClick={() => {
                const key = engine.hasAudio(track.audioId) ? engine.detectKey(track.audioId) : null;
                if (key) setTrackKey(track.id, key);
                uiStore.getState().showToast(key ? `Key estimate: ${key}. Change it if it sounds wrong.` : 'Could not estimate the key of this song', key ? 'accent' : 'dim');
              }}
            >
              Estimate key
            </button>
          )}
          <span className={styles.chip}>{formatClock(track.durationSec)}</span>
          <span className={styles.pitchGroup} role="group" aria-label="Song pitch" title="Moves the pitch of every chop from this song, in semitones. The speed stays the same.">
            <button className={styles.chip} aria-label="Song pitch down one semitone" disabled={track.pitch <= -12} onClick={() => setTrackPitch(track.id, track.pitch - 1)}>
              –
            </button>
            <button className={styles.chip} aria-label={`Song pitch ${track.pitch} semitones. Click to reset`} onClick={() => setTrackPitch(track.id, 0)}>
              Pitch {track.pitch > 0 ? '+' : ''}
              {track.pitch}
            </button>
            <button className={styles.chip} aria-label="Song pitch up one semitone" disabled={track.pitch >= 12} onClick={() => setTrackPitch(track.id, track.pitch + 1)}>
              +
            </button>
          </span>
          <button className={styles.chip} title="Puts eight chops on the pads at random places spread through the song. Click again for a different set." onClick={findSamples}>
            Find samples
          </button>
          <span className={`${styles.chip} ${styles.chipSync}`}>Chops sync to {projectBpm}</span>
        </div>
      </div>
      <ModeSwitch />
    </div>
  );
}

function ModeSwitch() {
  const mode = useUi((s) => s.chopMode);
  const overlap = useProject((s) => s.project.padOverlap);
  const set = (chopMode: 'capture' | 'perform') => () => uiStore.setState({ chopMode });
  return (
    <div className={styles.headerRight}>
      <span className={styles.modeHint}>
        {mode === 'capture'
          ? 'Play the track and press A S D F J K L ; to drop a cue on that pad.'
          : 'Press a pad key to play its chop from the cue point.'}
      </span>
      <Toggle label="Overlap" on={overlap} onToggle={toggleOverlap} />
      <div className={styles.modeSwitch} role="group" aria-label="Pad mode (M)">
        <button className={`${styles.modeButton} ${styles.modeCapture}`} aria-pressed={mode === 'capture'} onClick={set('capture')}>
          Capture
        </button>
        <button className={`${styles.modeButton} ${styles.modePerform}`} aria-pressed={mode === 'perform'} onClick={set('perform')}>
          Perform
        </button>
      </div>
    </div>
  );
}
