import { formatTimestamp, parseTimestamp } from '../shared/time';
import { extractWbiKeyFromUrl, genMixinKey, signWbiQuery } from '../shared/wbi';

export interface CaptionCue {
  start: number;
  text: string;
  /** Optional cue end time in seconds (Bilibili subtitle JSON carries `to`). */
  end?: number;
}

export interface CaptionTrack {
  label: string;
  lang: string;
  url: string;
}

export type CaptionSource = 'youtube' | 'bilibili' | 'ted' | 'webvtt' | 'none';

export interface VideoCaptureResult {
  title: string;
  url: string;
  durationSec: number;
  videoIndex: number;
  cues: CaptionCue[];
  source: CaptionSource;
  error?: string;
}

export const CAPTION_MAX_CHARS = 60000;

export function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(?:39|x27);/gi, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n) || 32))
    .trim();
}

/** YouTube timedtext XML: `<text start="12.34" dur="2.1">hello</text>`. */
export function parseYoutubeCaptionXml(raw: string): CaptionCue[] {
  const out: CaptionCue[] = [];
  const re = /<text\b([^>]*)>([\s\S]*?)<\/text>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    const start = Number(/start="([\d.]+)"/.exec(m[1])?.[1] ?? 0);
    const text = decodeXmlEntities(m[2]).replace(/\s+/g, ' ');
    if (text) out.push({ start: Number.isFinite(start) ? start : 0, text });
  }
  return out;
}

/** YouTube timedtext JSON3 format. */
export function parseYoutubeCaptionJson3(raw: string): CaptionCue[] {
  const out: CaptionCue[] = [];
  try {
    const data = JSON.parse(raw) as { events?: unknown };
    if (!Array.isArray(data.events)) return out;
    for (const ev of data.events) {
      if (!ev || typeof ev !== 'object') continue;
      const e = ev as { tStartMs?: unknown; segs?: unknown };
      const start = Number(e.tStartMs ?? 0) / 1000;
      if (!Array.isArray(e.segs)) continue;
      const text = decodeXmlEntities(
        e.segs
          .map((s: unknown) => {
            if (s && typeof s === 'object' && typeof (s as { utf8?: unknown }).utf8 === 'string') {
              return (s as { utf8: string }).utf8;
            }
            return '';
          })
          .join(''),
      ).replace(/\s+/g, ' ');
      if (text) out.push({ start: Number.isFinite(start) ? start : 0, text });
    }
  } catch {
    /* malformed JSON3 */
  }
  return out;
}

/** Parse WebVTT cues, including `MM:SS.mmm` and `HH:MM:SS.mmm` timestamps. */
export function parseWebVtt(raw: string): CaptionCue[] {
  const out: CaptionCue[] = [];
  const lines = raw.replace(/\r\n?/g, '\n').split('\n');
  let pendingStart: number | null = null;
  let buffer: string[] = [];
  const flush = (): void => {
    if (pendingStart !== null) {
      const text = decodeXmlEntities(buffer.join(' ')).replace(/\s+/g, ' ');
      if (text) out.push({ start: pendingStart, text });
    }
    pendingStart = null;
    buffer = [];
  };
  for (const line of lines) {
    const trimmed = line.trim();
    const stamp = /^((?:\d{1,2}:)?\d{1,2}:\d{2}(?:\.\d+)?)\s*-->\s*/.exec(trimmed);
    if (stamp) {
      flush();
      pendingStart = parseTimestamp(stamp[1]);
      continue;
    }
    if (!trimmed) {
      if (buffer.length) flush();
      continue;
    }
    if (pendingStart === null) continue;
    if (/^(WEBVTT|NOTE|STYLE|REGION)\b/.test(trimmed)) continue;
    buffer.push(trimmed);
  }
  flush();
  return out;
}

/** Parse Bilibili subtitle JSON: `{ body: [{ from, to, content }] }`, times in seconds. */
export function parseBilibiliSubtitleJson(raw: string): CaptionCue[] {
  const out: CaptionCue[] = [];
  try {
    const data = JSON.parse(raw) as { body?: unknown };
    if (!Array.isArray(data.body)) return out;
    for (const item of data.body) {
      if (!item || typeof item !== 'object') continue;
      const it = item as { from?: unknown; to?: unknown; content?: unknown };
      const start = Number(it.from);
      const end = Number(it.to);
      const content = typeof it.content === 'string' ? it.content.replace(/\s+/g, ' ').trim() : '';
      if (!content || !Number.isFinite(start) || start < 0) continue;
      const cue: CaptionCue = { start, text: content };
      if (Number.isFinite(end) && end > start) cue.end = end;
      out.push(cue);
    }
  } catch {
    /* malformed subtitle JSON */
  }
  return out;
}

