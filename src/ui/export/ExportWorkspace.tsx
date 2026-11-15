import { useMemo } from 'react';
import { applyExportPreset, cancelExport, currentPlan, exportOptions, resetExport, runExport, setExportOptions, toggleExportFile, toggleExportGroup } from '../../bridge/exporter';
import { gmNote, isPitched, PAD_BASE_NOTE } from '../../export/midi';
import { DAWS, dawNoteName, formatBytes, GROUP_IDS, PRESETS, type ExportGroupId, type ExportOptions, type ExportPlan, type PlanFile } from '../../export/plan';
import { PAD_LABELS, padColor } from '../../model/pads';
import { useProject } from '../../store/projectStore';
import { useUi } from '../../store/uiStore';
import styles from './Export.module.css';

const GROUPS: Record<ExportGroupId, { title: string; desc: string; empty: string }> = {
  chops: { title: 'Sample chops', desc: 'Each pad as a trimmed WAV with pitch, filters and attack printed', empty: 'No chops yet. Capture some in the Chop workspace.' },
  drums: { title: 'Drum one-shots', desc: 'The sounds currently loaded in the drum rack', empty: 'No drum sounds are loaded.' },
  midiDrums: { title: 'Drum pattern MIDI', desc: 'Patterns A–D with GM drum notes. Pitched channels such as the 808 get their own files', empty: 'No drum notes yet.' },
  midiPerf: { title: 'Performance MIDI', desc: 'Your recorded chop performance, one note per pad', empty: 'No performance recorded yet. Press R in Sketch to record one.' },
  preview: { title: 'Beat preview', desc: 'Drums and chops rendered together, played twice', empty: '' },
};

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

function Check({ on, small }: { on: boolean; small?: boolean }) {
  return (
    <span className={`${styles.check} ${small ? styles.checkSmall : ''}`} data-on={on} aria-hidden="true">
      <span className={styles.tick} />
    </span>
  );
}

interface Choice {
  label: string;
  on: boolean;
  pick(): void;
}

/** The format choices shown on the right of a group's header. */
function choices(id: ExportGroupId, o: ExportOptions): { label: string; items: Choice[] } | null {
  if (id === 'chops' || id === 'drums') {
    return { label: 'Bit depth', items: ([16, 24] as const).map((b) => ({ label: `${b}-bit`, on: o.bitDepth === b, pick: () => setExportOptions({ bitDepth: b }) })) };
  }
  if (id === 'midiDrums') {
    return {
      label: 'MIDI timing',
      items: [
        { label: 'Swing', on: !o.straightMidi, pick: () => setExportOptions({ straightMidi: false }) },
        { label: 'Straight', on: o.straightMidi, pick: () => setExportOptions({ straightMidi: true }) },
      ],
    };
  }
  if (id === 'preview') {
    return { label: 'Preview format', items: (['wav', 'mp3'] as const).map((f) => ({ label: f.toUpperCase(), on: o.previewFormat === f, pick: () => setExportOptions({ previewFormat: f }) })) };
  }
  return null;
}

