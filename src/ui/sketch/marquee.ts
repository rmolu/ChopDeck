// Drag on empty space: draw a box, then report what it covers. Shared by the piano roll
// and the performance grid.
let lastEnd = 0;
/** True just after a box was drawn, so the right-click that ends the drag does not also delete a note. */
export const marqueeJustEnded = (): boolean => performance.now() - lastEnd < 350;

export interface Box {
  /** 0–1 across and down the container. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** `onClick` runs instead when the pointer is let go without having moved (a plain click). */
export function startMarquee(e: React.PointerEvent, container: HTMLElement, className: string, onBox: (box: Box) => void, onClick?: () => void): void {
  const rect = container.getBoundingClientRect();
  const sx = e.clientX;
  const sy = e.clientY;
  let el: HTMLDivElement | null = null;
  let box: Box | null = null;
  const move = (ev: PointerEvent): void => {
    if (!el && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
    if (!el) {
      el = document.createElement('div');
      el.className = className;
      container.appendChild(el);
    }
    const cl = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
    const xa = cl(Math.min(sx, ev.clientX), rect.left, rect.right);
    const xb = cl(Math.max(sx, ev.clientX), rect.left, rect.right);
    const ya = cl(Math.min(sy, ev.clientY), rect.top, rect.bottom);
    const yb = cl(Math.max(sy, ev.clientY), rect.top, rect.bottom);
    el.style.left = `${xa - rect.left}px`;
    el.style.top = `${ya - rect.top}px`;
    el.style.width = `${xb - xa}px`;
    el.style.height = `${yb - ya}px`;
    box = { x0: (xa - rect.left) / rect.width, x1: (xb - rect.left) / rect.width, y0: (ya - rect.top) / rect.height, y1: (yb - rect.top) / rect.height };
  };
  const end = (): void => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    el?.remove();
    if (box) {
      lastEnd = performance.now();
      onBox(box);
    } else onClick?.();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}
