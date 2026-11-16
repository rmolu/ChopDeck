// PURE: the two text files in every export — README.txt (a plain-language guide) and project.json.
import { PAD_LABELS } from '../model/pads';
import { PATTERN_IDS, type Project } from '../model/schema';
import { APP_VERSION } from '../persistence/backup';
import { gmNote, isPitched, PAD_BASE_NOTE, patternBars } from './midi';
import { DAWS, dawNoteName, type ExportOptions, type ExportPlan } from './plan';

export interface Normalised {
  path: string;
  /** How much the file was turned down so it does not distort (a positive number of dB). */
  turnedDownDb: number;
}

const volDb = (vol: number): number | null => (vol <= 0 ? null : Math.round(200 * Math.log10(vol / 0.8)) / 10);
const dbText = (db: number | null): string => (db === null ? 'silent' : `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`);

const fileFor = (plan: ExportPlan, key: string): string | null => {
  const f = plan.files.find((x) => x.key === key);
  return f && f.selected ? f.path : null;
};

export function projectJson(p: Project, o: ExportOptions, plan: ExportPlan, normalised: Normalised[], when: Date): string {
  const key = p.tracks.find((t) => t.id === p.currentTrackId)?.key ?? null;
  return JSON.stringify(
    {
      app: 'ChopDeck',
      appVersion: APP_VERSION,
      exportedAt: when.toISOString(),
      about: 'Settings for this export. This is not a backup: it does not contain your source songs.',
      bpm: p.bpm,
      key,
      swingPercent: p.swing,
      swingBakedIntoMidi: !o.straightMidi && p.swing > 0,
      previewPattern: p.variation,
      sampleRate: 48000,
      bitDepth: o.bitDepth,
      noteNaming: DAWS.find((d) => d.id === o.daw)!.label,
      noteMap: {
        pads: p.pads.flatMap((pad, i) =>
          pad ? [{ pad: PAD_LABELS[i], name: pad.name, midiNote: PAD_BASE_NOTE + i, noteName: dawNoteName(PAD_BASE_NOTE + i, o.daw), file: fileFor(plan, `chop${i}`), mode: pad.mode, volumeDb: volDb(pad.vol), releaseMs: Math.round(pad.release * 2000) }] : [],
        ),
        channels: p.channels.map((ch, ci) => ({
          channel: ch.name,
          sound: ch.sampleName,
          file: fileFor(plan, `drum${ci}`),
          type: ch.instrument ? 'instrument' : isPitched(ch) ? 'pitched' : 'drum',
          instrument: ch.instrument,
          midiNote: isPitched(ch) ? null : gmNote(ch, ci),
          rootNote: isPitched(ch) ? ch.root : null,
          rootNoteName: isPitched(ch) ? dawNoteName(ch.root, o.daw) : null,
          volumeDb: volDb(ch.vol),
          muted: ch.mute,
        })),
      },
      turnedDown: normalised,
      project: p,
    },
    null,
    2,
  );
}

const line = (s = ''): string => s;
const pad2 = (s: string, n: number): string => s.padEnd(n, ' ');

