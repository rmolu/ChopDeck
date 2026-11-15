// Generates the small files in test-audio/ used for testing uploads.  Run: npm run test-audio
import { mkdirSync, writeFileSync } from 'node:fs';

const SR = 44100;

function wav(samples) {
  const out = Buffer.alloc(44 + samples.length * 2);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + samples.length * 2, 4);
  out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20); // PCM
  out.writeUInt16LE(1, 22); // mono
  out.writeUInt32LE(SR, 24);
  out.writeUInt32LE(SR * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((x, i) => out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x)) * 32767), 44 + i * 2));
  return out;
}

/** A drum-like thump on every beat, with a quieter tick on the off-beats. */
function beatTrack(bpm, seconds) {
  const out = new Float32Array(Math.round(seconds * SR));
  const beat = 60 / bpm;
  for (let b = 0; b * beat < seconds; b++) {
    const start = Math.round(b * beat * SR);
    for (let i = 0; i < SR * 0.25 && start + i < out.length; i++) {
      const t = i / SR;
      out[start + i] += Math.sin(2 * Math.PI * (55 + 90 * Math.exp(-t / 0.02)) * t) * Math.exp(-t / 0.07) * 0.85;
    }
    const off = Math.round((b + 0.5) * beat * SR);
    for (let i = 0; i < SR * 0.03 && off + i < out.length; i++) {
      out[off + i] += Math.sin(2 * Math.PI * 3000 * (i / SR)) * Math.exp(-i / SR / 0.006) * 0.25;
    }
  }
  return out;
}

mkdirSync('test-audio', { recursive: true });
writeFileSync('test-audio/click-120bpm.wav', wav(beatTrack(120, 30)));
writeFileSync('test-audio/click-93bpm.wav', wav(beatTrack(93, 30)));
// Looks like a WAV by name, but is not audio: must be refused with a clear message.
writeFileSync('test-audio/broken.wav', 'This is not really a WAV file.\n');
// A file type ChopDeck does not open at all.
writeFileSync('test-audio/not-audio.pdf', '%PDF-1.4\n% test file for ChopDeck: this is not audio\n');
console.log('Wrote test-audio/click-120bpm.wav, click-93bpm.wav, broken.wav, not-audio.pdf');
