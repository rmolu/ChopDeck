import { useEffect, useRef, useState } from 'react';
import { downloadBackup, restoreFromBackup } from '../../bridge/session';
import styles from './TopBar.module.css';

/** The small ▾ beside the project name: backup and restore. */
export function ProjectMenu() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent): void => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', outside);
    return () => window.removeEventListener('pointerdown', outside);
  }, [open]);

  const pick = (run: () => void) => () => {
    setOpen(false);
    run();
  };
  return (
    <div
      ref={root}
      className={styles.menuRoot}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button className={styles.menuButton} aria-label="Project menu" aria-haspopup="menu" aria-expanded={open} title="Backup and restore" onClick={() => setOpen(!open)}>
        ▾
      </button>
      {open && (
        <div className={styles.menu} role="menu">
          <button className={styles.menuItem} role="menuitem" autoFocus onClick={pick(() => void downloadBackup())}>
            Download backup
          </button>
          <button className={styles.menuItem} role="menuitem" onClick={pick(() => void restoreFromBackup())}>
            Restore from backup…
          </button>
        </div>
      )}
    </div>
  );
}
