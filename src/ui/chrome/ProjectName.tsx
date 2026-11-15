import { useRef, useState } from 'react';
import { PROJECT_NAME_MAX } from '../../model/limits';
import { useProject } from '../../store/projectStore';
import { uiStore } from '../../store/uiStore';
import styles from './TopBar.module.css';

/** Click (or focus + Enter) to rename. Enter or clicking away commits; Esc cancels. One undo step. */
export function ProjectName() {
  const name = useProject((s) => s.project.name);
  const setName = useProject((s) => s.setName);
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);

  if (draft === null) {
    return (
      <button className={styles.projectName} aria-label={`Project name: ${name}. Rename`} title="Rename project" onClick={() => setDraft(name)}>
        {name}
      </button>
    );
  }
  const finish = (commit: boolean): void => {
    if (commit && draft !== name && !setName(draft)) uiStore.getState().showToast('A project needs a name', 'dim');
    setDraft(null);
  };
  return (
    <input
      className={styles.projectInput}
      aria-label="Project name"
      value={draft}
      maxLength={PROJECT_NAME_MAX}
      autoFocus
      spellCheck={false}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
      onBlur={() => {
        finish(!cancelled.current);
        cancelled.current = false;
      }}
    />
  );
}
