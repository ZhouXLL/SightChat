import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  assessBilibiliCues,
  bilibiliTitleScore,
  clearBilibiliWbiCache,
  decodeXmlEntities,
  extractJsonObjectAfter,
  extractTedMetadataUrl,
  extractVideoCaptions,
  formatTranscript,
  isBilibiliHost,
  isTedHost,
  normalizeBilibiliSubtitleUrl,
  parseBilibiliInitialState,
  parseBilibiliSubtitleJson,
  parseCaptions,
  parseTedMetadataUrl,
  parseWebVtt,
  parseYoutubeCaptionJson3,
  parseYoutubeCaptionXml,
  pickPreferredBilibiliTracks,
  pickPreferredTedTracks,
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
    vi.restoreAllMocks();
    clearBilibiliWbiCache();
  });

  it('parses subtitle JSON body into cues with end times', () => {
    const raw = JSON.stringify({
      body: [
        { from: 0.25, to: 2.8, content: '第一句' },
        { from: 3, to: 5, content: '  第二句\n换行  ' },
        { from: 6, to: 7, content: '   ' },
        { from: 'bad', content: '坏时间' },
      ],
    });
    expect(parseBilibiliSubtitleJson(raw)).toEqual([
      { start: 0.25, text: '第一句', end: 2.8 },
      { start: 3, text: '第二句 换行', end: 5 },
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
            text: async () =>
              JSON.stringify({ body: [{ from: 2, to: 300, content: '测试视频 来自服务端状态的字幕' }] }),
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
    expect(res.cues).toEqual([{ start: 2, text: '测试视频 来自服务端状态的字幕', end: 300 }]);
    expect(calls[0].url).toBe('https://www.bilibili.com/video/BV1test?p=2');
    expect(calls[0].credentials).toBe('include');
  });

  it('fetches tracks from the player api and then the CDN without cookies', async () => {
    const calls: Array<{ url: string; credentials?: string }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, credentials: init?.credentials });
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
                { from: 1.5, to: 3, content: '测试视频 第一句' },
                { from: 4, to: 300, content: '第二句 收尾' },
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
      { start: 1.5, text: '测试视频 第一句', end: 3 },
      { start: 4, text: '第二句 收尾', end: 300 },
    ]);
    const apiCall = calls.find((c) => c.url.includes('api.bilibili.com/x/player/'));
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

  it('scores title tokens against the transcript', () => {
    expect(
      bilibiliTitleScore('「Github一周热点143期」Anthropic 编程语言', '这期聊 github 和 Anthropic 的新语言'),
    ).toBeGreaterThan(0);
    expect(bilibiliTitleScore('「Github一周热点143期」Anthropic 编程语言', '古装短剧对白：我穿越了')).toBe(0);
  });

  it('flags subtitle tracks that do not belong to this video', () => {
    // 488s video, transcript ends at 270s and shares nothing with the title.
    const mismatched = assessBilibiliCues(
      [{ start: 1, text: '古装短剧对白', end: 270 }],
      488,
      '「Github一周热点143期」谷歌开源 3D 数字人模型',
    );
    expect(mismatched.plausible).toBe(false);
    expect(mismatched.coverage).toBeCloseTo(270 / 488, 3);
    expect(mismatched.titleScore).toBe(0);
    // Same coverage but the title is actually mentioned: accepted.
    expect(
      assessBilibiliCues(
        [{ start: 1, text: '本期聊聊 3D 数字人模型', end: 270 }],
        488,
        '谷歌开源 3D 数字人模型',
      ).plausible,
    ).toBe(true);
    // Cues running far past the runtime are always rejected.
    expect(assessBilibiliCues([{ start: 1, text: 'hello', end: 600 }], 120, 'hello').plausible).toBe(false);
    // Transcripts covering almost nothing of a long video are rejected.
    expect(assessBilibiliCues([{ start: 1, text: 'hello', end: 20 }], 600, 'hello').plausible).toBe(false);
    // Unknown duration: nothing to judge against.
    expect(assessBilibiliCues([{ start: 1, text: 'hello', end: 20 }], 0, '标题').plausible).toBe(true);
  });

  it('signs the wbi player request with the rotating keys', async () => {
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1702204169 * 1000);
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url === 'https://api.bilibili.com/x/web-interface/nav') {
          return {
            ok: true,
            json: async () => ({
              code: -101,
              data: {
                wbi_img: {
                  img_url: 'https://i0.hdslb.com/bfs/wbi/7cd084941338484aae1ad9425b84077c.png',
                  sub_url: 'https://i0.hdslb.com/bfs/wbi/4932caff0ff746eab6f01bf08b70ac45.png',
                },
              },
            }),
          };
        }
        if (url.startsWith('https://api.bilibili.com/x/player/wbi/v2?')) {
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
            text: async () => JSON.stringify({ body: [{ from: 1, to: 300, content: '测试视频 第一句' }] }),
          };
        }
        return { ok: false, status: 404 };
      }),
    );
    const stateNoUrls = STATE_SCRIPT.replace(/"subtitle_url":"[^"]*"/g, '"subtitle_url":""');
    const doc = {
      title: '',
      querySelectorAll: (sel: string) => (sel === 'script' ? [{ textContent: stateNoUrls }] : []),
      querySelector: () => null,
    } as unknown as Document;
    const res = await extractVideoCaptions(doc, {
      hostname: 'www.bilibili.com',
      href: 'https://www.bilibili.com/video/BV1test?p=2',
      search: '?p=2',
    } as unknown as Location);
    expect(res.source).toBe('bilibili');
    const api = calls.find((u) => u.includes('/x/player/'));
    expect(api).toBe(
      'https://api.bilibili.com/x/player/wbi/v2?bvid=BV1test&cid=222&wts=1702204169&w_rid=f2d16325ee18e4c2e1eb1ccccf06dabc',
    );
    expect(calls.some((u) => u.includes('/x/player/v2?'))).toBe(false);
    nowSpy.mockRestore();
  });

  it('retries when a subtitle belongs to another video and keeps the plausible one', async () => {
    let apiCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('https://api.bilibili.com/x/player/')) {
          apiCalls++;
          const name = apiCalls === 1 ? 'wrong.json' : 'right.json';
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
                      subtitle_url: `//aisubtitle.hdslb.com/${name}`,
                    },
                  ],
                },
              },
            }),
          };
        }
        if (url.endsWith('/wrong.json')) {
          return {
            ok: true,
            text: async () => JSON.stringify({ body: [{ from: 1, to: 200, content: '古装短剧对白' }] }),
          };
        }
        if (url.endsWith('/right.json')) {
          return {
            ok: true,
            text: async () => JSON.stringify({ body: [{ from: 1, to: 300, content: '测试视频 第一句' }] }),
          };
        }
        return { ok: false, status: 404 };
      }),
    );
    const stateNoUrls = STATE_SCRIPT.replace(/"subtitle_url":"[^"]*"/g, '"subtitle_url":""');
    const doc = {
      title: '',
      querySelectorAll: (sel: string) => (sel === 'script' ? [{ textContent: stateNoUrls }] : []),
      querySelector: () => null,
    } as unknown as Document;
    const res = await extractVideoCaptions(doc, {
      hostname: 'www.bilibili.com',
      href: 'https://www.bilibili.com/video/BV1test?p=2',
      search: '?p=2',
    } as unknown as Location);
    expect(res.source).toBe('bilibili');
    expect(res.cues).toEqual([{ start: 1, text: '测试视频 第一句', end: 300 }]);
    expect(apiCalls).toBe(2);
  });

  it('cancels the summary when every returned subtitle is mismatched', async () => {
    let apiCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('https://api.bilibili.com/x/player/')) {
          apiCalls++;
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
                      subtitle_url: '//aisubtitle.hdslb.com/wrong.json',
                    },
                  ],
                },
              },
            }),
          };
        }
        if (url.endsWith('/wrong.json')) {
          return {
            ok: true,
            text: async () => JSON.stringify({ body: [{ from: 1, to: 200, content: '古装短剧对白' }] }),
          };
        }
        return { ok: false, status: 404 };
      }),
    );
    const stateNoUrls = STATE_SCRIPT.replace(/"subtitle_url":"[^"]*"/g, '"subtitle_url":""');
    const doc = {
      title: '',
      querySelectorAll: (sel: string) => (sel === 'script' ? [{ textContent: stateNoUrls }] : []),
      querySelector: () => null,
    } as unknown as Document;
    const res = await extractVideoCaptions(doc, {
      hostname: 'www.bilibili.com',
      href: 'https://www.bilibili.com/video/BV1test?p=2',
      search: '?p=2',
    } as unknown as Location);
    expect(res.source).toBe('none');
    expect(res.cues).toEqual([]);
    expect(res.error).toContain('串台');
    expect(apiCalls).toBe(4);
  });
});

