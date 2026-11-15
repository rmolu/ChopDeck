import { useState } from 'react';
import { useUi, type Workspace } from '../store/uiStore';
import styles from './App.module.css';
import { isTestedBrowser } from './browserSupport';
import { StatusBar, Toast } from './chrome/StatusBar';
import { TopBar } from './chrome/TopBar';
import { Dialog } from './shared/Dialog';
import { ChopWorkspace } from './chop/ChopWorkspace';
import { SketchWorkspace } from './sketch/SketchWorkspace';

// An empty frame for now: each workspace is built in its own milestone.
const FRAMES: Record<Exclude<Workspace, 'chop' | 'sketch'>, { title: string; note: string }> = {
  export: { title: 'Export', note: 'The audio + MIDI package arrives in Milestone 9.' },
};

export function App() {
  const workspace = useUi((s) => s.workspace);
  const [notice, setNotice] = useState(() => !isTestedBrowser(navigator.userAgent));
  const blocked = useUi((s) => s.blocked);
  if (blocked) {
    return (
      <div className={styles.root}>
        <main className={styles.workspace}>
          <div className={styles.placeholder} role="alert">
            <div className={styles.placeholderTitle}>
              {blocked === 'other-tab' ? 'ChopDeck is already open in another tab' : 'This project was made with a newer version of ChopDeck'}
            </div>
            {blocked === 'other-tab'
              ? 'Close this tab and use the other one, or close the other one and reload this page.'
              : 'Nothing has been changed. Update ChopDeck to open this project.'}
          </div>
        </main>
      </div>
    );
  }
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
      ) : workspace === 'sketch' ? (
        <main className={styles.chop} role="tabpanel" aria-label="Sketch workspace">
          <SketchWorkspace />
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
      <Dialog />
    </div>
  );
}
