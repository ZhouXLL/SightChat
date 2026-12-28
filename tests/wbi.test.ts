import { describe, expect, it } from 'vitest';
import { extractWbiKeyFromUrl, genMixinKey, md5Hex, signWbiQuery } from '../src/shared/wbi';

describe('md5Hex', () => {
  it('matches reference digests', () => {
    expect(md5Hex('')).toBe('d41d8cd98f00b204e9800998ecf8427e');
    expect(md5Hex('abc')).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(md5Hex('The quick brown fox jumps over the lazy dog')).toBe('9e107d9d372bb6826bd81d3542a419d6');
    expect(md5Hex('中文测试')).toBe('089b4943ea034acfa445d050c7913e55');
    expect(md5Hex('x'.repeat(130))).toBe('cfc92f41305ca00c9f9584bf67ae1b54');
  });
});

describe('WBI signing', () => {
  const IMG = '7cd084941338484aae1ad9425b84077c';
  const SUB = '4932caff0ff746eab6f01bf08b70ac45';

  it('derives the official mixin key', () => {
    expect(genMixinKey(IMG, SUB)).toBe('ea1db124af3c7062474693fa704f4ff8');
  });

  it('extracts keys from the nav image urls', () => {
    expect(extractWbiKeyFromUrl(`https://i0.hdslb.com/bfs/wbi/${IMG}.png`)).toBe(IMG);
    expect(extractWbiKeyFromUrl(`https://i0.hdslb.com/bfs/wbi/${SUB}.png?x=1`)).toBe(SUB);
    expect(extractWbiKeyFromUrl('')).toBe('');
  });

  it('matches the official signature vector', () => {
    const mixin = genMixinKey(IMG, SUB);
    expect(signWbiQuery({ foo: '114', bar: '514', zab: '1919810' }, mixin, 1702204169)).toBe(
      'bar=514&foo=114&wts=1702204169&zab=1919810&w_rid=8f6f2b5b3d485fe1886cec6a0be8c5d4',
    );
  });

  it('strips forbidden characters and percent-encodes values', () => {
    const mixin = genMixinKey(IMG, SUB);
    const signed = signWbiQuery({ q: "hello!'()* world" }, mixin, 1700000000);
    expect(signed).toBe('q=hello%20world&wts=1700000000&w_rid=6ee2504f6073a96426d3f660e0bfcdbe');
  });
});
