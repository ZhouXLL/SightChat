// Generates the extension PNG icons without any image dependency.
// Run: npm run icons
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'public', 'icons');
mkdirSync(outDir, { recursive: true });

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function pointInTriangle(px, py, a, b, c) {
  const d1 = (px - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (py - b[1]);
  const d2 = (px - c[0]) * (b[1] - c[1]) - (b[0] - c[0]) * (py - c[1]);
  const d3 = (px - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (py - a[1]);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

function sample(x, y, size) {
  const u = x / size;
  const v = y / size;
  const radius = 0.22;
  const dx = Math.min(u, 1 - u);
  const dy = Math.min(v, 1 - v);
  // rounded-rect mask
  if (dx < radius && dy < radius) {
    const ox = radius - dx;
    const oy = radius - dy;
    if (ox * ox + oy * oy > radius * radius) return [0, 0, 0, 0];
  }
  const t = (u + v) / 2;
  let r = 99 + (139 - 99) * t;
  let g = 102 + (92 - 102) * t;
  let b = 241 + (246 - 241) * t;

  const cx = 0.5;
  const cy = 0.46;
  const br = 0.3;
  const inBubble = Math.hypot(u - cx, v - cy) <= br;
  const inTail = pointInTriangle(u, v, [0.36, 0.64], [0.62, 0.66], [0.32, 0.88]);
  if (inBubble || inTail) {
    r = 255;
    g = 255;
    b = 255;
    const dots = [0.38, 0.5, 0.62];
    for (const d of dots) {
      if (Math.hypot(u - d, v - 0.46) <= 0.048) {
        r = 99;
        g = 102;
        b = 241;
      }
    }
  }
  return [r, g, b, 255];
}

function drawIcon(size) {
  const ss = 3;
  const big = size * ss;
  const acc = new Float64Array(size * size * 4);
  for (let y = 0; y < big; y++) {
    for (let x = 0; x < big; x++) {
      const [r, g, b, a] = sample((x + 0.5) / big, (y + 0.5) / big, 1);
      const idx = ((y / ss) | 0) * size * 4 + ((x / ss) | 0) * 4;
      const w = a / 255;
      acc[idx] += r * w;
      acc[idx + 1] += g * w;
      acc[idx + 2] += b * w;
      acc[idx + 3] += a;
    }
  }
  const per = ss * ss;
  const out = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const a = acc[i * 4 + 3] / per;
    const w = a / 255;
    out[i * 4] = w > 0 ? Math.round(acc[i * 4] / per / w) : 0;
    out[i * 4 + 1] = w > 0 ? Math.round(acc[i * 4 + 1] / per / w) : 0;
    out[i * 4 + 2] = w > 0 ? Math.round(acc[i * 4 + 2] / per / w) : 0;
    out[i * 4 + 3] = Math.round(a);
  }
  return encodePng(size, size, out);
}

for (const size of [16, 32, 48, 128]) {
  const file = resolve(outDir, `icon${size}.png`);
  writeFileSync(file, drawIcon(size));
  console.log(`[icons] ${file}`);
}
