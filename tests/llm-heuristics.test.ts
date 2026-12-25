import { describe, expect, it } from 'vitest';
import {
  extractErrorMessage,
  looksLikeContextOverflow,
  looksLikeImageRejection,
} from '../src/background/llm';

describe('looksLikeImageRejection', () => {
  it('matches common provider messages about image parts', () => {
    expect(
      looksLikeImageRejection('Invalid content type. image_url is only supported by certain models.'),
    ).toBe(true);
    expect(looksLikeImageRejection('unknown variant `image_url`, expected `text`')).toBe(true);
    expect(looksLikeImageRejection('This model does not support image input')).toBe(true);
    expect(looksLikeImageRejection('This model does not support vision input')).toBe(true);
  });

  it('does not match unrelated 400 messages', () => {
    expect(looksLikeImageRejection('Invalid model name')).toBe(false);
    expect(looksLikeImageRejection("This model's maximum context length is 8192 tokens")).toBe(false);
  });
});

describe('looksLikeContextOverflow', () => {
  it('matches common provider messages about context length', () => {
    expect(
      looksLikeContextOverflow(
        "This model's maximum context length is 8192 tokens. However, you requested 9000",
      ),
    ).toBe(true);
    expect(looksLikeContextOverflow('{"error":{"code":"context_length_exceeded"}}')).toBe(true);
    expect(looksLikeContextOverflow('prompt is too long: 210000 tokens > 200000 maximum')).toBe(true);
    expect(looksLikeContextOverflow('Range of input length should be [1, 129024]')).toBe(true);
    expect(looksLikeContextOverflow('输入内容长度超过最大限制')).toBe(true);
  });

  it('does not match unrelated 400 messages', () => {
    expect(looksLikeContextOverflow('invalid temperature value')).toBe(false);
    expect(looksLikeContextOverflow('image_url is not supported')).toBe(false);
  });
});

describe('extractErrorMessage', () => {
  it('unwraps OpenAI-style error JSON to its message', () => {
    expect(
      extractErrorMessage(
        JSON.stringify({ error: { message: 'Incorrect API key provided', type: 'invalid_request_error' } }),
      ),
    ).toBe('Incorrect API key provided');
    expect(extractErrorMessage('{"message":"upstream overloaded"}')).toBe('upstream overloaded');
  });

  it('keeps plain-text bodies and tolerates empty input', () => {
    expect(extractErrorMessage('Bad Gateway')).toBe('Bad Gateway');
    expect(extractErrorMessage('   ')).toBe('');
    expect(extractErrorMessage('{"error":{"code":"x"}}')).toBe('{"error":{"code":"x"}}');
  });
});
