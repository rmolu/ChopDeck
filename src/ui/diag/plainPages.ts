// The plain Milestone 0 pages, kept for testing the sound engine: the proof page and the self-test page.
import * as engine from '../../engine';
import { counterOffsets, runAll, TESTS } from '../../engine/diag/tests';
import { toSnapshot } from '../../bridge/snapshot';
import { defaultProject } from '../../model/defaults';
import { encodeWav } from '../../export/wav';
import { DEMO_SOUNDS, demoProject, firstTwoSeconds, SONG_ID } from './demo';
import './plain.css';

const app = document.querySelector<HTMLDivElement>('#app')!;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', attrs: Record<string, string> = {}): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  node.textContent = text;
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
};

function download(bytes: Uint8Array, fileName: string): void {
  const url = URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer], { type: 'audio/wav' }));
  const a = el('a', '', { href: url, download: fileName });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ---------------------------------------------------------------- test page
async function testPage(): Promise<void> {
  await engine.init();
  await engine.ensureSounds(DEMO_SOUNDS);
  let project = demoProject(null);
  engine.sync(project);

  app.append(el('h1', 'ChopDeck — technical proof (Milestone 0)'));
  app.append(el('p', 'A plain page that proves the sound engine works. The designed app comes next.'));

  const status = el('p', 'Click a button or press a key to switch sound on.', { id: 'status', role: 'status' });

  // 1. Load audio
  const fileInput = el('input', '', { type: 'file', accept: 'audio/*,.wav,.mp3', id: 'file' });
  const fileLabel = el('label', 'Load audio file ', { for: 'file' });
  const fileInfo = el('span', 'No song loaded yet.');
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    fileInfo.textContent = `Reading ${file.name}…`;
    try {
      const info = await engine.loadAudio(SONG_ID, await file.arrayBuffer());
      project = demoProject(firstTwoSeconds(info.durationSec));
      engine.sync(project);
      chopBtn.disabled = false;
      fileInfo.textContent = `${file.name} — ${info.durationSec.toFixed(1)} s, ${info.sampleRate} Hz. Press A to play the first two seconds.`;
    } catch (err) {
      fileInfo.textContent = 'This file could not be read as audio. Try a WAV or MP3 file.';
      void err;
    }
    fileInput.blur();
  });

  // 2. Play chop
  const chopBtn = el('button', 'Play chop (key A)');
  chopBtn.disabled = true;
  const held = new Map<string, number>(); // source (key or pointer) -> trigger ID
  const down = (source: string): void => {
    if (held.has(source)) return;
    void engine.resume();
    held.set(source, engine.padDown(0));
  };
  const up = (source: string): void => {
    const id = held.get(source);
    if (id === undefined) return;
    held.delete(source);
    engine.padUp(id);
  };
  chopBtn.addEventListener('pointerdown', (e) => down(`pointer${e.pointerId}`));
  chopBtn.addEventListener('pointerup', (e) => up(`pointer${e.pointerId}`));
  chopBtn.addEventListener('pointercancel', (e) => up(`pointer${e.pointerId}`));

  // 3. Beat
  const beatBtn = el('button', 'Start beat (Space)');
  const toggleBeat = async (): Promise<void> => {
    await engine.resume();
    if (engine.getPosition().transport === 'loop') engine.loopStop();
    else engine.loopStart();
  };
  beatBtn.addEventListener('click', () => void toggleBeat());
  engine.on('transport', ({ transport }) => {
    beatBtn.textContent = transport === 'loop' ? 'Stop beat (Space)' : 'Start beat (Space)';
  });
  engine.on('interrupted', () => {
    status.textContent = 'Playback stopped because the browser paused audio. Press Space to play.';
  });
  const stepText = el('span', '', { id: 'step' });

  // 4. Export
  const exportBtn = el('button', 'Export beat as WAV');
  exportBtn.addEventListener('click', async () => {
    exportBtn.disabled = true;
    exportBtn.textContent = 'Exporting…';
    try {
      const buffer = await engine.renderPreview({ loops: 2 });
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
      download(encodeWav(channels, buffer.sampleRate, 24), `chopdeck-beat_${project.bpm}bpm.wav`);
    } finally {
      exportBtn.disabled = false;
      exportBtn.textContent = 'Export beat as WAV';
    }
  });

  const row = (...nodes: Node[]): HTMLDivElement => {
    const div = el('div', '', { class: 'row' });
    div.append(...nodes);
    return div;
  };
  app.append(
    status,
    row(fileLabel, fileInput, fileInfo),
    row(chopBtn),
    row(beatBtn, stepText),
    row(exportBtn),
    row(el('a', 'Open the self-test page', { href: '/?diag=1' }), el('a', 'Back to ChopDeck', { href: '/' })),
  );

  // Keyboard: read by physical position, ignore key-repeat.
  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey) return;
    if (e.code === 'KeyA') down('KeyA');
    if (e.code === 'Space') {
      e.preventDefault();
      if (e.shiftKey) engine.panic();
      else void toggleBeat();
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'KeyA') up('KeyA');
  });
  const releaseEverything = (): void => {
    held.clear();
    engine.releaseAll();
  };
  window.addEventListener('blur', releaseEverything);
  document.addEventListener('visibilitychange', () => document.hidden && releaseEverything());

  // Visuals only: read the engine's position, never drive sound from here.
  const draw = (): void => {
    const pos = engine.getPosition();
    stepText.textContent = pos.transport === 'loop' ? ` step ${(Math.floor(pos.step) % 16) + 1} of 16` : '';
    const info = engine.getInfo();
    if (info.state === 'running' && status.textContent?.startsWith('Click')) {
      status.textContent = `Sound is on (${info.sampleRate} Hz).`;
    }
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}

