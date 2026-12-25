import { describe, expect, it } from 'vitest';
import { extractJsonObject, hashText } from '../src/shared/json';

describe('extractJsonObject', () => {
  it('parses plain JSON', () => {
    expect(extractJsonObject('{"a":1}')).toEqual({ a: 1 });
  });

  it('parses fenced JSON', () => {
    expect(extractJsonObject('```json\n{"a":2}\n```')).toEqual({ a: 2 });
  });

  it('extracts the first balanced object out of prose', () => {
    const text = '好的，结果如下：{"save":true,"memories":[{"text":"hello {world}"}]} 以上。';
    expect(extractJsonObject(text)).toEqual({ save: true, memories: [{ text: 'hello {world}' }] });
  });

  it('handles escaped quotes and nested braces', () => {
    const text = '{"a":"he said \\"hi\\"","b":{"c":1}}';
    expect(extractJsonObject(text)).toEqual({ a: 'he said "hi"', b: { c: 1 } });
  });

  it('returns null for garbage', () => {
    expect(extractJsonObject('no json here')).toBeNull();
    expect(extractJsonObject('')).toBeNull();
    expect(extractJsonObject('{broken')).toBeNull();
    expect(extractJsonObject('[1,2,3]')).toBeNull();
  });
});

describe('hashText', () => {
  it('is stable and differs for different text', () => {
    expect(hashText('abc')).toBe(hashText('abc'));
    expect(hashText('abc')).not.toBe(hashText('abd'));
  });
});