export function readmeText(p: Project, o: ExportOptions, plan: ExportPlan, normalised: Normalised[], when: Date): string {
  const key = p.tracks.find((t) => t.id === p.currentTrackId)?.key ?? null;
  const daw = DAWS.find((d) => d.id === o.daw)!;
  const has = (group: string): boolean => plan.files.some((f) => f.group === group && f.selected);
  const selected = (prefix: string): string[] => plan.files.filter((f) => f.selected && f.key.startsWith(prefix)).map((f) => f.path);
  const out: string[] = [];
  const add = (...lines: string[]): void => void out.push(...lines);

  add(
    line(`${p.name} — exported from ChopDeck`),
    line('='.repeat(60)),
    line(),
    line(`Tempo:   ${p.bpm} BPM   (set your DAW to this tempo first)`),
    line(`Key:     ${key ?? 'not set'}`),
    line(`Swing:   ${p.swing} %${p.swing > 0 ? (o.straightMidi ? '   (NOT in the MIDI: notes are exactly on the grid)' : '   (already inside the MIDI note positions)') : ''}`),
    line(`Audio:   48 kHz, ${o.bitDepth}-bit WAV`),
    line(`Made:    ${when.toISOString().slice(0, 16).replace('T', ' ')} UTC`),
    line(),
    line('This is a package of audio and MIDI files. Drag them into any DAW.'),
    line('It is not an Ableton, FL Studio or Logic project file.'),
    line(),
    line('WHAT IS IN HERE'),
    line('-'.repeat(60)),
  );
  if (has('chops')) {
    add(
      line('audio/chops/   Your chops, one WAV per pad.'),
      line('               Already printed into each file: trim, reverse, pitch,'),
      line('               tempo-sync speed, high-pass and low-pass filters, attack.'),
      line('               Not printed: pad volume, release and velocity. Your'),
      line('               sampler does those (see the tables below).'),
      line('               Loop pads are one clean cycle that repeats seamlessly.'),
    );
  }
  if (has('drums')) add(line('audio/drums/   The drum sounds, each at its root pitch, full length, no volume.'));
  if (selected('midi').length) {
    add(
      line('midi/drums_pattern_*.mid'),
      line(`               ${patternBars(p)} bars of drums per pattern, General MIDI drum notes.`),
    );
  }
  if (selected('mel').length) {
    add(
      line('midi/{channel}_pattern_*.mid'),
      line(`               ${patternBars(p)} bars per pattern for each pitched channel (for example`),
      line('               the 808): real pitches and note lengths.'),
    );
  }
  if (has('midiPerf')) add(line(`midi/performance_pattern_*_${p.perfBars}bars.mid`), line('               Your recorded pad performance for each pattern. One MIDI note per pad.'));
  if (has('preview')) {
    add(
      line('preview/       How the beat sounds in ChopDeck: Pattern ' + p.variation + ' under your'),
      line('               performance, played twice. No metronome. Use it to check'),
      line('               that your DAW session sounds the same.'),
    );
  }
  add(line('project.json   All settings as data (not a backup: no source songs).'), line());

  const pads = p.pads.flatMap((pad, i) => (pad ? [{ pad, i }] : []));
  if (pads.length) {
    add(line('PADS  →  MIDI NOTES (for the performance MIDI file)'), line('-'.repeat(60)), line(`Note names as ${daw.label} shows them (MIDI note 60 = ${dawNoteName(60, o.daw)}).`), line());
    add(line(`${pad2('Pad', 5)}${pad2('Note', 12)}${pad2('Volume', 11)}${pad2('Release', 10)}File`));
    for (const { pad, i } of pads) {
      const n = PAD_BASE_NOTE + i;
      add(line(`${pad2(PAD_LABELS[i], 5)}${pad2(`${dawNoteName(n, o.daw)} (${n})`, 12)}${pad2(dbText(volDb(pad.vol)), 11)}${pad2(`${Math.round(pad.release * 2000)} ms`, 10)}${fileFor(plan, `chop${i}`) ?? '(not exported)'}`));
    }
    add(
      line(),
      line('Load each chop into a sampler on its note, set the volume and release'),
      line('from the table, and the performance MIDI plays it like ChopDeck did.'),
      line(),
    );
  }

  add(line('DRUM CHANNELS'), line('-'.repeat(60)));
  add(line(`${pad2('Channel', 10)}${pad2('MIDI', 27)}${pad2('Volume', 11)}File`));
  p.channels.forEach((ch, ci) => {
    const where = ch.instrument ? 'own file, any instrument' : isPitched(ch) ? `own file, root ${dawNoteName(ch.root, o.daw)} (${ch.root})` : `drums, ${dawNoteName(gmNote(ch, ci), o.daw)} (${gmNote(ch, ci)})`;
    add(line(`${pad2(ch.name, 10)}${pad2(where, 27)}${pad2(dbText(volDb(ch.vol)) + (ch.mute ? ' muted' : ''), 11)}${ch.instrument ? `(built-in ${ch.sampleName}: MIDI only)` : (fileFor(plan, `drum${ci}`) ?? '(not exported)')}`));
  });
  add(line());
  const pitched = p.channels.filter(isPitched);
  const drumType = p.channels.filter((c) => !isPitched(c));
  if (drumType.length) {
    add(line(`Drum rack: put ${drumType.map((c) => c.name).join(', ')} in a drum rack on the notes above`), line('and drag in drums_pattern_A.mid (B, C, D are the other patterns).'));
  }
  for (const ch of pitched) {
    if (ch.instrument) {
      add(
        line(),
        line(`${ch.name}: played by ChopDeck's built-in "${ch.sampleName}". There is no WAV for it.`),
        line('Drag its MIDI file onto any instrument or VST plugin in your DAW (a piano,'),
        line('a synth) and it plays the same notes and chords. The preview lets you hear'),
        line('how it sounded in ChopDeck.'),
      );
      continue;
    }
    const patterns = PATTERN_IDS.filter((id) => ch.patterns[id].length > 0).join(', ');
    add(
      line(),
      line(`${ch.name}: load its WAV in a SAMPLER, not the drum rack, with the root`),
      line(`note set to ${dawNoteName(ch.root, o.daw)} (MIDI ${ch.root}). Then drag in its own MIDI file`),
      line(`(patterns with notes: ${patterns || 'none'}). ${ch.name} is never inside the drum files,`),
      line('so it cannot play twice.'),
    );
  }
  if (p.channels.some((c) => c.mute)) add(line(), line('Muted channels are still written to MIDI. Mute them in your DAW to match the preview.'));
  add(
    line(),
    line('LOUDNESS'),
    line('-'.repeat(60)),
    line('MIDI carries each note\'s velocity (1–127). In ChopDeck the loudness of a'),
    line('note is (velocity / 127) to the power 1.5. DAW samplers use their own'),
    line('curve, so quiet notes may sound a little louder or softer there.'),
  );
  if (normalised.length) {
    add(line(), line('These files were turned down so they do not distort:'));
    for (const n of normalised) add(line(`  ${n.path}   by ${n.turnedDownDb.toFixed(1)} dB`));
  }
  if (plan.skipped.length) {
    add(line(), line('LEFT OUT'), line('-'.repeat(60)));
    for (const s of plan.skipped) add(line(`  ${s}`));
  }
  add(line());
  return out.join('\r\n');
}