// ---------------------------------------------------------------- self-test page
async function diagPage(): Promise<void> {
  app.append(el('h1', 'ChopDeck — self-test'));
  app.append(
    el('p', 'Measures the real sound output in this browser. Takes about 45 seconds. Keep this tab visible; you will hear clicks and a beat.'),
  );
  const runBtn = el('button', 'Run all');
  const summary = el('p', '', { id: 'summary', role: 'status' });
  const table = el('table');
  const rows = new Map<string, { verdict: HTMLTableCellElement; detail: HTMLTableCellElement }>();
  for (const t of TESTS) {
    const tr = el('tr');
    const verdict = el('td', '—', { class: 'verdict' });
    const detail = el('td', '');
    tr.append(el('td', t.id), el('td', t.name), verdict, detail);
    table.append(tr);
    rows.set(t.id, { verdict, detail });
  }
  const stats = el('p', '', { id: 'stats' });
  app.append(runBtn, summary, table, stats, el('a', 'Back to ChopDeck', { href: '/' }));

  runBtn.addEventListener('click', async () => {
    runBtn.disabled = true;
    summary.textContent = 'Running…';
    for (const r of rows.values()) {
      r.verdict.textContent = '—';
      r.verdict.className = 'verdict';
      r.detail.textContent = '';
    }
    let passed = 0;
    await runAll(
      (r) => {
        const cells = rows.get(r.id)!;
        cells.verdict.textContent = r.pass ? 'PASS' : 'FAIL';
        cells.verdict.className = `verdict ${r.pass ? 'pass' : 'fail'}`;
        cells.detail.textContent = r.detail;
        if (r.pass) passed++;
      },
      (id) => {
        rows.get(id)!.verdict.textContent = 'running…';
      },
      // A full project through the same converter the app uses: the starter beat with some swing,
      // two chops (cut from a built-in sound) and a recorded performance.
      fullTestProject(),
    );
    summary.textContent = passed === TESTS.length ? `All ${TESTS.length} tests PASS` : `${TESTS.length - passed} of ${TESTS.length} tests FAILED`;
    const s = engine.getStats();
    stats.textContent = `Sample rate ${engine.getInfo().sampleRate} Hz · latest scheduler wake-up delay ${s.maxTickLatenessMs.toFixed(1)} ms (includes the deliberate freezes) · notes skipped ${s.skipped} (expected in T7 only) · interruptions ${s.interruptions} · recorder counter offsets (samples, calibrated out): ${counterOffsets.join(', ')}`;
    runBtn.disabled = false;
  });
}

function fullTestProject(): ReturnType<typeof toSnapshot> {
  const s = toSnapshot({ ...defaultProject(), swing: 30 });
  const chop = { name: 'Test chop', trackId: 'test', audioId: 'trap.808@1', trackBpm: null, ready: true, pitch: 7, vol: 0.6, hp: 0, lp: 1, attack: 0.02, release: 0.1, reverse: false, sync: false };
  return {
    ...s,
    pads: [
      { ...chop, start: 0.05, end: 0.45, mode: 'oneshot' },
      { ...chop, start: 0.2, end: 1, mode: 'gate', pitch: 12, hp: 0.35, lp: 0.85 },
      null, null, null, null, null, null,
    ],
    perfNotes: [
      { id: 'p1', lane: 0, start: 2, len: 2, vel: 100 },
      { id: 'p2', lane: 1, start: 13, len: 3, vel: 110 },
      { id: 'p3', lane: 0, start: 21.5, len: 1, vel: 90 },
      { id: 'p4', lane: 1, start: 37, len: 5, vel: 100 },
      { id: 'p5', lane: 0, start: 53, len: 2, vel: 120 },
    ],
  };
}

/** The Milestone 0 pages: `?diag=1` = self-tests, `?proof=1` = the plain proof page. */
export function startPlainPage(kind: 'diag' | 'proof'): void {
  void (kind === 'diag' ? diagPage() : testPage());
}
