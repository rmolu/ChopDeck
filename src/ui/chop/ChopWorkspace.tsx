import { useProject } from '../../store/projectStore';
import styles from './Chop.module.css';
import { ChopEditor } from './ChopEditor';
import { Library } from './Library';
import { PadRow } from './PadRow';
import { TrackHeader } from './TrackHeader';
import { Waveforms } from './Waveforms';

export function ChopWorkspace() {
  const track = useProject((s) => s.project.tracks.find((t) => t.id === s.project.currentTrackId));
  return (
    <div className={styles.grid}>
      <Library />
      <div className={styles.main}>
        {track ? (
          <>
            <TrackHeader track={track} />
            <Waveforms key={track.audioId} track={track} />
            <ChopEditor />
            <PadRow />
          </>
        ) : (
          <div className={styles.empty}>
            <div>
              <div className={styles.emptyTitle}>Upload a song to start</div>
              Drop an MP3 or WAV on “Upload audio”, or click it to browse.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
