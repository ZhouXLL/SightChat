/**
 * Bilibili WBI request signing (`w_rid` + `wts`).
 *
 * Web player endpoints such as `/x/player/wbi/v2` expect a signature derived
 * from the rotating keys published by `/x/web-interface/nav`. Unsigned calls
 * still work most of the time, but when Bilibili enforces risk control (or the
 * unsigned endpoint hands out subtitle URLs without a valid signature) the
 * result can be empty or even a subtitle file that belongs to another video.
 * Signing the request keeps us on the same code path as the official player.
 *
 * Algorithm reference: bilibili-API-collect `docs/misc/sign/wbi.md`.
 */

const MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39,
  12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63,
  57, 62, 11, 36, 20, 34, 44, 52,
];

/** The file name (without `.png`) of a `wbi_img.img_url` / `sub_url` is the key. */
export function extractWbiKeyFromUrl(url: string): string {
  const name = url.split('/').pop()?.split('?')[0] ?? '';
  return name.replace(/\.png$/i, '');
}

/** Reorder `img_key + sub_key` with the official table and keep the first 32 chars. */
export function genMixinKey(imgKey: string, subKey: string): string {
  const raw = imgKey + subKey;
  let out = '';
  for (const idx of MIXIN_KEY_ENC_TAB) {
    if (idx < raw.length) out += raw[idx];
    if (out.length >= 32) break;
  }
  return out;
}

/** Build a signed query string: params + `wts` + sorted encoding + `w_rid`. */
export function signWbiQuery(params: Record<string, string>, mixinKey: string, wts: number): string {
  const withWts: Record<string, string> = { ...params, wts: String(wts) };
  const query = Object.keys(withWts)
    .sort()
    .map((key) => {
      const value = withWts[key].replace(/[!'()*]/g, '');
      return `${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
    })
    .join('&');
  return `${query}&w_rid=${md5Hex(query + mixinKey)}`;
}

/* ------------------------------- MD5 ------------------------------------ */

const MD5_SHIFTS = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9,
  14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15,
  21, 6, 10, 15, 21,
];

const MD5_K = (() => {
  const table = new Uint32Array(64);
  for (let i = 0; i < 64; i++) {
    table[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0;
  }
  return table;
})();

function rotl(value: number, shift: number): number {
  return ((value << shift) | (value >>> (32 - shift))) >>> 0;
}

function md5Bytes(message: Uint8Array): string {
  const bitLen = message.length * 8;
  const total = (((message.length + 8) >> 6) + 1) << 6;
  const padded = new Uint8Array(total);
  padded.set(message);
  padded[message.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(total - 8, bitLen >>> 0, true);
  view.setUint32(total - 4, Math.floor(bitLen / 4294967296), true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  const words = new Uint32Array(16);
  for (let chunk = 0; chunk < total; chunk += 64) {
    for (let i = 0; i < 16; i++) words[i] = view.getUint32(chunk + i * 4, true);
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let i = 0; i < 64; i++) {
      let f: number;
      let g: number;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }
      const sum = (a + f + MD5_K[i] + words[g]) >>> 0;
      const next = (b + rotl(sum, MD5_SHIFTS[i])) >>> 0;
      a = d;
      d = c;
      c = b;
      b = next;
    }
    a0 = (a0 + a) >>> 0;
    b0 = (b0 + b) >>> 0;
    c0 = (c0 + c) >>> 0;
    d0 = (d0 + d) >>> 0;
  }
  const little = (value: number): string => {
    const bytes = [value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff];
    return bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
  };
  return little(a0) + little(b0) + little(c0) + little(d0);
}

/** Hex MD5 of a UTF-8 string (Web Crypto has no MD5, so WBI needs a local one). */
export function md5Hex(text: string): string {
  return md5Bytes(new TextEncoder().encode(text));
}
