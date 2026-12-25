import { describe, expect, it } from 'vitest';
import { estimateTokens, promptBudget, sliceByTokens, truncateMiddle } from '../src/shared/tokens';

describe('estimateTokens', () => {
  it('is 0 for empty text', () => {
    expect(estimateTokens('')).toBe(0);
  });

  it('charges CJK more than latin', () => {
    expect(estimateTokens('你好世界')).toBeGreaterThan(estimateTokens('abcdefgh'));
  });

  it('is monotonic', () => {
    expect(estimateTokens('hello')).toBeLessThanOrEqual(estimateTokens('hello world foo bar baz'));
  });
});

describe('sliceByTokens', () => {
  it('returns a prefix within budget', () => {
    const text = 'a'.repeat(100);
    expect(estimateTokens(sliceByTokens(text, 5))).toBeLessThanOrEqual(5);
  });

  it('returns empty string for a non-positive budget', () => {
    expect(sliceByTokens('hello', 0)).toBe('');
  });
});

describe('truncateMiddle', () => {
  it('leaves text within budget untouched', () => {
    const res = truncateMiddle('hello world', 100);
    expect(res.truncated).toBe(false);
    expect(res.text).toBe('hello world');
  });

  it('keeps head and tail and marks the cut', () => {
    const text = 'x'.repeat(4000);
    const res = truncateMiddle(text, 100);
    expect(res.truncated).toBe(true);
    expect(res.text).toContain('中间已省略');
    expect(estimateTokens(res.text)).toBeLessThanOrEqual(102);
    expect(res.droppedChars).toBeGreaterThan(0);
  });
});

describe('promptBudget', () => {
  it('reserves max_tokens and a 15% safety margin', () => {
    expect(promptBudget(128000, 1024)).toBe(Math.floor(128000 * 0.85) - 1024);
  });

  it('falls back to 8192 when the context window is unknown', () => {
    expect(promptBudget(0, 1024)).toBe(Math.floor(8192 * 0.85) - 1024);
  });

  it('never goes below 256', () => {
    expect(promptBudget(100, 500)).toBe(256);
  });

  it('reserves a default output budget when max_tokens is 0 (not sent)', () => {
    expect(promptBudget(0, 0)).toBe(Math.floor(8192 * 0.85) - 4096);
  });
});
