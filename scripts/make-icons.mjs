// Draws ChopDeck's app icons (the amber tile with a dark diamond, as in the top bar) as PNG files.
// Run with: node scripts/make-icons.mjs
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const AMBER = [0xf6, 0xb8, 0x4d];
const DARK = [0x13, 0x15, 0x18];
const BG = [0x0c, 0x0d, 0x10];

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
};

/** size: pixels. tile: how much of the canvas the amber tile fills (maskable icons need a margin). */
function icon(size, tile, opaqueBackground) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const half = size / 2;
  const t = (size * tile) / 2; // half tile width
  const radius = t * 0.54; // 6 / 11, as the 22 px logo with 6 px corners
  const diamond = t * 0.52;
  const SS = 4; // 4x4 samples per pixel for smooth edges
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < size; x++) {
      let inTile = 0;
      let inDiamond = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const px = Math.abs(x + (sx + 0.5) / SS - half);
          const py = Math.abs(y + (sy + 0.5) / SS - half);
          const cx = Math.max(0, px - (t - radius));
          const cy = Math.max(0, py - (t - radius));
          if (px <= t && py <= t && cx * cx + cy * cy <= radius * radius) inTile++;
          if (px + py <= diamond) inDiamond++;
        }
      }
      const a = inTile / (SS * SS);
      const d = inDiamond / (SS * SS);
      const base = opaqueBackground ? BG : [0, 0, 0];
      const o = row + 1 + x * 4;
      for (let c = 0; c < 3; c++) {
        const tileColor = AMBER[c] * (1 - d) + DARK[c] * d;
        raw[o + c] = Math.round(opaqueBackground ? base[c] * (1 - a) + tileColor * a : tileColor);
      }
      raw[o + 3] = opaqueBackground ? 255 : Math.round(a * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

writeFileSync('public/icon-192.png', icon(192, 0.84, false));
writeFileSync('public/icon-512.png', icon(512, 0.84, false));
writeFileSync('public/icon-maskable-512.png', icon(512, 0.6, true));
writeFileSync('public/apple-touch-icon.png', icon(180, 0.78, true));
console.log('Icons written to public/');
