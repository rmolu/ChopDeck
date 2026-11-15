// WAV writer (and a small reader used by tests). PCM, 16- or 24-bit.

export function encodeWav(channels: Float32Array[], sampleRate: number, bitDepth: 16 | 24 = 24): Uint8Array {
  const numChannels = channels.length;
  const frames = numChannels ? channels[0].length : 0;
  const bytesPer = bitDepth / 8;
  const dataSize = frames * numChannels * bytesPer;
  const out = new Uint8Array(44 + dataSize);
  const view = new DataView(out.buffer);
  const text = (offset: number, s: string): void => {
    for (let i = 0; i < s.length; i++) out[offset + i] = s.charCodeAt(i);
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPer, true);
  view.setUint16(32, numChannels * bytesPer, true);
  view.setUint16(34, bitDepth, true);
  text(36, 'data');
  view.setUint32(40, dataSize, true);

  const max = bitDepth === 16 ? 32767 : 8388607;
  let p = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const x = Math.max(-1, Math.min(1, channels[c][i]));
      const v = Math.round(x * max);
      if (bitDepth === 16) {
        view.setInt16(p, v, true);
      } else {
        out[p] = v & 0xff;
        out[p + 1] = (v >> 8) & 0xff;
        out[p + 2] = (v >> 16) & 0xff;
      }
      p += bytesPer;
    }
  }
  return out;
}

export interface ParsedWav {
  sampleRate: number;
  bitDepth: number;
  channels: Float32Array[];
}

export function parseWav(bytes: Uint8Array): ParsedWav {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number): string => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE' || tag(12) !== 'fmt ' || tag(36) !== 'data') {
    throw new Error('Not a WAV file this reader understands');
  }
  const numChannels = view.getUint16(22, true);
  const sampleRate = view.getUint32(24, true);
  const bitDepth = view.getUint16(34, true);
  const bytesPer = bitDepth / 8;
  const frames = view.getUint32(40, true) / (numChannels * bytesPer);
  const max = bitDepth === 16 ? 32767 : 8388607;
  const channels = Array.from({ length: numChannels }, () => new Float32Array(frames));
  let p = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < numChannels; c++) {
      let v: number;
      if (bitDepth === 16) {
        v = view.getInt16(p, true);
      } else {
        v = bytes[p] | (bytes[p + 1] << 8) | (bytes[p + 2] << 16);
        if (v & 0x800000) v -= 0x1000000;
      }
      channels[c][i] = v / max;
      p += bytesPer;
    }
  }
  return { sampleRate, bitDepth, channels };
}
