import { memo, useEffect, useRef, useState } from 'react';
import { addInstrumentChannel, addRackChannel, deleteRackChannel, drumPress, renameRackChannel, setInstrument, setChannelVolume, setRepeat, setSwing, soloRackChannel, setRackVelocity, setVariation, swapChannelSound, toggleMute, togglePianoRoll, toggleRackStep } from '../../bridge/sketch';
import { onFrame } from '../../bridge/visualClock';
import * as engine from '../../engine';
import { GROOVES, KITS, MAX_CHANNELS } from '../../model/grooves';
import { rackGrid } from '../../bridge/snapshot';
import { drumKeyLabel, isPoly, MAX_INSTRUMENTS, noteName, rackCells } from '../../model/patterns';
import { PATTERN_IDS } from '../../model/schema';
import { projectStore, useProject } from '../../store/projectStore';
import { uiStore, useUi } from '../../store/uiStore';
import { PianoRoll } from './PianoRoll';
import styles from './Sketch.module.css';


/** Briefly lighten a drum channel's name button (and its row in the Drum keys list). */
export function flashChannel(root: ParentNode, channel: number): void {
  for (const el of root.querySelectorAll<HTMLElement>(`[data-flash-channel="${channel}"]`)) {
    el.animate([{ background: 'oklch(0.36 0.012 265)' }, { background: getComputedStyle(el).backgroundColor }], { duration: 130, easing: 'ease-out' });
  }
}

function Volume({ index, vol, name }: { index: number; vol: number; name: string }) {
  const set = (e: React.PointerEvent<HTMLDivElement>): void => {
    const r = e.currentTarget.getBoundingClientRect();
    setChannelVolume(index, (e.clientX - r.left) / r.width);
  };
  return (
    <div
      className={styles.vol}
      role="slider"
      tabIndex={0}
      aria-label={`${name} volume`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(vol * 100)}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        projectStore.getState().beginGesture();
        set(e);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) set(e);
      }}
      onPointerUp={() => projectStore.getState().endGesture()}
      onPointerCancel={() => projectStore.getState().endGesture()}
      onDoubleClick={() => setChannelVolume(index, 0.8)}
      onKeyDown={(e) => {
        const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        setChannelVolume(index, vol + d * (e.shiftKey ? 0.1 : 0.01));
      }}
    >
      <div className={styles.volTrack}>
        <div className={styles.volFill} style={{ width: `${vol * 100}%` }} />
      </div>
    </div>
  );
}

