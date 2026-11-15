import { useState } from 'react';
import { useUi, type Workspace } from '../store/uiStore';
import styles from './App.module.css';
import { isTestedBrowser } from './browserSupport';
import { StatusBar, Toast } from './chrome/StatusBar';
import { TopBar } from './chrome/TopBar';

// Empty frames for now: each workspace is built in its own milestone.
const FRAMES: Record<Workspace, { title: string; note: string }> = {
  chop: { title: 'Chop', note: 'Upload, waveform and pads arrive in Milestones 2–4.' },
  sketch: { title: 'Sketch', note: 'The drum rack, piano roll and recording arrive in Milestones 6–8.' },
  export: { title: 'Export', note: 'The audio + MIDI package arrives in Milestone 9.' },
};

export function App() {
  const workspace = useUi((s) => s.workspace);
  const [notice, setNotice] = useState(() => !isTestedBrowser(navigator.userAgent));
  const frame = FRAMES[workspace];
  return (
    <div className={styles.root}>
      {notice && (
        <div className={styles.notice} role="note">
          ChopDeck is tested on Chrome and Edge.
          <button className={styles.noticeClose} onClick={() => setNotice(false)}>
            Dismiss
          </button>
        </div>
      )}
      <TopBar />
      <main className={styles.workspace} role="tabpanel" aria-label={`${frame.title} workspace`}>
        <div className={styles.placeholder}>
          <div className={styles.placeholderTitle}>{frame.title}</div>
          {frame.note}
        </div>
      </main>
      <StatusBar />
      <Toast />
    </div>
  );
}
