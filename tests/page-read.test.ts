import { describe, expect, it } from 'vitest';
import { blocksToText, cleanPageText, truncatePageText } from '../src/content/page-read';

describe('cleanPageText', () => {
  it('normalizes whitespace and keeps paragraph breaks', () => {
    expect(cleanPageText('  a \t b \r\n\r\n\r\n  c  ')).toBe('a b\n\nc');
  });
});

describe('blocksToText', () => {
  it('formats headings, lists and quotes, and drops adjacent duplicates', () => {
    const text = blocksToText([
      { tag: 'H1', text: '标题' },
      { tag: 'P', text: '正文 42' },
      { tag: 'P', text: '正文 42' },
      { tag: 'LI', text: '要点一' },
      { tag: 'BLOCKQUOTE', text: '引用' },
    ]);
    expect(text).toContain('## 标题');
    expect(text).toContain('正文 42');
    expect(text).toContain('- 要点一');
    expect(text).toContain('> 引用');
    expect(text.match(/正文 42/g)).toHaveLength(1);
  });

  it('keeps preformatted indentation', () => {
    const text = blocksToText([{ tag: 'PRE', text: '  const a = 1;\n  return a;' }]);
    expect(text).toBe('  const a = 1;\n  return a;');
  });
});

describe('truncatePageText', () => {
  it('marks overlong text', () => {
    const res = truncatePageText('x'.repeat(100), 20);
    expect(res.truncated).toBe(true);
    expect(res.text).toContain('正文过长');
  });

  it('leaves short text untouched', () => {
    expect(truncatePageText('hello', 20)).toEqual({ text: 'hello', truncated: false });
  });
});