/** "Sound": a list of every built-in instrument. Picking one plays it. */
function SoundMenu({ index, current, name }: { index: number; current: string | null; name: string }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event): void => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', close);
    };
  }, [open]);
  return (
    <div className={styles.soundWrap} ref={wrap}>
      <button className={styles.swap} aria-label={`${name}: choose instrument sound`} aria-haspopup="menu" aria-expanded={open} title="Choose the instrument sound" onClick={() => setOpen(!open)}>
        Sound
      </button>
      {open && (
        <div className={styles.soundMenu} role="menu" aria-label="Instrument sounds">
          {engine.INSTRUMENTS.map((p) => (
            <button
              key={p.id}
              role="menuitemradio"
              aria-checked={p.id === current}
              className={styles.soundItem}
              onClick={() => {
                setInstrument(index, p.id);
                setOpen(false);
              }}
            >
              {p.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const GHOST_HELP = 'This repeats bars 1–2. Switch "Repeat bars 1–2" off to edit bars 3–4.';
/** Four bars side by side. Two bars fill the visible width (more on narrow screens, never squeezed below 16 px a cell). */
const stepsGrid = (cells: number): React.CSSProperties => ({
  gridTemplateColumns: `repeat(${cells * 4}, minmax(0, 1fr))`,
  gap: cells > 16 ? 2 : 3,
  width: `max(200%, ${cells * 4 * 18}px)`,
});

const ChannelRow = memo(function ChannelRow({ index, g, cells, repeat, onScroll }: { index: number; g: number; cells: number; repeat: boolean; onScroll(e: React.UIEvent<HTMLDivElement>): void }) {
  const [editing, setEditing] = useState(false);
  const ch = useProject((s) => s.project.channels[index]);
  const notes = useProject((s) => s.project.channels[index]?.patterns[s.project.variation]);
  const hits = useUi((s) => s.drumHits[index]);
  const rollOpen = useUi((s) => s.pianoRoll === index);
  const velocityView = useUi((s) => s.rackView === 'velocity');
  const missing = useUi((s) => (ch?.sound.kind === 'user' ? s.audioStatus[ch.sound.audioId] === 'missing' : false));
  const row = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (hits > 0 && row.current) flashChannel(row.current, index);
  }, [hits, index]);

  if (!ch || !notes) return null;
  // All four bars. With "Repeat bars 1–2" on, bars 3–4 show what will play there: a ghost of bars 1–2.
  const total = cells * 4;
  const real = rackCells(notes, 0, total, g);
  const view = repeat ? real.map((c, i) => (i >= cells * 2 ? real[i - cells * 2] : c)) : real;
  const stepsStyle = stepsGrid(cells);
  const inst = isPoly(ch);
  const keyLabel = inst ? '' : drumKeyLabel(ch.id);
  return (
    <div className={styles.channelBlock}>
    <div className={styles.channel} ref={row}>
      <button
        className={styles.led}
        data-on={!ch.mute}
        aria-label={`${ch.name}: ${ch.mute ? 'muted' : 'on'}`}
        aria-pressed={!ch.mute}
        title="Click: mute or unmute. Right-click: hear only this one (right-click again to bring the others back)."
        onClick={() => toggleMute(index)}
        onContextMenu={(e) => {
          e.preventDefault();
          soloRackChannel(index);
        }}
      />
      {editing ? (
        <form
          className={styles.nameEdit}
          onSubmit={(e) => {
            e.preventDefault();
            renameRackChannel(index, new FormData(e.currentTarget).get('name') as string);
            setEditing(false);
          }}
        >
          <input
            className={styles.nameInput}
            name="name"
            defaultValue={ch.name}
            maxLength={24}
            aria-label={`New name for ${ch.name}`}
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setEditing(false);
            }}
          />
          <button type="submit" className={styles.nameAct} title="Save the name">
            OK
          </button>
          <button
            type="button"
            className={styles.nameAct}
            data-danger="true"
            title="Delete this channel and its notes (Undo brings it back)"
            onClick={() => {
              setEditing(false);
              deleteRackChannel(index);
            }}
          >
            Delete
          </button>
        </form>
      ) : (
      <div className={styles.nameWrap}>
      <button
        className={styles.name}
        data-flash-channel={index}
        aria-label={inst ? `Play ${ch.name}` : `Play ${ch.name} (${keyLabel})`}
        onPointerDown={(e) => {
          if (e.button === 0) drumPress(index, undefined, inst ? 4 : undefined);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.repeat) drumPress(index, undefined, inst ? 4 : undefined);
        }}
      >
        <span className={styles.keyChip} data-inst={inst}>{inst ? index - (projectStore.getState().project.channels.findIndex(isPoly)) + 1 : keyLabel}</span>
        <span className={styles.nameText}>
          <span className={styles.channelName}>{ch.name}</span>
          <span className={styles.sampleName} data-custom={ch.custom} data-missing={missing}>
            {missing ? 'Missing file · Swap to replace' : ch.sampleName}
          </span>
        </span>
      </button>
        <button className={styles.nameMenu} aria-label={`Rename or delete ${ch.name}`} title="Rename or delete" onClick={() => setEditing(true)}>
          ···
        </button>
      </div>
      )}
      <Volume index={index} vol={ch.vol} name={ch.name} />
      {inst ? (
        <SoundMenu index={index} current={ch.instrument} name={ch.name} />
      ) : (
        <button className={styles.swap} aria-label={`Swap ${ch.name} for your own sample`} title="Replace with your own sample" onClick={() => void swapChannelSound(index)}>
          Swap
        </button>
      )}
      <button
        className={styles.rollButton}
        aria-label={`${ch.name} piano roll`}
        aria-pressed={rollOpen}
        aria-expanded={rollOpen}
        title="Piano roll"
        onClick={() => togglePianoRoll(index)}
      >
        <span className={styles.rollIcon} aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
      </button>
      <div className={styles.stepsScroll} data-steps-scroll onScroll={onScroll}>
      <div className={styles.steps} style={stepsStyle} data-muted={ch.mute} role="group" aria-label={`${ch.name} steps`}>
        {view.map((s, i) => {
          const on = s.vel > 0;
          const ghost = repeat && i >= cells * 2;
          const where = `bar ${Math.floor(i / cells) + 1} step ${(i % cells) + 1}`;
          if (velocityView) {
            // Click or drag up and down: how hard this step hits. An empty step gets a note.
            const set = (e: React.PointerEvent<HTMLButtonElement>): void => {
              const r = e.currentTarget.getBoundingClientRect();
              setRackVelocity(index, i * g, (1 - (e.clientY - r.top) / r.height) * 127, g);
            };
            return (
              <button
                key={i}
                className={`${styles.step} ${styles.stepVel}`}
                data-step={i}
                data-ghost={ghost || undefined}
                data-bar={(i > 0 && i % cells === 0) || undefined}
                disabled={ghost}
                title={ghost ? GHOST_HELP : undefined}
                data-on="false"
                data-group={Math.floor((i * g + 1e-6) / 4) % 2}
                role="slider"
                aria-label={`${ch.name} ${where} velocity`}
                aria-valuemin={0}
                aria-valuemax={127}
                aria-valuenow={s.vel}
                onPointerDown={(e) => {
                  if (e.button !== 0 || ghost) return;
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  projectStore.getState().beginGesture();
                  set(e);
                }}
                onPointerMove={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) set(e);
                }}
                onPointerUp={() => projectStore.getState().endGesture()}
                onPointerCancel={() => projectStore.getState().endGesture()}
                onKeyDown={(e) => {
                  const d = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 8 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -8 : 0;
                  if (!d || ghost || (!on && d < 0)) return;
                  e.preventDefault();
                  setRackVelocity(index, i * g, (on ? s.vel : 92) + d, g);
                }}
              >
                <span className={styles.stepVelBar} style={{ height: `${(s.vel / 127) * 100}%` }} />
                {s.covered && <span className={styles.tail} />}
              </button>
            );
          }
          const label = on && cells <= 16 && s.pitch !== ch.root ? noteName(s.pitch!) : '';
          return (
            <button
              key={i}
              className={styles.step}
              data-step={i}
              data-ghost={ghost || undefined}
              data-bar={(i > 0 && i % cells === 0) || undefined}
              disabled={ghost}
              title={ghost ? GHOST_HELP : undefined}
              data-on={on}
              data-group={Math.floor((i * g + 1e-6) / 4) % 2}
              aria-label={`${ch.name} ${where}${ghost ? ' (repeat of bars 1–2)' : ''}`}
              aria-pressed={on}
              style={on ? { background: `oklch(0.82 0.14 78 / ${(0.35 + (0.65 * s.vel) / 127).toFixed(2)})` } : undefined}
              onPointerDown={(e) => {
                if (e.button !== 0 || ghost) return;
                e.preventDefault();
                toggleRackStep(index, i * g, g);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.repeat && !ghost) toggleRackStep(index, i * g, g);
              }}
              // Right-click: remove the note on this step (never adds one).
              onContextMenu={(e) => {
                e.preventDefault();
                if (on && !ghost) toggleRackStep(index, i * g, g);
              }}
            >
              {s.covered && <span className={styles.tail} />}
              {label && <span className={styles.stepLabel}>{label}</span>}
              {s.extra && <span className={styles.stepExtra} title="More than one note here (a chord or a triplet). Open the piano roll to see them." />}
            </button>
          );
        })}
      </div>
      </div>
    </div>
    {rollOpen && <PianoRoll index={index} />}
    </div>
  );
});

