// Draws waveform bars on a canvas: same look as the prototype's bars, far cheaper to redraw.
export const BAR_PLAYED = 'oklch(0.86 0.02 265)';
export const BAR_UNPLAYED = 'oklch(0.47 0.015 265)';

export interface BarLayout {
  /** Space left empty above and below the bars, in CSS pixels. */
  insetTop: number;
  insetBottom: number;
}

/** Match the canvas's pixel size to its on-screen size. Returns true if it changed. */
export function fitCanvas(canvas: HTMLCanvasElement): boolean {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(canvas.clientWidth * dpr);
  const h = Math.round(canvas.clientHeight * dpr);
  if (canvas.width === w && canvas.height === h) return false;
  canvas.width = w;
  canvas.height = h;
  return true;
}

/** `colorOf(j)` gives each bar its colour (played / unplayed / inside a chop). */
export function drawBars(canvas: HTMLCanvasElement, heights: Float32Array, colorOf: (bar: number) => string, layout: BarLayout): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const width = canvas.width / dpr;
  const height = canvas.height / dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const n = heights.length;
  if (n === 0 || width <= 0) return;
  const gap = 1;
  const barWidth = Math.max(1, (width - gap * (n - 1)) / n);
  const areaHeight = Math.max(0, height - layout.insetTop - layout.insetBottom);
  const mid = layout.insetTop + areaHeight / 2;
  // Group bars by colour so each colour is filled once.
  const groups = new Map<string, number[]>();
  for (let j = 0; j < n; j++) {
    if (heights[j] <= 0) continue;
    const color = colorOf(j);
    const list = groups.get(color);
    if (list) list.push(j);
    else groups.set(color, [j]);
  }
  for (const [color, bars] of groups) {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const j of bars) {
      const h = Math.max(1, heights[j] * areaHeight);
      ctx.roundRect(j * (barWidth + gap), mid - h / 2, barWidth, h, 1);
    }
    ctx.fill();
  }
}
