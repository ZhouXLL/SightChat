// Generates the extension PNG icons from the app logo without any image dependency.
// Source artwork: scripts/assets/icon-source.png (1254x1254: white rounded tile with
// the purple overlapping-leaf mark, on a pale lavender canvas).
// Run: npm run icons
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const srcFile = resolve(root, 'scripts', 'assets', 'icon-source.png');
const outDir = resolve(root, 'public', 'icons');
mkdirSync(outDir, { recursive: true });

/** Crop window inside the 1254x1254 source: the white tile, measured from the artwork. */
const TILE = { cx: 626, cy: 624.5, size: 814, radius: 0.245 };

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

/** Minimal 8-bit RGB/RGBA, non-interlaced PNG decoder built on zlib. */
function decodePng(buf) {
  let off = 8;
  let width = 0;
  let height = 0;
  let colorType = 0;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    off += 12 + len;
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (data[8] !== 8 || data[12] !== 0) throw new Error('unsupported PNG (need 8-bit, non-interlaced)');
      colorType = data[9];
      if (colorType !== 2 && colorType !== 6) throw new Error(`unsupported PNG color type ${colorType}`);
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }
  const bpp = colorType === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const out = Buffer.alloc(width * height * bpp);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = Buffer.alloc(stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let v = line[x];
      if (filter === 1) v = (v + a) & 255;
      else if (filter === 2) v = (v + b) & 255;
      else if (filter === 3) v = (v + ((a + b) >> 1)) & 255;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      } else if (filter !== 0) {
        throw new Error(`bad PNG filter ${filter}`);
      }
      cur[x] = v;
    }
    cur.copy(out, y * stride);
    prev = cur;
  }
  return { width, height, bpp, data: out };
}

const src = decodePng(readFileSync(srcFile));

/** Bilinear RGB sample at a source pixel coordinate (pixel centers at +0.5). */
function sampleRgb(sx, sy, acc) {
  const x = Math.min(Math.max(sx - 0.5, 0), src.width - 1);
  const y = Math.min(Math.max(sy - 0.5, 0), src.height - 1);
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(x0 + 1, src.width - 1);
  const y1 = Math.min(y0 + 1, src.height - 1);
  const fx = x - x0;
  const fy = y - y0;
  const p = (px, py, ch) => src.data[(py * src.width + px) * src.bpp + ch];
  for (let ch = 0; ch < 3; ch++) {
    const top = p(x0, y0, ch) * (1 - fx) + p(x1, y0, ch) * fx;
    const bot = p(x0, y1, ch) * (1 - fx) + p(x1, y1, ch) * fx;
    acc[ch] += top * (1 - fy) + bot * fy;
  }
}

/** Signed distance to the tile's rounded square in normalised [0,1] coordinates. */
function roundedRectDistance(u, v, r) {
  const qx = Math.abs(u - 0.5) - (0.5 - r);
  const qy = Math.abs(v - 0.5) - (0.5 - r);
  return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - r;
}

function drawIcon(size) {
  const out = Buffer.alloc(size * size * 4);
  const K = 8; // supersampling grid per output pixel (anti-aliases the rounded corners)
  const total = K * K;
  const left = TILE.cx - TILE.size / 2;
  const top = TILE.cy - TILE.size / 2;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const acc = [0, 0, 0];
      let hits = 0;
      for (let j = 0; j < K; j++) {
        for (let i = 0; i < K; i++) {
          const u = (px + (i + 0.5) / K) / size;
          const v = (py + (j + 0.5) / K) / size;
          if (roundedRectDistance(u, v, TILE.radius) > 0) continue;
          sampleRgb(left + u * TILE.size, top + v * TILE.size, acc);
          hits++;
        }
      }
      const o = (py * size + px) * 4;
      if (hits > 0) {
        out[o] = Math.round(acc[0] / hits);
        out[o + 1] = Math.round(acc[1] / hits);
        out[o + 2] = Math.round(acc[2] / hits);
        out[o + 3] = Math.round((hits / total) * 255);
      }
    }
  }
  return encodePng(size, size, out);
}

for (const size of [16, 32, 48, 128]) {
  const file = resolve(outDir, `icon${size}.png`);
  writeFileSync(file, drawIcon(size));
  console.log(`[icons] ${file}`);
}
