import { useRef } from 'react';
import { knobDragValue, knobFraction, knobKeyValue, type KnobDef } from '../../model/knobs';
import styles from './Knob.module.css';

const ARC = 94.25; // length of the 270° arc at radius 20

interface Props {
  def: KnobDef;
  value: number;
  color: string;
  onChange(value: number): void;
  /** Called around a drag so the whole drag can be one undo step. */
  onDragStart(): void;
  onDragEnd(): void;
}

/** Drag up/down (160 px = full range), double-click to reset, arrow keys to nudge (Shift = ×10). */
export function Knob({ def, value, color, onChange, onDragStart, onDragEnd }: Props) {
  const drag = useRef<{ y: number; value: number } | null>(null);
  const fraction = knobFraction(def, value);

  return (
    <div
      className={styles.knob}
      role="slider"
      tabIndex={0}
      aria-label={def.label}
      aria-valuemin={def.min}
      aria-valuemax={def.max}
      aria-valuenow={value}
      aria-valuetext={def.format(value)}
      title="Drag up/down · double-click to reset · arrow keys to nudge"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { y: e.clientY, value };
        onDragStart();
      }}
      onPointerMove={(e) => {
        if (drag.current) onChange(knobDragValue(def, drag.current.value, drag.current.y - e.clientY));
      }}
      onPointerUp={() => {
        if (drag.current) onDragEnd();
        drag.current = null;
      }}
      onPointerCancel={() => {
        if (drag.current) onDragEnd();
        drag.current = null;
      }}
      onDoubleClick={() => onChange(def.reset)}
      onKeyDown={(e) => {
        const direction = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -1 : 0;
        if (direction === 0) return;
        e.preventDefault();
        onChange(knobKeyValue(def, value, direction, e.shiftKey));
      }}
    >
      <div className={styles.dial}>
        <svg width="46" height="46" viewBox="0 0 46 46" className={styles.arc} aria-hidden="true">
          <circle cx="23" cy="23" r="20" fill="none" stroke="oklch(0.3 0.008 265)" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${ARC} 200`} transform="rotate(135 23 23)" />
          <circle cx="23" cy="23" r="20" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeDasharray={`${(ARC * fraction).toFixed(2)} 200`} transform="rotate(135 23 23)" />
        </svg>
        <div className={styles.cap}>
          <div className={styles.pointer} style={{ transform: `rotate(${(-135 + 270 * fraction).toFixed(1)}deg)` }} />
        </div>
      </div>
      <span className={styles.value}>{def.format(value)}</span>
      <span className={styles.label}>{def.label}</span>
    </div>
  );
}
