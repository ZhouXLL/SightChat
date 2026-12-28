import { describe, expect, it } from 'vitest';
import {
  decodeXmlEntities,
  extractJsonObjectAfter,
  formatTranscript,
  parseCaptions,
  parseWebVtt,
  parseYoutubeCaptionJson3,
  parseYoutubeCaptionXml,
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
