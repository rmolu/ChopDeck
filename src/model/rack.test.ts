import { describe, expect, it } from 'vitest';
import { isGeneratedSound } from '../engine/drums/synth';
import { drumMidi } from '../export/midi';
import { buildBackup } from '../persistence/backup';
import { checkBackup, sha256Hex } from '../persistence/restore';
import { defaultProject } from './defaults';
import { EXTRA_CHANNELS, GROOVES, KITS, MAX_CHANNELS } from './grooves';
import { addChannel, applyGroove, applyKit, editNotes, rackView, setStepVelocity, swapSound, toggleStep } from './patterns';
import { PATTERN_IDS } from './schema';
import { parseProject, referencedAudioIds } from './validate';

describe('grooves and kits', () => {
  it('has the five grooves and five kits of the design, all different', () => {
    expect(GROOVES.map((g) => g.name)).toEqual(['Trap', 'Afrobeats', 'Jerk', 'Boom Bap', 'House']);
    expect(KITS.map((k) => k.name)).toEqual(['Trap Essentials', 'Lagos Bounce', 'Jerk Kit', 'Dusty 90s', 'Warehouse']);
    expect(new Set(GROOVES.map((g) => g.rows.join())).size).toBe(5);
    expect(new Set(KITS.flatMap((k) => k.sounds.map((s) => s.soundId))).size).toBe(25);
  });

  it('every kit and extra-channel sound can be generated', () => {
    for (const id of [...KITS.flatMap((k) => k.sounds.map((s) => s.soundId)), ...EXTRA_CHANNELS.map((c) => c.soundId)]) expect(isGeneratedSound(id), id).toBe(true);
  });

  it('every groove gives a valid project in all four patterns, and leaves the kit alone', () => {
    for (const g of GROOVES) {
      for (const row of g.rows) expect(row).toHaveLength(16);
      const p = applyGroove(applyKit(defaultProject(), 'warehouse'), g.id);
      expect(parseProject(p).ok, g.id).toBe(true);
      expect(p.kit).toBe('warehouse');
      expect(p.channels[0].sampleName).toBe('Kick 909ish');
      for (const id of PATTERN_IDS) expect(p.channels[0].patterns[id].length).toBeGreaterThan(0);
    }
  });

  it('a kit changes sounds only, never notes, and skips a swapped channel', () => {
    const before = swapSound(defaultProject(), 1, 'audio-abc', 'my-snare.wav');
    const after = applyKit(before, 'dusty-90s');
    expect(after.channels.map((c) => c.patterns)).toEqual(before.channels.map((c) => c.patterns));
    expect(after.channels[0].sound).toEqual({ kind: 'kit', soundId: 'boom.kick@1' });
    expect(after.channels[1]).toMatchObject({ sound: { kind: 'user', audioId: 'audio-abc' }, sampleName: 'my-snare.wav', custom: true });
    expect(after.channels[4].play).toBe('hold');
  });
});

describe('add channel', () => {
  it('adds Clap, then Open hat, then stops at seven', () => {
    const six = addChannel(defaultProject());
    const seven = addChannel(six);
    expect(seven.channels.map((c) => c.name)).toEqual(['Kick', 'Snare', 'Hi-hat', 'Perc', '808', 'Clap', 'Open hat']);
    expect(addChannel(seven)).toBe(seven);
    expect(seven.channels).toHaveLength(MAX_CHANNELS);
    expect(parseProject(seven).ok).toBe(true);
  });

  it('new channels are untouched by grooves and kits and land in the drum MIDI on their GM notes', () => {
    let p = addChannel(addChannel(defaultProject()));
    p = editNotes(p, 5, (n, ch) => toggleStep(n, 4, ch.root));
    p = editNotes(p, 6, (n, ch) => toggleStep(n, 2, ch.root));
    p = applyKit(applyGroove(p, 'house'), 'jerk-kit');
    expect(p.channels[5].patterns.A).toHaveLength(1);
    expect(p.channels[5].sound).toEqual({ kind: 'kit', soundId: 'extra.clap@1' });
    const bytes = drumMidi(p, 'A', { straight: true })!;
    const notes = new Set<number>();
    for (let i = 0; i + 2 < bytes.length; i++) if (bytes[i] === 0x99) notes.add(bytes[i + 1]);
    expect(notes.has(39)).toBe(true);
    expect(notes.has(46)).toBe(true);
  });
});

describe('velocity view', () => {
  it('sets the velocity of an existing step and adds a note on an empty one', () => {
    let notes = toggleStep([], 0, 60, 'a');
    notes = setStepVelocity(notes, 0, 40, 60);
    expect(notes).toEqual([{ id: 'a', step: 0, len: 1, pitch: 60, vel: 40 }]);
    notes = setStepVelocity(notes, 5, 300, 62, 'b');
    expect(notes[1]).toEqual({ id: 'b', step: 5, len: 1, pitch: 62, vel: 127 });
    expect(setStepVelocity(notes, 5, -4, 62)[1].vel).toBe(8);
    expect(rackView(notes)[5].vel).toBe(127);
    expect(setStepVelocity(notes, 5, 127, 62)).toBe(notes); // no change, no undo step
  });
});

describe('swapped drum sample', () => {
  it('is part of the project audio, survives a kit change, and comes back byte-identical from a backup', async () => {
    const bytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer;
    const sha256 = await sha256Hex(bytes);
    const audioId = `audio-${sha256.slice(0, 16)}`;
    const project = applyKit(swapSound(defaultProject(), 2, audioId, 'hat.wav'), 'lagos-bounce');
    expect(referencedAudioIds(project)).toEqual([audioId]);
    const record = { bytes, fileName: 'hat.wav', mime: 'audio/wav', sha256, addedAt: 0 };
    const chunks = await buildBackup(project, async (id) => (id === audioId ? record : undefined));
    const zip = new Uint8Array(chunks.reduce((a, c) => a + c.length, 0));
    let at = 0;
    for (const c of chunks) {
      zip.set(c, at);
      at += c.length;
    }
    const checked = await checkBackup(zip);
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(checked.backup.project).toEqual(project);
    expect(new Uint8Array(checked.backup.audio.get(audioId)!.bytes)).toEqual(new Uint8Array(bytes));
  });
});
