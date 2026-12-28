import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  decodeXmlEntities,
  extractJsonObjectAfter,
  extractVideoCaptions,
  formatTranscript,
  isBilibiliHost,
  normalizeBilibiliSubtitleUrl,
  parseBilibiliInitialState,
  parseBilibiliSubtitleJson,
  parseCaptions,
  parseWebVtt,
  parseYoutubeCaptionJson3,
  parseYoutubeCaptionXml,
  pickPreferredBilibiliTracks,
  pickPreferredTrack,
} from '../src/content/video-captions';

describe('caption parsers', () => {
  it('parses YouTube XML captions', () => {
    const cues = parseYoutubeCaptionXml(
      '<transcript><text start="12.34" dur="2">Hello &amp; <c>world</c></text><text start="42">第二句</text></transcript>',
    );
    expect(cues).toEqual([
      { start: 12.34, text: 'Hello & world' },
      { start: 42, text: '第二句' },
    ]);
  });

  it('parses YouTube JSON3 captions', () => {
    const cues = parseYoutubeCaptionJson3(
      JSON.stringify({ events: [{ tStartMs: 1500, segs: [{ utf8: 'A ' }, { utf8: '<c>B</c>' }] }] }),
    );
    expect(cues).toEqual([{ start: 1.5, text: 'A B' }]);
  });

  it('parses WebVTT with MM:SS and HH:MM:SS timestamps', () => {
    const vtt = [
      'WEBVTT',
      '',
      '1',
      '00:00:05.000 --> 00:00:08.000',
      '开场 <c>介绍</c>',
      '',
      '00:42.500 --> 00:45.000',
      '核心观点',
    ].join('\n');
    expect(parseWebVtt(vtt)).toEqual([
      { start: 5, text: '开场 介绍' },
      { start: 42.5, text: '核心观点' },
    ]);
  });

  it('sniffs the format automatically', () => {
    expect(parseCaptions('WEBVTT\n\n00:01.000 --> 00:02.000\nhi')).toHaveLength(1);
    expect(parseCaptions('{"events":[]}')).toEqual([]);
    expect(parseCaptions('<transcript><text start="1">hi</text></transcript>')).toHaveLength(1);
  });

  it('decodes XML entities', () => {
    expect(decodeXmlEntities('&lt;a&gt; &amp; &#39; &#x27;')).toBe("<a> & ' '");
  });
});

describe('formatTranscript', () => {
  it('emits timestamped lines and deduplicates consecutive cues', () => {
    const res = formatTranscript([
      { start: 5, text: '你好' },
      { start: 6, text: '你好' },
      { start: 72, text: '结论' },
    ]);
    expect(res.text).toBe('[00:05] 你好\n[01:12] 结论');
    expect(res.truncated).toBe(false);
  });

  it('truncates to maxChars', () => {
    const res = formatTranscript([{ start: 0, text: 'x'.repeat(100) }], 20);
    expect(res.truncated).toBe(true);
    expect(res.text).toContain('字幕过长');
  });
});

describe('helpers', () => {
  it('extracts a balanced JSON object with braces inside strings', () => {
    const raw = 'var ytInitialPlayerResponse = {"a":"} not end","b":2}; other();';
    expect(extractJsonObjectAfter(raw, 'ytInitialPlayerResponse')).toEqual({ a: '} not end', b: 2 });
  });

  it('prefers Chinese caption tracks', () => {
    const ordered = pickPreferredTrack([
      { label: 'English', lang: 'en', url: 'e' },
      { label: '繁體', lang: 'zh-Hant', url: 't' },
      { label: '简体', lang: 'zh-Hans', url: 's' },
    ]);
    expect(ordered.map((t) => t.lang)).toEqual(['zh-Hans', 'zh-Hant', 'en']);
  });
});