describe('ted captions', () => {
  const META_URL = 'https://hls.ted.com/project_masters/1253/metadata.json?intro_master_id=9294';
  const VTT = ['WEBVTT', '', '00:00:03.504 --> 00:00:06.000', '早上好，还好吗？'].join('\n');

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('recognises ted hosts only', () => {
    expect(isTedHost('www.ted.com')).toBe(true);
    expect(isTedHost('ted.com')).toBe(true);
    expect(isTedHost('noted.com')).toBe(false);
    expect(isTedHost('www.youtube.com')).toBe(false);
  });

  it('finds the metadata url in inline scripts and derives it from the manifest url', () => {
    expect(
      parseTedMetadataUrl(
        '"metadata":"https:\\/\\/hls.ted.com\\/project_masters\\/1253\\/metadata.json?intro_master_id=9294"',
      ),
    ).toBe(META_URL);
    expect(
      parseTedMetadataUrl(
        '"hlsUrl":"https://hls.ted.com/project_masters/1253/manifest.m3u8?intro_master_id=9294"',
      ),
    ).toBe(META_URL);
    expect(parseTedMetadataUrl('no video here')).toBe('');
    const doc = {
      querySelectorAll: (sel: string) =>
        sel === 'script' ? [{ textContent: `window.__DATA__={"metadata":"${META_URL}"}` }] : [],
    } as unknown as Document;
    expect(extractTedMetadataUrl(doc)).toBe(META_URL);
  });

  it('prefers simplified Chinese tracks, then traditional Chinese, then English', () => {
    const ordered = pickPreferredTedTracks([
      { label: 'English', lang: 'en', url: 'e' },
      { label: 'Chinese, Traditional', lang: 'zh-tw', url: 't' },
      { label: 'Chinese, Simplified', lang: 'zh-cn', url: 's' },
      { label: '日本語', lang: 'ja', url: 'j' },
    ]);
    expect(ordered.map((t) => t.lang)).toEqual(['zh-cn', 'zh-tw', 'en', 'ja']);
  });

  it('loads the ted metadata and subtitle tracks without cookies', async () => {
    const calls: Array<{ url: string; credentials?: string }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push({ url, credentials: init?.credentials });
        if (url === META_URL) {
          return {
            ok: true,
            json: async () => ({
              domains: [{ duration: 1148.28, primaryDomain: true }],
              subtitles: [
                {
                  code: 'en',
                  name: 'English',
                  webvtt:
                    'https://hls.ted.com/project_masters/1253/subtitles/en/full.vtt?intro_master_id=9294',
                },
                {
                  code: 'zh-cn',
                  name: 'Chinese, Simplified',
                  webvtt:
                    'https://hls.ted.com/project_masters/1253/subtitles/zh-cn/full.vtt?intro_master_id=9294',
                },
              ],
            }),
          };
        }
        if (url.includes('/subtitles/zh-cn/')) return { ok: true, text: async () => VTT };
        if (url.includes('/subtitles/en/'))
          return { ok: true, text: async () => VTT.replace('早上好', 'Hello') };
        return { ok: false, status: 404 };
      }),
    );
    const doc = {
      title: 'The power of vulnerability | TED Talk',
      querySelectorAll: (sel: string) => {
        if (sel === 'script') return [{ textContent: `{"metadata":"${META_URL}"}` }];
        if (sel === 'track') {
          return [{ getAttribute: (name: string) => (name === 'kind' ? 'subtitles' : 'data:,WEBVTT') }];
        }
        return [];
      },
      querySelector: () => null,
    } as unknown as Document;
    const res = await extractVideoCaptions(doc, {
      hostname: 'www.ted.com',
      href: 'https://www.ted.com/talks/brene_brown_the_power_of_vulnerability',
      search: '',
    } as unknown as Location);
    expect(res.source).toBe('ted');
    expect(res.cues).toEqual([{ start: 3.504, text: '早上好，还好吗？' }]);
    expect(calls.map((c) => c.url)).toEqual([
      META_URL,
      'https://hls.ted.com/project_masters/1253/subtitles/zh-cn/full.vtt?intro_master_id=9294',
    ]);
    expect(calls.every((c) => c.credentials === 'omit')).toBe(true);
  });

  it('explains why a ted talk cannot be summarized', async () => {
    const loc = {
      hostname: 'www.ted.com',
      href: 'https://www.ted.com/talks/example',
      search: '',
    } as unknown as Location;
    const makeDoc = (scripts: string[]) =>
      ({
        title: 'TED',
        querySelectorAll: (sel: string) => (sel === 'script' ? scripts.map((t) => ({ textContent: t })) : []),
        querySelector: () => null,
      }) as unknown as Document;

    // No metadata url anywhere on the page.
    const missing = await extractVideoCaptions(makeDoc([]), loc);
    expect(missing.source).toBe('none');
    expect(missing.error).toContain('刷新页面');

    // Metadata lists no subtitle track.
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => ({ subtitles: [] }) })),
    );
    const empty = await extractVideoCaptions(makeDoc([`{"metadata":"${META_URL}"}`]), loc);
    expect(empty.source).toBe('none');
    expect(empty.error).toContain('没有可用字幕');

    // Metadata request fails.
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 503 })),
    );
    const failed = await extractVideoCaptions(makeDoc([`{"metadata":"${META_URL}"}`]), loc);
    expect(failed.source).toBe('none');
    expect(failed.error).toContain('503');
  });
});
