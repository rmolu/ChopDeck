import { useRef, useState } from 'react';
import { relinkTrack, removeTrack, selectTrack, uploadFile } from '../../bridge/library';
import { padColor } from '../../model/pads';
import { useProject } from '../../store/projectStore';
import { useUi } from '../../store/uiStore';
import styles from './Chop.module.css';
import { formatClock } from './viewMath';

export function Library() {
  const tracks = useProject((s) => s.project.tracks);
  const currentId = useProject((s) => s.project.currentTrackId);
  const pads = useProject((s) => s.project.pads);
  const upload = useUi((s) => s.upload);
  const error = useUi((s) => s.uploadError);
  const audioStatus = useUi((s) => s.audioStatus);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const filled = pads.filter(Boolean).length;

  return (
    <aside className={styles.sidebar} aria-label="Library">
      <div className={styles.sidebarHead}>
        <span className={styles.sidebarTitle}>Library</span>
        <span className={styles.count}>
          {tracks.length} {tracks.length === 1 ? 'file' : 'files'}
        </span>
      </div>
      <button
        className={styles.drop}
        data-over={over}
        disabled={upload !== null}
        aria-label="Upload audio: drop an MP3 or WAV, or click to browse"
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const file = e.dataTransfer.files[0];
          if (file) void uploadFile(file);
        }}
      >
        <span className={styles.dropTitle}>Upload audio</span>
        <span className={styles.dropHint}>Drop an MP3 or WAV, or click to browse</span>
        {upload && (
          <span className={styles.progress} role="status">
            <span className={styles.progressTop}>
              <span className={styles.progressName}>{upload.name}</span>
              <span className={styles.progressPct}>{upload.percent}%</span>
            </span>
            <span className={styles.progressTrack}>
              <span className={styles.progressFill} style={{ width: `${upload.percent}%`, display: 'block' }} />
            </span>
            <span className={styles.dropHint}>{upload.stage}</span>
          </span>
        )}
      </button>
      <input
        ref={input}
        type="file"
        accept=".mp3,.wav,audio/*"
        aria-label="Choose a song file"
        tabIndex={-1}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void uploadFile(file);
        }}
      />
      {error && (
        <div className={styles.error} role="alert">
          {error}
        </div>
      )}
      <div className={styles.tracks}>
        {tracks.map((t) => (
          <div key={t.id} className={styles.trackRow}>
          <button className={styles.track} aria-current={t.id === currentId} onClick={() => void selectTrack(t.id)}>
            <span className={styles.trackTop}>
              <span className={styles.trackTitle}>{t.title}</span>
              <span className={styles.trackDur}>{formatClock(t.durationSec)}</span>
            </span>
            <span className={styles.trackMeta}>
              <span>{t.artist || t.fileName}</span>
              <span>
                {t.bpm ?? '—'} · {t.key ?? '—'}
              </span>
            </span>
            <span className={styles.trackChips}>
              {pads.map((p, i) => (p && p.trackId === t.id ? <span key={i} className={styles.trackChip} style={{ background: padColor(i) }} /> : null))}
            </span>
          </button>
            <button className={styles.trackRemove} aria-label={`Remove ${t.title}`} title="Remove song" onClick={() => removeTrack(t.id)}>
              ×
            </button>
            {audioStatus[t.audioId] === 'missing' && (
              <div className={styles.trackMissing}>
                Missing file ·
                <button className={styles.relink} onClick={() => void relinkTrack(t.id)}>
                  Relink
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className={styles.sidebarFoot}>
        <span>Pads filled</span>
        <span>{filled} / 8</span>
      </div>
    </aside>
  );
}