/** Parse any of the three caption formats by sniffing the payload. */
export function parseCaptions(raw: string): CaptionCue[] {
  const head = raw.trimStart().slice(0, 200);
  if (head.startsWith('WEBVTT')) return parseWebVtt(raw);
  if (head.startsWith('{')) return parseYoutubeCaptionJson3(raw);
  return parseYoutubeCaptionXml(raw);
}

/** Format cues into timestamped transcript lines for the summarizer. */
export function formatTranscript(
  cues: CaptionCue[],
  maxChars = CAPTION_MAX_CHARS,
): { text: string; truncated: boolean } {
  const lines: string[] = [];
  let prev = '';
  let total = 0;
  let truncated = false;
  for (const cue of cues) {
    const clean = cue.text.replace(/\s+/g, ' ').trim();
    if (!clean || clean === prev) continue;
    prev = clean;
    const line = `[${formatTimestamp(cue.start)}] ${clean}`;
    if (total + line.length + 1 > maxChars) {
      truncated = true;
      break;
    }
    lines.push(line);
    total += line.length + 1;
  }
  const text = lines.join('\n') + (truncated ? '\n…（字幕过长，已截断）…' : '');
  return { text, truncated };
}

/** Extract a balanced JSON object literal following a marker in inline scripts. */
export function extractJsonObjectAfter(raw: string, marker: string): unknown | null {
  const pos = raw.indexOf(marker);
  if (pos < 0) return null;
  const start = raw.indexOf('{', pos + marker.length);
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let escaped = false;
  for (let i = start; i < raw.length; i++) {
    const ch = raw[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(raw.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

interface YoutubePlayerResponse {
  videoDetails?: { title?: string; lengthSeconds?: string };
  captions?: {
    playerCaptionsTracklistRenderer?: {
      captionTracks?: Array<{ baseUrl?: string; languageCode?: string; name?: { simpleText?: string } }>;
    };
  };
}

export function pickPreferredTrack(tracks: CaptionTrack[]): CaptionTrack[] {
  const score = (lang: string): number => {
    const l = lang.toLowerCase();
    if (l.startsWith('zh-hans') || l === 'zh-cn' || l === 'zh') return 0;
    if (l.startsWith('zh')) return 1;
    if (l.startsWith('en')) return 2;
    return 3;
  };
  return [...tracks].sort((a, b) => score(a.lang) - score(b.lang));
}

export function extractYoutubeTracks(doc: Document): {
  tracks: CaptionTrack[];
  durationSec: number;
  title: string;
} {
  const scripts = Array.from(doc.querySelectorAll('script'));
  for (const script of scripts) {
    const text = script.textContent ?? '';
    if (!text.includes('captionTracks')) continue;
    const parsed = extractJsonObjectAfter(text, 'ytInitialPlayerResponse') as YoutubePlayerResponse | null;
    const list = parsed?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
    if (!Array.isArray(list)) continue;
    const tracks: CaptionTrack[] = list
      .filter((t) => typeof t.baseUrl === 'string' && t.baseUrl.length > 0)
      .map((t) => ({
        label: t.name?.simpleText || t.languageCode || '字幕',
        lang: t.languageCode || '',
        url: t.baseUrl as string,
      }));
    if (tracks.length === 0) continue;
    return {
      tracks: pickPreferredTrack(tracks),
      durationSec: Number(parsed?.videoDetails?.lengthSeconds ?? 0) || 0,
      title: parsed?.videoDetails?.title || '',
    };
  }
  return { tracks: [], durationSec: 0, title: '' };
}

/* ------------------------------ Bilibili ------------------------------ */

export interface BilibiliStateInfo {
  bvid: string;
  aid: string;
  cid: string;
  title: string;
  durationSec: number;
  tracks: CaptionTrack[];
}

interface BilibiliRawState {
  bvid?: unknown;
  aid?: unknown;
  cid?: unknown;
  p?: unknown;
  videoData?: {
    bvid?: unknown;
    aid?: unknown;
    cid?: unknown;
    title?: unknown;
    duration?: unknown;
    pages?: Array<{ cid?: unknown; page?: unknown }>;
    subtitle?: { list?: unknown };
  };
}

interface BilibiliPlayerResponse {
  code?: unknown;
  message?: unknown;
  data?: {
    need_login_subtitle?: unknown;
    subtitle?: { subtitles?: unknown };
  };
}

export function isBilibiliHost(hostname: string): boolean {
  return /(^|\.)bilibili\.com$/i.test(hostname);
}

function asId(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

/** Bilibili returns protocol-relative CDN URLs such as `//aisubtitle.hdslb.com/...`. */
export function normalizeBilibiliSubtitleUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const s = raw.trim();
  if (!s) return '';
  if (s.startsWith('//')) return `https:${s}`;
  if (s.startsWith('http://')) return `https://${s.slice('http://'.length)}`;
  return s.startsWith('https://') ? s : '';
}

function toBilibiliTrack(raw: unknown): CaptionTrack | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { lan?: unknown; lan_doc?: unknown; subtitle_url?: unknown };
  const url = normalizeBilibiliSubtitleUrl(r.subtitle_url);
  if (!url) return null;
  const lang = typeof r.lan === 'string' ? r.lan.trim() : '';
  const label = (typeof r.lan_doc === 'string' && r.lan_doc.trim()) || lang || '字幕';
  return { label, lang, url };
}

/** Manual Chinese CC first, then AI Chinese, other Chinese, English, everything else. */
export function pickPreferredBilibiliTracks(tracks: CaptionTrack[]): CaptionTrack[] {
  const score = (lang: string): number => {
    const l = lang.toLowerCase();
    if (l === 'zh-hans' || l === 'zh-cn' || l === 'zh') return 0;
    if (l.startsWith('ai-zh')) return 1;
    if (l.startsWith('zh')) return 2;
    if (l.startsWith('en') || l.startsWith('ai-en')) return 3;
    return 4;
  };
  return [...tracks].sort((a, b) => score(a.lang) - score(b.lang));
}

/**
 * Read `window.__INITIAL_STATE__` from an inline script. It carries the current
 * part's cid (multi-part videos keep every cid in `videoData.pages`) and, on
 * some pages while logged in, a ready list of caption tracks.
 */
export function parseBilibiliInitialState(scriptText: string, pageNo?: number): BilibiliStateInfo | null {
  if (!scriptText.includes('__INITIAL_STATE__')) return null;
  // Live pages keep the state in JS memory, so it is usually only found in the
  // server HTML. Other inline scripts may mention the name without assigning
  // it (e.g. `window.__INITIAL_STATE__ && ...`); try every assignment.
  const marker = '__INITIAL_STATE__=';
  let from = 0;
  while (from < scriptText.length) {
    const at = scriptText.indexOf(marker, from);
    if (at < 0) break;
    from = at + marker.length;
    const parsed = extractJsonObjectAfter(scriptText.slice(at), marker) as BilibiliRawState | null;
    const vd = parsed?.videoData;
    if (!parsed || !vd || typeof vd !== 'object') continue;
    const bvid = asId(parsed.bvid) || asId(vd.bvid);
    const aid = asId(parsed.aid) || asId(vd.aid);
    const pages = Array.isArray(vd.pages) ? vd.pages : [];
    const wantedPage = pageNo && pageNo > 0 ? pageNo : Number(parsed.p) > 0 ? Number(parsed.p) : 1;
    const pageCid = pages.find((pg) => pg && Number(pg.page) === wantedPage)?.cid;
    const cid = asId(pageCid) || asId(parsed.cid) || asId(vd.cid);
    if ((!bvid && !aid) || !cid) continue;
    const rawList = vd.subtitle?.list;
    const tracks = Array.isArray(rawList)
      ? pickPreferredBilibiliTracks(rawList.map(toBilibiliTrack).filter((t): t is CaptionTrack => t !== null))
      : [];
    return {
      bvid,
      aid,
      cid,
      title: typeof vd.title === 'string' ? vd.title.trim() : '',
      durationSec: Number(vd.duration) || 0,
      tracks,
    };
  }
  return null;
}

export function extractBilibiliState(doc: Document, pageNo?: number): BilibiliStateInfo | null {
  for (const script of Array.from(doc.querySelectorAll('script'))) {
    const text = script.textContent ?? '';
    if (!text.includes('__INITIAL_STATE__')) continue;
    const state = parseBilibiliInitialState(text, pageNo);
    if (state) return state;
  }
  return null;
}

interface BilibiliTrackLookup {
  tracks: CaptionTrack[];
  needLogin: boolean;
  error: string;
}

interface BilibiliNavResponse {
  code?: unknown;
  data?: { wbi_img?: { img_url?: unknown; sub_url?: unknown } };
}

let bilibiliMixinKey: { key: string; at: number } | null = null;
const BILIBILI_WBI_TTL_MS = 30 * 60 * 1000;

/** Exposed for tests so the cached rotating WBI key never leaks between cases. */
export function clearBilibiliWbiCache(): void {
  bilibiliMixinKey = null;
}

/**
 * Fetch and cache the rotating WBI key pair from `/x/web-interface/nav`.
 * The endpoint answers even when logged out (`code: -101`) but still returns
 * `data.wbi_img`; failures simply downgrade to unsigned requests.
 */
async function getBilibiliMixinKey(): Promise<string> {
  if (bilibiliMixinKey && Date.now() - bilibiliMixinKey.at < BILIBILI_WBI_TTL_MS) {
    return bilibiliMixinKey.key;
  }
  try {
    const res = await fetch('https://api.bilibili.com/x/web-interface/nav', { credentials: 'include' });
    if (!res.ok) return '';
    const json = (await res.json()) as BilibiliNavResponse;
    const img = typeof json?.data?.wbi_img?.img_url === 'string' ? json.data.wbi_img.img_url : '';
    const sub = typeof json?.data?.wbi_img?.sub_url === 'string' ? json.data.wbi_img.sub_url : '';
    const key = genMixinKey(extractWbiKeyFromUrl(img), extractWbiKeyFromUrl(sub));
    if (key.length < 32) return '';
    bilibiliMixinKey = { key, at: Date.now() };
    return key;
  } catch {
    return '';
  }
}

async function fetchBilibiliTracks(info: {
  bvid: string;
  aid: string;
  cid: string;
}): Promise<BilibiliTrackLookup> {
  const params: Record<string, string> = {};
  if (info.bvid) params.bvid = info.bvid;
  else if (info.aid) params.aid = info.aid;
  params.cid = info.cid;
  const unsigned = new URLSearchParams(params).toString();
  const mixin = await getBilibiliMixinKey();
  const signed = mixin ? signWbiQuery(params, mixin, Math.floor(Date.now() / 1000)) : '';
  // The signed WBI endpoint comes first: the legacy unsigned `/x/player/v2`
  // can hand out subtitle URLs without a valid signature, and those have been
  // observed to serve a subtitle file that belongs to a different video.
  const urls = [
    ...(signed ? [`https://api.bilibili.com/x/player/wbi/v2?${signed}`] : []),
    `https://api.bilibili.com/x/player/wbi/v2?${unsigned}`,
    `https://api.bilibili.com/x/player/v2?${unsigned}`,
  ];
  let needLogin = false;
  let error = '';
  for (const url of urls) {
    try {
      // Cookies carry the Bilibili login state that unlocks AI caption tracks.
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) {
        error = `HTTP ${res.status}`;
        continue;
      }
      const json = (await res.json()) as BilibiliPlayerResponse & {
        data?: { v_voucher?: unknown };
      };
      if (!json || json.code !== 0) {
        error =
          json && json.code === -352
            ? '触发 B 站风控（-352）'
            : `接口返回 ${String(json?.code ?? '未知')}${typeof json?.message === 'string' && json.message ? `：${json.message}` : ''}`;
        continue;
      }
      // Risk control may answer HTTP 200 with a voucher instead of subtitle data.
      if (json.data && typeof json.data.v_voucher === 'string' && !json.data.subtitle) {
        error = '触发 B 站风控';
        continue;
      }
      needLogin = Boolean(json.data?.need_login_subtitle);
      const list = json.data?.subtitle?.subtitles;
      const tracks = Array.isArray(list)
        ? pickPreferredBilibiliTracks(list.map(toBilibiliTrack).filter((t): t is CaptionTrack => t !== null))
        : [];
      return { tracks, needLogin, error: '' };
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
  }
  return { tracks: [], needLogin, error };
}

/* --------------------- subtitle belong-to-this-video guard --------------------- */

export interface BilibiliCueAssessment {
  plausible: boolean;
  lastEnd: number;
  coverage: number;
  titleScore: number;
}

/**
 * Count distinctive tokens of the title that literally appear in the
 * transcript: latin/digit words and CJK character bigrams. Used only to spot
 * transcripts that share nothing with the title, never to reject a transcript
 * on its own.
 */
export function bilibiliTitleScore(title: string, text: string): number {
  const t = title.toLowerCase();
  const body = text.toLowerCase();
  const hits = new Set<string>();
  for (const m of t.matchAll(/[a-z0-9]{2,}/g)) {
    if (body.includes(m[0])) hits.add(`w:${m[0]}`);
  }
  for (const m of t.matchAll(/[\u4e00-\u9fff]{2,}/g)) {
    const run = m[0];
    for (let i = 0; i + 1 < run.length; i++) {
      const bigram = run.slice(i, i + 2);
      if (body.includes(bigram)) hits.add(`c:${bigram}`);
    }
  }
  return hits.size;
}

/**
 * Bilibili's player API occasionally returns a `subtitle_url` that points to a
 * subtitle file of a completely different video ("串台"). A cue that ends far
 * past the video duration, a transcript that barely covers a long video, or a
 * transcript sharing zero words with the title while covering less than 70% of
 * the runtime is treated as suspicious and never sent to the model as-is.
 */
export function assessBilibiliCues(
  cues: CaptionCue[],
  durationSec: number,
  title: string,
): BilibiliCueAssessment {
  const lastEnd = cues.reduce((max, c) => Math.max(max, c.end ?? c.start), 0);
  const coverage = durationSec > 0 ? lastEnd / durationSec : 0;
  const titleScore = bilibiliTitleScore(title, cues.map((c) => c.text).join('\n'));
  let plausible = true;
  if (durationSec > 0) {
    if (lastEnd > durationSec * 1.2 + 10) plausible = false;
    else if (lastEnd < durationSec * 0.25 && durationSec >= 60) plausible = false;
    else if (titleScore === 0 && coverage < 0.7) plausible = false;
  }
  return { plausible, lastEnd, coverage, titleScore };
}

async function fetchBilibiliCues(tracks: CaptionTrack[]): Promise<CaptionCue[]> {
  for (const track of tracks.slice(0, 3)) {
    try {
      // The CDN files are public signed URLs and must not be requested with
      // cookies: their CORS header is a wildcard, which rejects credentialed fetches.
      const res = await fetch(track.url, { credentials: 'omit' });
      if (!res.ok) continue;
      const cues = parseBilibiliSubtitleJson(await res.text());
      if (cues.length > 0) return cues;
    } catch {
      /* try next track */
    }
  }
  return [];
}

async function fetchBilibiliStateFromHtml(url: string, pageNo?: number): Promise<BilibiliStateInfo | null> {
  try {
    // Same-origin fetch of the current URL carries the login cookies; the
    // server-rendered HTML contains the full __INITIAL_STATE__ even when the
    // live page only keeps it in JS memory.
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) return null;
    return parseBilibiliInitialState(await res.text(), pageNo);
  } catch {
    return null;
  }
}

const BILIBILI_MAX_ATTEMPTS = 4;

async function extractBilibiliVideo(
  doc: Document,
  loc: Location,
  base: { title: string; url: string; durationSec: number; videoIndex: number },
): Promise<VideoCaptureResult | null> {
  const pParam = Number(new URLSearchParams(loc.search).get('p'));
  const pageNo = Number.isFinite(pParam) && pParam > 0 ? pParam : undefined;
  const info = extractBilibiliState(doc, pageNo) ?? (await fetchBilibiliStateFromHtml(loc.href, pageNo));
  if (!info) return null;
  const title = info.title || base.title;
  const durationSec = base.durationSec || info.durationSec;
  const lookup = await fetchBilibiliTracks(info);
  let tracks = lookup.tracks;
  const needLogin = lookup.needLogin;
  const apiError = lookup.error;
  // Server-rendered state sometimes ships ready track URLs; use them only when
  // the player API gave us nothing and login is not the blocker.
  if (tracks.length === 0 && info.tracks.length > 0 && !needLogin) tracks = info.tracks;
  if (tracks.length === 0) {
    let error: string;
    if (needLogin) {
      error = 'B 站字幕需要登录后读取：请先在这个浏览器登录 B 站账号，再点一次视频总结';
    } else if (apiError) {
      error = `读取 B 站字幕列表失败（${apiError}），请稍后重试`;
    } else {
      error = '当前视频没有可用的 B 站字幕（CC 字幕或 AI 字幕），无法总结';
    }
    return { ...base, title, durationSec, cues: [], source: 'none', error };
  }
  let sawCues = false;
  for (let attempt = 0; attempt < BILIBILI_MAX_ATTEMPTS; attempt++) {
    if (attempt > 0) {
      // Each player API call hands out a fresh signed subtitle URL; a subtitle
      // that failed the content check gets another chance against a new URL.
      const again = await fetchBilibiliTracks(info);
      tracks = again.tracks;
    }
    if (tracks.length === 0) continue;
    const cues = await fetchBilibiliCues(tracks);
    if (cues.length === 0) continue;
    sawCues = true;
    if (assessBilibiliCues(cues, durationSec, title).plausible) {
      return { ...base, title, durationSec, cues, source: 'bilibili' };
    }
  }
  return {
    ...base,
    title,
    durationSec,
    cues: [],
    source: 'none',
    error: sawCues
      ? 'B 站返回的字幕与本视频不匹配（B 站字幕接口偶发「串台」），已取消本次总结，请稍后重试'
      : '下载 B 站字幕内容失败，请稍后重试',
  };
}

/* -------------------------------- TED -------------------------------- */

export function isTedHost(hostname: string): boolean {
  return /(^|\.)ted\.com$/i.test(hostname);
}

const TED_METADATA_RE = /https:\/\/hls\.ted\.com\/project_masters\/\d+\/metadata\.json(?:\?[^"'\s\\<>]*)?/i;
const TED_MANIFEST_RE = /https:\/\/hls\.ted\.com\/project_masters\/\d+\/manifest\.m3u8(?:\?[^"'\s\\<>]*)?/i;

/**
 * TED pages embed the HLS metadata URL of the current talk (in the Next.js
 * payload). `metadata.json` lists every subtitle track; if only the manifest
 * URL is around, its sibling metadata URL is derived from it.
 */
export function parseTedMetadataUrl(raw: string): string {
  const text = raw.replace(/\\\//g, '/').replace(/\\u0026/gi, '&');
  const meta = TED_METADATA_RE.exec(text);
  if (meta) return meta[0];
  const manifest = TED_MANIFEST_RE.exec(text);
  if (manifest) return manifest[0].replace('/manifest.m3u8', '/metadata.json');
  return '';
}

export function extractTedMetadataUrl(doc: Document): string {
  for (const script of Array.from(doc.querySelectorAll('script'))) {
    const url = parseTedMetadataUrl(script.textContent ?? '');
    if (url) return url;
  }
  // The talk player also loads the manifest, so the resource timing buffer
  // usually knows the current master even when scripts were rewritten.
  try {
    const entries =
      typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function'
        ? performance.getEntriesByType('resource')
        : [];
    for (const entry of entries) {
      if (!entry.name.includes('hls.ted.com')) continue;
      const url = parseTedMetadataUrl(entry.name);
      if (url) return url;
    }
  } catch {
    /* resource timing unavailable */
  }
  const html = doc.documentElement?.innerHTML ?? '';
  return parseTedMetadataUrl(html);
}

interface TedMetadata {
  subtitles?: Array<{ code?: unknown; name?: unknown; webvtt?: unknown }>;
}

function toTedTrack(raw: unknown): CaptionTrack | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { code?: unknown; name?: unknown; webvtt?: unknown };
  const rawUrl = typeof r.webvtt === 'string' ? r.webvtt.trim() : '';
  const url = normalizeBilibiliSubtitleUrl(rawUrl);
  if (!url) return null;
  const lang = typeof r.code === 'string' ? r.code.trim() : '';
  const label = (typeof r.name === 'string' && r.name.trim()) || lang || '字幕';
  return { label, lang, url };
}

/** Chinese tracks first (zh-cn, zh-tw, …), then English, then everything else. */
export function pickPreferredTedTracks(tracks: CaptionTrack[]): CaptionTrack[] {
  return pickPreferredTrack(tracks);
}

async function extractTedVideo(
  doc: Document,
  base: { title: string; url: string; durationSec: number; videoIndex: number },
): Promise<VideoCaptureResult> {
  const fail = (error: string): VideoCaptureResult => ({ ...base, cues: [], source: 'none', error });
  const metaUrl = extractTedMetadataUrl(doc);
  if (!metaUrl) return fail('TED 字幕读取失败：未找到该演讲的字幕信息，请刷新页面后重试');
  let json: TedMetadata;
  try {
    // hls.ted.com answers `Access-Control-Allow-Origin: *`, which browsers
    // reject for credentialed requests, so cookies must be omitted.
    const res = await fetch(metaUrl, { credentials: 'omit' });
    if (!res.ok) return fail(`TED 字幕读取失败（HTTP ${res.status}），请刷新页面后重试`);
    json = (await res.json()) as TedMetadata;
  } catch {
    return fail('TED 字幕读取失败，请检查网络后刷新页面重试');
  }
  const list = Array.isArray(json?.subtitles) ? json.subtitles : [];
  const tracks = pickPreferredTedTracks(list.map(toTedTrack).filter((t): t is CaptionTrack => t !== null));
  if (tracks.length === 0) return fail('当前 TED 演讲没有可用字幕，无法总结');
  for (const track of tracks.slice(0, 4)) {
    try {
      const res = await fetch(track.url, { credentials: 'omit' });
      if (!res.ok) continue;
      const cues = parseWebVtt(await res.text());
      if (cues.length > 0) return { ...base, cues, source: 'ted' };
    } catch {
      /* try next track */
    }
  }
  return fail('下载 TED 字幕内容失败，请稍后重试');
}

async function fetchCaptionCues(tracks: CaptionTrack[]): Promise<CaptionCue[]> {
  for (const track of tracks.slice(0, 3)) {
    try {
      const res = await fetch(track.url, { credentials: 'include' });
      if (!res.ok) continue;
      const cues = parseCaptions(await res.text());
      if (cues.length > 0) return cues;
    } catch {
      /* try next track */
    }
  }
  return [];
}

function pickVideoIndex(videos: HTMLVideoElement[]): number {
  if (videos.length === 0) return 0;
  const idx = videos.findIndex((v) => v.getBoundingClientRect().width > 100);
  return idx >= 0 ? idx : 0;
}

/** Extract captions from YouTube / Bilibili / TED player data or native `<track>` elements. */
export async function extractVideoCaptions(doc: Document, loc: Location): Promise<VideoCaptureResult> {
  const videos = Array.from(doc.querySelectorAll('video'));
  const videoIndex = pickVideoIndex(videos);
  const video = videos[videoIndex];
  const durationSec = video && Number.isFinite(video.duration) ? video.duration : 0;
  const title = doc.title.trim() || doc.querySelector('h1')?.textContent?.trim() || loc.hostname;
  const base = { title, url: loc.href, durationSec, videoIndex };

  if (isBilibiliHost(loc.hostname)) {
    const bili = await extractBilibiliVideo(doc, loc, base);
    if (bili) return bili;
    return {
      ...base,
      cues: [],
      source: 'none',
      error: '无法读取 B 站视频信息：请刷新页面后重试（番剧、直播暂不支持视频总结）',
    };
  }

  if (isTedHost(loc.hostname)) {
    return extractTedVideo(doc, base);
  }

  const yt = extractYoutubeTracks(doc);
  if (yt.tracks.length > 0) {
    const cues = await fetchCaptionCues(yt.tracks);
    if (cues.length > 0) {
      return {
        ...base,
        title: yt.title || title,
        durationSec: durationSec || yt.durationSec,
        cues,
        source: 'youtube',
      };
    }
  }

  const tracks = Array.from(doc.querySelectorAll('track')).filter((t) => {
    const kind = (t.getAttribute('kind') ?? '').toLowerCase();
    return kind === 'captions' || kind === 'subtitles';
  });
  for (const track of tracks) {
    const src = track.getAttribute('src');
    if (!src) continue;
    try {
      const url = new URL(src, loc.href).href;
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) continue;
      const cues = parseWebVtt(await res.text());
      if (cues.length > 0) return { ...base, cues, source: 'webvtt' };
    } catch {
      /* try next track */
    }
  }

  return { ...base, cues: [], source: 'none', error: '当前视频没有可用字幕，仅支持带字幕的视频' };
}

/** Jump the page's video element to the given second. */
export function seekVideo(doc: Document, videoIndex: number, seconds: number): boolean {
  const videos = Array.from(doc.querySelectorAll('video'));
  const video = videos[videoIndex] ?? videos[0];
  if (!video) return false;
  const max = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : seconds;
  video.currentTime = Math.max(0, Math.min(seconds, max));
  void video.play?.().catch(() => {});
  return true;
}
