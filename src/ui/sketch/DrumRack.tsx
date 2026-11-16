import { memo, useEffect, useRef } from 'react';
import { addInstrumentChannel, addRackChannel, drumPress, nextInstrument, setChannelVolume, setRackVelocity, setVariation, swapChannelSound, toggleMute, togglePianoRoll, toggleRackStep } from '../../bridge/sketch';
import { onFrame } from '../../bridge/visualClock';
import { GROOVES, KITS, MAX_CHANNELS } from '../../model/grooves';
import { isPoly, MAX_INSTRUMENTS, noteName, rackView } from '../../model/patterns';
import { PATTERN_IDS } from '../../model/schema';
import { projectStore, useProject } from '../../store/projectStore';
import { uiStore, useUi } from '../../store/uiStore';
import { PianoRoll } from './PianoRoll';
import styles from './Sketch.module.css';

export const DRUM_KEY_LABELS = ['Z', 'X', 'C', 'V', 'B', 'N', 'M'];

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

const ChannelRow = memo(function ChannelRow({ index }: { index: number }) {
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
  const view = rackView(notes);
  const inst = isPoly(ch);
  const keyLabel = inst ? '' : DRUM_KEY_LABELS[index];
  return (
    <div className={styles.channelBlock}>
    <div className={styles.channel} ref={row}>
      <button
        className={styles.led}
        data-on={!ch.mute}
        aria-label={`${ch.name}: ${ch.mute ? 'muted' : 'on'}`}
        aria-pressed={!ch.mute}
        title="Mute"
        onClick={() => toggleMute(index)}
      />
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
      <Volume index={index} vol={ch.vol} name={ch.name} />
      {inst ? (
        <button className={styles.swap} aria-label={`${ch.name}: next instrument sound`} title="Switch to the next instrument sound" onClick={() => nextInstrument(index)}>
          Sound
        </button>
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
      <div className={styles.steps} data-muted={ch.mute} role="group" aria-label={`${ch.name} steps`}>
        {view.map((s, i) => {
          const on = s.vel > 0;
          if (velocityView) {
            // Click or drag up and down: how hard this step hits. An empty step gets a note.
            const set = (e: React.PointerEvent<HTMLButtonElement>): void => {
              const r = e.currentTarget.getBoundingClientRect();
              setRackVelocity(index, i, (1 - (e.clientY - r.top) / r.height) * 127);
            };
            return (
              <button
                key={i}
                className={`${styles.step} ${styles.stepVel}`}
                data-step={i}
                data-on="false"
                data-group={Math.floor(i / 4) % 2}
                role="slider"
                aria-label={`${ch.name} step ${i + 1} velocity`}
                aria-valuemin={0}
                aria-valuemax={127}
                aria-valuenow={s.vel}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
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
                  if (!d || (!on && d < 0)) return;
                  e.preventDefault();
                  setRackVelocity(index, i, (on ? s.vel : 92) + d);
                }}
              >
                <span className={styles.stepVelBar} style={{ height: `${(s.vel / 127) * 100}%` }} />
                {s.covered && <span className={styles.tail} />}
              </button>
            );
          }
          const label = on && s.pitch !== ch.root ? noteName(s.pitch!) : '';
          return (
            <button
              key={i}
              className={styles.step}
              data-step={i}
              data-on={on}
              data-group={Math.floor(i / 4) % 2}
              aria-label={`${ch.name} step ${i + 1}`}
              aria-pressed={on}
              style={on ? { background: `oklch(0.82 0.14 78 / ${(0.35 + (0.65 * s.vel) / 127).toFixed(2)})` } : undefined}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                toggleRackStep(index, i);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.repeat) toggleRackStep(index, i);
              }}
              // Right-click: remove the note on this step (never adds one).
              onContextMenu={(e) => {
                e.preventDefault();
                if (on) toggleRackStep(index, i);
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

  // The white ring on the current step, the lit step number, and the flash on channels that hit.
  // Drawing only: reads the engine's position and writes straight to the elements.
  useEffect(() => {
    let shown = -1;
    return onFrame((pos) => {
      const el = rack.current;
      if (!el) return;
      const cur = pos.transport === 'loop' ? Math.floor(pos.step) % 16 : -1;
      if (cur === shown) return;
      for (const old of el.querySelectorAll('[data-cur]')) old.removeAttribute('data-cur');
      if (cur >= 0) {
        for (const now of el.querySelectorAll(`[data-step="${cur}"]`)) now.setAttribute('data-cur', 'true');
        const p = projectStore.getState().project;
        p.channels.forEach((ch, i) => {
          if (!ch.mute && ch.patterns[p.variation].some((n) => Math.floor(n.step) === cur)) flashChannel(document, i);
        });
      }
      shown = cur;
    });
  }, []);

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
      <div className={`${styles.channel} ${styles.rackHead}`} aria-hidden="true">
        <span />
        <span />
        <span className={styles.volLabel}>Vol</span>
        <span />
        <span />
        <div className={styles.steps}>
          {Array.from({ length: 16 }, (_, i) => (
            <span key={i} className={styles.stepNum} data-step={i}>
              {i % 4 === 0 ? i / 4 + 1 : '·'}
            </span>
          ))}
        </div>
      </div>
      {rows.map((i) => (
        <ChannelRow key={i} index={i} />
      ))}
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
            ? 'Sound switches the instrument. The keyboard icon opens the piano roll, where you can stack notes into chords.'
            : rackView === 'velocity'
            ? 'Click or drag a step up and down to set how hard it hits.'
            : "Click steps to toggle, right-click to remove. Swap loads your own one-shot. The keyboard icon opens a channel's piano roll for pitch."}
        </span>
      </div>
    </section>
  );
}
