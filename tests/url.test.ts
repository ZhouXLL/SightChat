import { describe, expect, it } from 'vitest';
import { normalizeChatUrl, normalizeEmbeddingUrl, originOf, originPattern } from '../src/shared/url';

describe('normalizeChatUrl', () => {
  it('appends /v1/chat/completions to a bare host', () => {
    expect(normalizeChatUrl('https://api.openai.com')).toBe('https://api.openai.com/v1/chat/completions');
  });

  it('does not duplicate /v1', () => {
    expect(normalizeChatUrl('https://api.openai.com/v1')).toBe('https://api.openai.com/v1/chat/completions');
    expect(normalizeChatUrl('https://api.openai.com/v1/')).toBe('https://api.openai.com/v1/chat/completions');
  });

  it('keeps a full endpoint untouched', () => {
    expect(normalizeChatUrl('https://api.openai.com/v1/chat/completions')).toBe(
      'https://api.openai.com/v1/chat/completions',
    );
  });

  it('appends to versioned prefixes like /v4', () => {
    expect(normalizeChatUrl('https://open.bigmodel.cn/api/paas/v4')).toBe(
      'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    );
  });

  it('returns empty string for invalid input', () => {
    expect(normalizeChatUrl('')).toBe('');
    expect(normalizeChatUrl('ftp://example.com')).toBe('');
    expect(normalizeChatUrl('not a url')).toBe('');
  });
});

describe('normalizeEmbeddingUrl', () => {
  it('normalizes the same way as chat urls', () => {
    expect(normalizeEmbeddingUrl('https://api.openai.com')).toBe('https://api.openai.com/v1/embeddings');
    expect(normalizeEmbeddingUrl('https://api.openai.com/v1')).toBe('https://api.openai.com/v1/embeddings');
    expect(normalizeEmbeddingUrl('https://api.openai.com/v1/embeddings')).toBe(
      'https://api.openai.com/v1/embeddings',
    );
  });
});

describe('origin helpers', () => {
  it('extracts origin and pattern', () => {
    expect(originOf('https://api.openai.com/v1')).toBe('https://api.openai.com');
    expect(originPattern('https://api.openai.com/v1/chat/completions')).toBe('https://api.openai.com/*');
    expect(originOf('garbage')).toBeNull();
  });
});