export function DrumRack() {
  const count = useProject((s) => s.project.channels.length);
  const drums = useProject((s) => s.project.channels.filter((c) => !isPoly(c)).length);
  const tab = useUi((s) => s.rackTab);
  const instruments = count - drums;
  const rows = tab === 'drums' ? Array.from({ length: drums }, (_, i) => i) : Array.from({ length: instruments }, (_, i) => drums + i);
  const variation = useProject((s) => s.project.variation);
  const groove = useProject((s) => GROOVES.find((g) => g.id === s.project.groove)?.name ?? 'Custom');
  const kit = useProject((s) => KITS.find((k) => k.id === s.project.kit)?.name ?? 'Custom');
  const rackView = useUi((s) => s.rackView);
  const rack = useRef<HTMLDivElement>(null);
  const quantize = useProject((s) => s.project.quantize);
  const repeat = useProject((s) => s.project.repeatHalf);
  const swing = useProject((s) => s.project.swing);
  const g = rackGrid(quantize);
  const cells = Math.round(16 / g);
  const [bar, setBar] = useState(0);
  /** Every row scrolls together: when one moves, the others (and the scrollbar under them) follow. */
  const onScroll = useRef((e: React.UIEvent<HTMLDivElement>): void => {
    const left = e.currentTarget.scrollLeft;
    for (const el of rack.current?.querySelectorAll<HTMLElement>('[data-steps-scroll]') ?? []) if (el !== e.currentTarget && Math.abs(el.scrollLeft - left) > 1) el.scrollLeft = left;
    const max = e.currentTarget.scrollWidth;
    if (max > 0) setBar(Math.min(3, Math.round((left / max) * 4)));
  }).current;
  const goToBar = (b: number): void => {
    const el = rack.current?.querySelector<HTMLElement>('[data-steps-scroll]');
    // Every row is moved at once (a smooth scroll on one row would be cut short by the others following it).
    if (el) for (const row of rack.current?.querySelectorAll<HTMLElement>('[data-steps-scroll]') ?? []) row.scrollLeft = (el.scrollWidth * b) / 4;
    setBar(b);
    // The piano roll shows the two bars around this one (bars 3–4 only once Repeat is off).
    uiStore.setState({ rackBar: b, selection: null });
  };

  // The white ring on the current step, the lit step number, and the flash on channels that hit.
  // Drawing only: reads the engine's position and writes straight to the elements.
  useEffect(() => {
    let shown = -2;
    let lastStep = -1;
    return onFrame((pos) => {
      const el = rack.current;
      if (!el) return;
      const p = projectStore.getState().project;
      const len = p.repeatHalf ? 32 : 64;
      const at = pos.transport === 'loop' ? pos.step % len : -1;
      // The lit column runs through all four bars, ghost bars included.
      const cur = pos.transport === 'loop' ? Math.floor((pos.step % 64) / g + 1e-6) : -1;
      const step = at < 0 ? -1 : Math.floor(at);
      if (step !== lastStep && step >= 0) {
        p.channels.forEach((ch, i) => {
          if (!ch.mute && ch.patterns[p.variation].some((n) => Math.floor(n.step) === step)) flashChannel(document, i);
        });
      }
      lastStep = step;
      if (cur === shown) return;
      for (const old of el.querySelectorAll('[data-cur]')) old.removeAttribute('data-cur');
      if (cur >= 0) for (const now of el.querySelectorAll(`[data-step="${cur}"]`)) now.setAttribute('data-cur', 'true');
      shown = cur;
    });
  }, [g]);

  return (
    <section className={styles.card} ref={rack} aria-label={tab === 'drums' ? 'Drum rack' : 'Instrument rack'}>
      <div className={styles.cardHead}>
        <div className={styles.seg} role="group" aria-label="Rack">
          {(['drums', 'instruments'] as const).map((t) => (
            <button
              key={t}
              className={styles.segButton}
              style={{ whiteSpace: 'nowrap' }}
              aria-pressed={tab === t}
              onClick={() => uiStore.setState((s) => ({ rackTab: t, pianoRoll: s.rackTab === t ? s.pianoRoll : null, selection: null }))}
            >
              {t === 'drums' ? 'Drum rack' : `Instrument rack${instruments ? ` · ${instruments}` : ''}`}
            </button>
          ))}
        </div>
        <span className={styles.cardSub}>{tab === 'drums' ? `${groove} groove · ${kit} kit` : 'Built-in piano and synths. They follow patterns A to D like the drums.'}</span>
        <div className={styles.headRight}>
          <span className={styles.headLabel}>Pattern</span>
          <div className={styles.seg} role="group" aria-label="Pattern">
            {PATTERN_IDS.map((id) => (
              <button key={id} className={styles.patternButton} aria-pressed={variation === id} aria-label={`Pattern ${id}`} onClick={() => setVariation(id)}>
                {id}
              </button>
            ))}
          </div>
          <div className={styles.seg} role="group" aria-label="Drum rack view">
            {(['steps', 'velocity'] as const).map((v) => (
              <button key={v} className={styles.segButton} aria-pressed={rackView === v} onClick={() => uiStore.setState({ rackView: v })}>
                {v === 'steps' ? 'Steps' : 'Velocity'}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className={styles.rackBars}>
        <span className={styles.headLabel}>Bar</span>
        <div className={styles.seg} role="group" aria-label="Jump to bar">
          {[0, 1, 2, 3].map((b) => (
            <button key={b} className={styles.patternButton} aria-pressed={bar === b} aria-label={`Bar ${b + 1}`} title={`Scroll to bar ${b + 1}`} onClick={() => goToBar(b)}>
              {b + 1}
            </button>
          ))}
        </div>
        <button
          className={styles.toggle}
          role="switch"
          aria-checked={repeat}
          title="The pattern is 4 bars long. On: bars 1–2 play twice. Off: bars 3–4 can be different."
          onClick={() => setRepeat(!repeat)}
        >
          Repeat bars 1–2
          <span className={styles.toggleTrack} data-on={repeat}>
            <span className={styles.toggleDot} />
          </span>
        </button>
        <span className={styles.rackBarsNote}>{repeat ? 'Bars 3–4 are shown faded: they repeat bars 1–2.' : 'Bars 3–4 are their own.'}</span>
        {tab === 'drums' && (
          <label className={styles.rackSwing} title="Swing delays every second step. It is a drum feel: instruments and chops are not swung.">
            <span>Swing</span>
            <input
              className={styles.range}
              type="range"
              min={0}
              max={75}
              value={swing}
              aria-label="Drum swing"
              aria-valuetext={`${swing} percent`}
              // One drag of the slider is one undo step.
              onPointerDown={() => projectStore.getState().beginGesture()}
              onPointerUp={() => projectStore.getState().endGesture()}
              onPointerCancel={() => projectStore.getState().endGesture()}
              onChange={(e) => setSwing(+e.target.value)}
            />
            <span className={styles.swingValue}>{swing}%</span>
          </label>
        )}
      </div>
      <div className={`${styles.channel} ${styles.rackHead}`} aria-hidden="true">
        <span />
        <span />
        <span className={styles.volLabel}>Vol</span>
        <span />
        <span />
        <div className={styles.stepsScroll} data-steps-scroll onScroll={onScroll}>
          <div className={styles.steps} style={stepsGrid(cells)}>
            {Array.from({ length: cells * 4 }, (_, i) => {
              const beat = (i * g) / 4;
              const onBeat = Math.abs(beat - Math.round(beat)) < 1e-6;
              const barStart = i % cells === 0;
              return (
                <span key={i} className={styles.stepNum} data-step={i} data-bar={(i > 0 && barStart) || undefined} data-barstart={barStart || undefined}>
                  {barStart ? `Bar ${i / cells + 1}` : onBeat ? (Math.round(beat) % 4) + 1 : '·'}
                </span>
              );
            })}
          </div>
        </div>
      </div>
      {rows.map((i) => (
        <ChannelRow key={i} index={i} g={g} cells={cells} repeat={repeat} onScroll={onScroll} />
      ))}
      {rows.length > 0 && (
        <div className={`${styles.channel} ${styles.rackScrollRow}`}>
          <span />
          <span />
          <span />
          <span />
          <span />
          <div className={styles.stepsBar} data-steps-scroll onScroll={onScroll} aria-label="Scroll through the four bars" role="group">
            <div style={{ width: stepsGrid(cells).width, height: 1 }} />
          </div>
        </div>
      )}
      {tab === 'instruments' && instruments === 0 && (
        <div className={styles.rackEmpty}>No instruments yet. Add one, then draw notes and chords in its piano roll.</div>
      )}
      <div className={styles.rackFoot}>
        {tab === 'drums' ? (
          <button className={styles.addChannel} disabled={drums >= MAX_CHANNELS} title={drums >= MAX_CHANNELS ? 'The rack is full (7 channels)' : 'Add Clap, then Open hat'} onClick={addRackChannel}>
            + Add channel
          </button>
        ) : (
          <button className={styles.addChannel} disabled={instruments >= MAX_INSTRUMENTS} title={instruments >= MAX_INSTRUMENTS ? 'The rack is full (4 instruments)' : 'Add a piano; change its sound afterwards'} onClick={addInstrumentChannel}>
            + Add instrument
          </button>
        )}
        <span>
          {tab === 'instruments'
            ? 'Sound lists the instruments to choose from. The keyboard icon opens the piano roll, where you can stack notes into chords.'
            : rackView === 'velocity'
            ? 'Click or drag a step up and down to set how hard it hits.'
            : "Click steps to toggle. Right-click a light to solo. ··· renames or deletes a channel. Swap loads your own one-shot. The keyboard icon opens a channel's piano roll for pitch."}
        </span>
      </div>
    </section>
  );
}
