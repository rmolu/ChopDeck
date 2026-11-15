import { describe, expect, it } from 'vitest';
import { defaultProject } from '../model/defaults';
import { parseProject } from '../model/validate';
import { readmeText } from './guide';
import { encodeMp3 } from './mp3';
import { buildPlan, dawNoteName, DEFAULT_EXPORT_OPTIONS, MP3_KBPS, PRESETS, previewSeconds, wavBytes, type PlanInfo } from './plan';

const INFO: PlanInfo = { padReady: () => true, sound: () => ({ seconds: 0.5, channels: 1 }) };

describe('export options', () => {
  it('a project saved before the options existed opens with the defaults', () => {
    const old = { ...defaultProject(), export: { bitDepth: 16 } };
    const parsed = parseProject(JSON.parse(JSON.stringify(old)));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.project.export).toEqual({ ...DEFAULT_EXPORT_OPTIONS, bitDepth: 16 });
    expect(defaultProject().export).toEqual(DEFAULT_EXPORT_OPTIONS);
  });

  it('rejects an unknown choice instead of guessing', () => {
    const bad = { ...defaultProject(), export: { ...DEFAULT_EXPORT_OPTIONS, previewFormat: 'ogg' } };
    expect(parseProject(JSON.parse(JSON.stringify(bad))).ok).toBe(false);
  });

  it('presets switch whole groups', () => {
    const p = defaultProject();
    const audio = buildPlan(p, { ...DEFAULT_EXPORT_OPTIONS, groups: PRESETS[1].groups }, INFO).files.filter((f) => f.selected);
    expect(audio.every((f) => !f.path.endsWith('.mid'))).toBe(true);
    const midi = buildPlan(p, { ...DEFAULT_EXPORT_OPTIONS, groups: PRESETS[2].groups }, INFO).files.filter((f) => f.selected);
    expect(midi.length).toBeGreaterThan(0);
    expect(midi.every((f) => f.path.endsWith('.mid'))).toBe(true);
  });

  it('16-bit files are two thirds the size of 24-bit, and MP3 changes the preview name and size', () => {
    expect(wavBytes(1, 2, 16) - 44).toBe(((wavBytes(1, 2, 24) - 44) * 2) / 3);
    const p = defaultProject();
    const mp3 = buildPlan(p, { ...DEFAULT_EXPORT_OPTIONS, previewFormat: 'mp3' }, INFO).files.find((f) => f.key === 'preview')!;
    expect(mp3.path).toBe('preview/untitled-project_pattern-A_120bpm.mp3');
    expect(mp3.bytes).toBe(Math.round((previewSeconds(p) * MP3_KBPS * 1000) / 8));
  });

  it('straight timing changes the MIDI bytes only when there is swing', () => {
    const bytes = (swing: number, straight: boolean): string =>
      String(buildPlan({ ...defaultProject(), swing }, { ...DEFAULT_EXPORT_OPTIONS, straightMidi: straight }, INFO).files.find((f) => f.key === 'midiA')!.data);
    expect(bytes(40, true)).not.toBe(bytes(40, false));
    expect(bytes(40, true)).toBe(bytes(0, false));
  });

  it('names middle C the way each DAW does, and the guide follows', () => {
    expect(dawNoteName(60, 'ableton')).toBe('C3');
    expect(dawNoteName(60, 'logic')).toBe('C3');
    expect(dawNoteName(60, 'fl')).toBe('C5');
    expect(dawNoteName(60, 'other')).toBe('C4');
    expect(dawNoteName(49, 'fl')).toBe('C♯4');
    const p = defaultProject();
    const o = { ...DEFAULT_EXPORT_OPTIONS, daw: 'fl' as const, straightMidi: true, bitDepth: 16 as const };
    const text = readmeText({ ...p, swing: 30 }, o, buildPlan(p, o, INFO), [], new Date(0));
    expect(text).toContain('FL Studio');
    expect(text).toContain('root C5 (60)');
    expect(text).toContain('16-bit');
    expect(text).toContain('NOT in the MIDI');
  });
});

describe('mp3', () => {
  it('encodes stereo audio to MP3 frames of about the expected size', async () => {
    const n = 48000;
    const tone = Float32Array.from({ length: n }, (_, i) => Math.sin(i * 0.05) * 0.5);
    const bytes = (await encodeMp3([tone, tone], 48000, 192))!;
    expect(bytes[0]).toBe(0xff);
    expect(bytes[1] & 0xe0).toBe(0xe0); // MPEG frame sync
    expect(bytes.length).toBeGreaterThan(20000);
    expect(bytes.length).toBeLessThan(30000);
  });

  it('stops and returns nothing when cancelled', async () => {
    const quiet = new Float32Array(48000);
    expect(await encodeMp3([quiet, quiet], 48000, 192, async () => false)).toBeNull();
  });
});
