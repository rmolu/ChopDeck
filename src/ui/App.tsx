import { useState } from 'react';
import { useUi, type Workspace } from '../store/uiStore';
import styles from './App.module.css';
import { isTestedBrowser } from './browserSupport';
import { StatusBar, Toast } from './chrome/StatusBar';
import { TopBar } from './chrome/TopBar';
import { ChopWorkspace } from './chop/ChopWorkspace';

// Empty frames for now: each workspace is built in its own milestone.
const FRAMES: Record<Exclude<Workspace, 'chop'>, { title: string; note: string }> = {
  sketch: { title: 'Sketch', note: 'The drum rack, piano roll and recording arrive in Milestones 6–8.' },
  export: { title: 'Export', note: 'The audio + MIDI package arrives in Milestone 9.' },
};

export function App() {
  const workspace = useUi((s) => s.workspace);
  const [notice, setNotice] = useState(() => !isTestedBrowser(navigator.userAgent));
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
      {workspace === 'chop' ? (
        <main className={styles.chop} role="tabpanel" aria-label="Chop workspace">
          <ChopWorkspace />
        </main>
      ) : (
        <main className={styles.workspace} role="tabpanel" aria-label={`${FRAMES[workspace].title} workspace`}>
          <div className={styles.placeholder}>
            <div className={styles.placeholderTitle}>{FRAMES[workspace].title}</div>
            {FRAMES[workspace].note}
          </div>
        </main>
      )}
      <StatusBar />
      <Toast />
    </div>
  );
}