describe('bilibili captions', () => {
  const STATE_JSON = JSON.stringify({
    bvid: 'BV1test',
    aid: 123,
    cid: 999,
    p: 2,
    videoData: {
      title: '测试视频',
      duration: 321,
      pages: [
        { cid: 111, page: 1 },
        { cid: 222, page: 2 },
      ],
      subtitle: {
        list: [
          { lan: 'en-US', lan_doc: 'English', subtitle_url: '//aisubtitle.hdslb.com/e.json' },
          { lan: 'ai-zh', lan_doc: '中文（自动生成）', subtitle_url: '//aisubtitle.hdslb.com/a.json' },
          { lan: 'zh-Hans', lan_doc: '中文（简体）', subtitle_url: '' },
        ],
      },
    },
  });
  const STATE_SCRIPT = `window.__INITIAL_STATE__=${STATE_JSON};(function(){})();`;

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('parses subtitle JSON body into cues', () => {
    const raw = JSON.stringify({
      body: [
        { from: 0.25, to: 2.8, content: '第一句' },
        { from: 3, to: 5, content: '  第二句\n换行  ' },
        { from: 6, to: 7, content: '   ' },
        { from: 'bad', content: '坏时间' },
      ],
    });
    expect(parseBilibiliSubtitleJson(raw)).toEqual([
      { start: 0.25, text: '第一句' },
      { start: 3, text: '第二句 换行' },
    ]);
    expect(parseBilibiliSubtitleJson('not json')).toEqual([]);
  });

  it('normalizes protocol-relative CDN urls', () => {
    expect(normalizeBilibiliSubtitleUrl('//aisubtitle.hdslb.com/a.json')).toBe(
      'https://aisubtitle.hdslb.com/a.json',
    );
    expect(normalizeBilibiliSubtitleUrl('http://i0.hdslb.com/b.json')).toBe('https://i0.hdslb.com/b.json');
    expect(normalizeBilibiliSubtitleUrl('')).toBe('');
    expect(normalizeBilibiliSubtitleUrl('javascript:alert(1)')).toBe('');
  });

  it('recognises bilibili hosts only', () => {
    expect(isBilibiliHost('www.bilibili.com')).toBe(true);
    expect(isBilibiliHost('m.bilibili.com')).toBe(true);
    expect(isBilibiliHost('notbilibili.com')).toBe(false);
    expect(isBilibiliHost('www.youtube.com')).toBe(false);
  });

  it('ranks manual Chinese before AI Chinese and other languages', () => {
    const ordered = pickPreferredBilibiliTracks([
      { label: 'English', lang: 'en-US', url: 'e' },
      { label: '繁體', lang: 'zh-Hant', url: 't' },
      { label: '中文 AI', lang: 'ai-zh', url: 'a' },
      { label: '简体', lang: 'zh-Hans', url: 's' },
    ]);
    expect(ordered.map((t) => t.lang)).toEqual(['zh-Hans', 'ai-zh', 'zh-Hant', 'en-US']);
  });

  it('reads cid for the requested part and keeps only tracks with urls', () => {
    const info = parseBilibiliInitialState(STATE_SCRIPT, 2);
    expect(info).toMatchObject({
      bvid: 'BV1test',
      aid: '123',
      cid: '222',
      title: '测试视频',
      durationSec: 321,
    });
    expect(info?.tracks.map((t) => t.lang)).toEqual(['ai-zh', 'en-US']);
    expect(info?.tracks[0].url).toBe('https://aisubtitle.hdslb.com/a.json');
    expect(parseBilibiliInitialState(STATE_SCRIPT, 1)?.cid).toBe('111');
    // Server HTML can mention the global in a stub before the real assignment.
    const html = `<script>try{window.__INITIAL_STATE__&&(window.webAbTest={})}catch(e){}</script><script>window.__INITIAL_STATE__=${STATE_JSON};</script>`;
    expect(parseBilibiliInitialState(html, 2)?.cid).toBe('222');
    expect(parseBilibiliInitialState(html, 2)?.title).toBe('测试视频');
    expect(parseBilibiliInitialState('window.__INITIAL_STATE__={"x":1};')).toBeNull();
  });

  it('falls back to the server HTML when the live page keeps state only in JS memory', async () => {
    const calls: Array<{ url: string; credentials?: string }> = [];
    const html = `<!doctype html><html><body><script>try{window.__INITIAL_STATE__&&(window.webAbTest={})}catch(e){}</script><script>window.__INITIAL_STATE__=${STATE_JSON};</script></body></html>`;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push({ url, credentials: init?.credentials });
        if (url === 'https://www.bilibili.com/video/BV1test?p=2') return { ok: true, text: async () => html };
        if (url.includes('api.bilibili.com/x/player/')) {
          return {
            ok: true,
            json: async () => ({
              code: 0,
              data: {
                need_login_subtitle: false,
                subtitle: {
                  subtitles: [
                    {
                      lan: 'ai-zh',
                      lan_doc: '中文（自动生成）',
                      subtitle_url: 'https://aisubtitle.hdslb.com/s.json',
                    },
                  ],
                },
              },
            }),
          };
        }
        if (url.startsWith('https://aisubtitle.hdslb.com/')) {
          return {
            ok: true,
            text: async () => JSON.stringify({ body: [{ from: 2, to: 4, content: '来自服务端状态的字幕' }] }),
          };
        }
        return { ok: false, status: 404 };
      }),
    );
    const doc = {
      title: '页面标题',
      // Live SPA page: no inline state, only a stub referencing the global.
      querySelectorAll: (sel: string) =>
        sel === 'script'
          ? [{ textContent: 'try{window.__INITIAL_STATE__&&(window.webAbTest={})}catch(e){}' }]
          : [],
      querySelector: () => null,
    } as unknown as Document;
    const loc = {
      hostname: 'www.bilibili.com',
      href: 'https://www.bilibili.com/video/BV1test?p=2',
      search: '?p=2',
    } as unknown as Location;
    const res = await extractVideoCaptions(doc, loc);
    expect(res.source).toBe('bilibili');
    expect(res.title).toBe('测试视频');
    expect(res.cues).toEqual([{ start: 2, text: '来自服务端状态的字幕' }]);
    expect(calls[0].url).toBe('https://www.bilibili.com/video/BV1test?p=2');
    expect(calls[0].credentials).toBe('include');
  });

  it('fetches tracks from the player api and then the CDN without cookies', async () => {
    const calls: Array<{ url: string; credentials?: string }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, credentials: init?.credentials });
      if (url.includes('api.bilibili.com/x/player/v2')) {
        return {
          ok: true,
          json: async () => ({
            code: 0,
            data: {
              need_login_subtitle: false,
              subtitle: {
                subtitles: [
                  {
                    lan: 'ai-zh',
                    lan_doc: '中文（自动生成）',
                    subtitle_url: '//aisubtitle.hdslb.com/s.json',
                  },
                ],
              },
            },
          }),
        };
      }
      if (url.startsWith('https://aisubtitle.hdslb.com/s.json')) {
        return {
          ok: true,
          text: async () =>
            JSON.stringify({
              body: [
                { from: 1.5, to: 3, content: '第一句' },
                { from: 4, to: 5, content: '第二句' },
              ],
            }),
        };
      }
      return { ok: false, status: 404 };
    });
    vi.stubGlobal('fetch', fetchMock);
    // No ready urls in __INITIAL_STATE__, so the player api must be queried.
    const stateNoUrls = STATE_SCRIPT.replace(/"subtitle_url":"[^"]*"/g, '"subtitle_url":""');
    const doc = {
      title: '页面标题',
      querySelectorAll: (sel: string) => (sel === 'script' ? [{ textContent: stateNoUrls }] : []),
      querySelector: () => null,
    } as unknown as Document;
    const loc = {
      hostname: 'www.bilibili.com',
      href: 'https://www.bilibili.com/video/BV1test?p=2',
      search: '?p=2',
    } as unknown as Location;
    const res = await extractVideoCaptions(doc, loc);
    expect(res.source).toBe('bilibili');
    expect(res.title).toBe('测试视频');
    expect(res.cues).toEqual([
      { start: 1.5, text: '第一句' },
      { start: 4, text: '第二句' },
    ]);
    const apiCall = calls.find((c) => c.url.includes('api.bilibili.com'));
    expect(apiCall?.url).toContain('bvid=BV1test');
    expect(apiCall?.url).toContain('cid=222');
    expect(apiCall?.credentials).toBe('include');
    const cdnCall = calls.find((c) => c.url.includes('aisubtitle.hdslb.com'));
    expect(cdnCall?.credentials).toBe('omit');
  });

  it('explains that bilibili captions need a logged-in session', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ code: 0, data: { need_login_subtitle: true, subtitle: { subtitles: [] } } }),
      })),
    );
    const state = STATE_SCRIPT.replace(/"subtitle_url":"[^"]*"/g, '"subtitle_url":""');
    const doc = {
      title: '',
      querySelectorAll: (sel: string) => (sel === 'script' ? [{ textContent: state }] : []),
      querySelector: () => null,
    } as unknown as Document;
    const loc = {
      hostname: 'www.bilibili.com',
      href: 'https://www.bilibili.com/video/BV1test?p=2',
      search: '?p=2',
    } as unknown as Location;
    const res = await extractVideoCaptions(doc, loc);
    expect(res.source).toBe('none');
    expect(res.error).toContain('登录');
  });
});
