import { useEffect, useRef } from 'react';
import { uiStore, useUi, type DialogAction } from '../../store/uiStore';
import styles from './Dialog.module.css';

/** One app-wide confirmation / message dialog. Esc and the first plain action cancel it. */
export function Dialog() {
  const dialog = useUi((s) => s.dialog);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!dialog) return;
    const previous = document.activeElement as HTMLElement | null;
    // Focus the safest choice: the last action without a kind, else the first button.
    const buttons = box.current?.querySelectorAll('button');
    const plain = [...(buttons ?? [])].filter((b) => !b.dataset.kind);
    (plain[plain.length - 1] ?? buttons?.[0])?.focus();
    return () => previous?.focus?.();
  }, [dialog]);

  if (!dialog) return null;
  const choose = (a: DialogAction): void => {
    if (!a.keepOpen) uiStore.setState({ dialog: null });
    a.run?.();
  };
  const cancel = (): void => {
    const plain = dialog.actions.find((a) => !a.kind && !a.keepOpen);
    if (plain) choose(plain);
    else uiStore.setState({ dialog: null });
  };

  return (
    <div className={styles.backdrop} onPointerDown={(e) => e.target === e.currentTarget && cancel()}>
      <div
        ref={box}
        className={styles.box}
        role="alertdialog"
        aria-modal="true"
        aria-label={dialog.title}
        onKeyDown={(e) => {
          if (e.key === 'Escape') cancel();
          if (e.key === 'Tab') {
            // Keep keyboard focus inside the dialog.
            const buttons = [...(box.current?.querySelectorAll('button') ?? [])];
            const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
            e.preventDefault();
            buttons[(i + (e.shiftKey ? buttons.length - 1 : 1)) % buttons.length]?.focus();
          }
        }}
      >
        <div className={styles.title}>{dialog.title}</div>
        {dialog.lines.map((line) => (
          <p key={line} className={styles.line}>
            {line}
          </p>
        ))}
        <div className={styles.actions}>
          {dialog.actions.map((a) => (
            <button key={a.label} className={styles.action} data-kind={a.kind} onClick={() => choose(a)}>
              {a.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