function Group({ id, files, waiting, options, locked }: { id: ExportGroupId; files: PlanFile[]; waiting: boolean; options: ExportOptions; locked: boolean }) {
  const g = GROUPS[id];
  const groupOn = options.groups[id];
  const on = files.filter((f) => f.selected);
  const size = on.reduce((a, f) => a + f.bytes, 0);
  const opts = choices(id, options);
  return (
    <section className={styles.group} aria-label={g.title}>
      <div className={styles.groupHead}>
        <button className={styles.master} role="checkbox" aria-checked={groupOn} aria-label={`Include ${g.title}`} disabled={locked} onClick={() => toggleExportGroup(id)}>
          <Check on={groupOn} />
        </button>
        <div className={styles.groupText}>
          <span className={styles.groupTitle}>{g.title}</span>
          <span className={styles.groupDesc}>{g.desc}</span>
        </div>
        <div className={styles.groupRight}>
          <span className={styles.groupMeta}>
            {plural(on.length, 'file')} · {formatBytes(size)}
          </span>
          {opts && (
            <div className={styles.opts} role="group" aria-label={opts.label}>
              {opts.items.map((c) => (
                <button key={c.label} className={styles.opt} aria-pressed={c.on} disabled={locked} onClick={c.pick}>
                  {c.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      {files.length === 0 ? (
        <div className={styles.empty}>{waiting ? 'Not ready: see “Left out of the export” below.' : g.empty}</div>
      ) : (
        <ul className={styles.items} data-off={!groupOn}>
          {files.map((f) => (
            <li key={f.key}>
              <button className={styles.item} role="checkbox" aria-checked={f.selected} aria-label={`Include ${f.name}`} disabled={locked || !groupOn} onClick={() => toggleExportFile(f.key)}>
                <Check on={f.selected} small />
                <span className={styles.chip} style={{ background: f.color }} />
                <span className={styles.file} title={f.path}>
                  {f.name}
                </span>
                <span className={styles.fileMeta}>{f.meta ?? formatBytes(f.bytes)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Tree({ plan }: { plan: ExportPlan }) {
  const n = (prefix: string): number => plan.files.filter((f) => f.selected && f.path.startsWith(prefix)).length;
  const preview = plan.files.find((f) => f.selected && f.group === 'preview');
  const rows: [string, string][] = [];
  if (n('audio/chops/')) rows.push(['audio/chops/', `${n('audio/chops/')} wav`]);
  if (n('audio/drums/')) rows.push(['audio/drums/', `${n('audio/drums/')} wav`]);
  if (n('midi/')) rows.push(['midi/', `${n('midi/')} mid`]);
  if (preview) rows.push(['preview/', `1 ${preview.name.split('.').pop()}`]);
  rows.push(['project.json', 'bpm, key, swing, map'], ['README.txt', 'guide']);
  return (
    <div className={styles.tree}>
      <div className={styles.treeRow} data-root="true">
        <span className={styles.treeName}>{plan.root}/</span>
      </div>
      {rows.map(([name, meta]) => (
        <div className={styles.treeRow} key={name}>
          <span className={styles.treeName}>{name}</span>
          <span className={styles.treeMeta}>{meta}</span>
        </div>
      ))}
    </div>
  );
}

export function ExportWorkspace() {
  const project = useProject((s) => s.project);
  const audioStatus = useUi((s) => s.audioStatus);
  const run = useUi((s) => s.exportRun);
  const recording = useUi((s) => s.recPhase !== 'off');
  const locked = run.phase === 'running';
  // The list depends on which songs are loaded as well as on the project.
  const plan = useMemo(() => currentPlan(project), [project, audioStatus]);
  const options = exportOptions(project);
  const track = project.tracks.find((t) => t.id === project.currentTrackId);
  const pads = project.pads.flatMap((pad, i) => (pad ? [{ pad, i }] : []));
  const selected = plan.files.filter((f) => f.selected);
  const count = selected.length + 2;
  const size = selected.reduce((a, f) => a + f.bytes, 0) + 6000;
  const drumType = project.channels.map((ch, ci) => ({ ch, ci })).filter(({ ch }) => !isPitched(ch));
  const pitched = project.channels.filter(isPitched);
  const note = (n: number): string => dawNoteName(n, options.daw);

  return (
    <div className={styles.scroll}>
      <div className={styles.grid}>
        <div className={styles.main}>
          <div className={styles.head}>
            <div>
              <h1 className={styles.title}>Export</h1>
              <div className={styles.meta}>
                {project.name} · {project.bpm} BPM{track?.key ? ` · ${track.key}` : ''} · {plural(pads.length, 'chop')} · {project.perfBars}-bar performance
              </div>
            </div>
            <div className={styles.presets} role="group" aria-label="Presets">
              {PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  className={styles.preset}
                  aria-pressed={GROUP_IDS.every((id) => preset.groups[id] === options.groups[id])}
                  disabled={locked}
                  onClick={() => applyExportPreset(preset.groups)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
          {GROUP_IDS.map((id) => (
            <Group key={id} id={id} files={plan.files.filter((f) => f.group === id)} waiting={id === 'chops' ? pads.length > 0 : id === 'drums'} options={options} locked={locked} />
          ))}
          {plan.skipped.length > 0 && (
            <div className={styles.skipped} role="note">
              Left out of the export:
              <ul>
                {plan.skipped.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <aside className={styles.package} aria-label="Project package">
          <div className={styles.packageHead}>
            <span className={styles.packageTitle}>Project package</span>
            <button className={styles.zipToggle} role="switch" aria-checked={options.zip} aria-pressed={options.zip} disabled={locked} title="One ZIP file, or every file as its own download" onClick={() => setExportOptions({ zip: !options.zip })}>
              ZIP
              <span className={styles.switch} />
            </button>
          </div>
          <div className={styles.zipName} title={options.zip ? `${plan.root}.zip` : undefined}>
            {options.zip ? `${plan.root}.zip` : `${count} separate files`}
          </div>
          <div className={styles.block}>
            <span className={styles.label}>Prepare for</span>
            <div className={styles.daws} role="group" aria-label="Prepare for">
              {DAWS.map((d) => (
                <button key={d.id} className={styles.daw} aria-pressed={options.daw === d.id} disabled={locked} onClick={() => setExportOptions({ daw: d.id })}>
                  {d.label}
                </button>
              ))}
            </div>
          </div>
          {options.zip ? <Tree plan={plan} /> : <span className={styles.small}>Each file is downloaded on its own, without folders. Your browser may ask once for permission to download several files.</span>}
          <div className={styles.block}>
            <div className={styles.labelRow}>
              <span>Pad note map</span>
              <span>
                {DAWS.find((d) => d.id === options.daw)!.label} · {note(60)} = MIDI 60
              </span>
            </div>
            {pads.length > 0 ? (
              <div className={styles.noteMap}>
                {pads.map(({ pad, i }) => (
                  <div className={styles.noteRow} key={i}>
                    <span className={styles.noteKey} style={{ background: padColor(i) }}>
                      {PAD_LABELS[i]}
                    </span>
                    <span className={styles.noteName}>{pad.name}</span>
                    <span className={styles.noteValue}>{note(PAD_BASE_NOTE + i)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <span className={styles.small}>No chops yet.</span>
            )}
            <span className={styles.small}>
              {drumType.length > 0 && `Drums use GM numbers: ${drumType.map(({ ch, ci }) => `${ch.name} ${note(gmNote(ch, ci))}`).join(', ')}. `}
              {pitched.map((ch) => `${ch.name} has its own MIDI file (root ${note(ch.root)}).`).join(' ')}
            </span>
          </div>
          <div className={styles.rule} />
          <div className={styles.totals}>
            <span>{options.zip ? `${count} files in one ZIP` : `${count} files`}</span>
            <span>about {formatBytes(size)}</span>
          </div>
          {run.phase === 'idle' && (
            <button className={styles.exportButton} disabled={recording || selected.length === 0} onClick={() => void runExport()}>
              {options.zip ? 'Export project ZIP' : `Export ${count} files`}
            </button>
          )}
          {run.phase === 'running' && (
            <div className={styles.progress}>
              <div className={styles.progressRow} aria-live="polite">
                <span>{run.stage}</span>
                <span>{run.percent}%</span>
              </div>
              <div className={styles.bar} role="progressbar" aria-label="Export progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={run.percent}>
                <div className={styles.barFill} style={{ width: `${run.percent}%` }} />
              </div>
              <button className={styles.secondary} onClick={cancelExport}>
                Cancel
              </button>
            </div>
          )}
          {(run.phase === 'done' || run.phase === 'error') && (
            <div className={styles.done}>
              <div className={styles.banner} data-tone={run.phase === 'error' ? 'error' : 'success'} role="status">
                <span className={styles.dot} />
                <span>{run.message}</span>
              </div>
              <button
                className={styles.secondary}
                onClick={() => {
                  resetExport();
                  void runExport();
                }}
              >
                {run.phase === 'error' ? 'Try again' : 'Export again'}
              </button>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
