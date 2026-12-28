import { describe, expect, it } from 'vitest';
import { formatTimestamp, parseTimestamp } from '../src/shared/time';

describe('formatTimestamp', () => {
  it('formats MM:SS and HH:MM:SS', () => {
    expect(formatTimestamp(0)).toBe('00:00');
    expect(formatTimestamp(42)).toBe('00:42');
    expect(formatTimestamp(3661)).toBe('1:01:01');
  });

  it('clamps negative and invalid values', () => {
    expect(formatTimestamp(-5)).toBe('00:00');
    expect(formatTimestamp(Number.NaN)).toBe('00:00');
  });
});

describe('parseTimestamp', () => {
  it('parses bracketed and plain timestamps', () => {
    expect(parseTimestamp('[00:42]')).toBe(42);
    expect(parseTimestamp('1:02:03')).toBe(3723);
    expect(parseTimestamp('12:05.500')).toBe(725.5);
  });

  it('rejects invalid values', () => {
    expect(parseTimestamp('00:75')).toBeNull();
    expect(parseTimestamp('abc')).toBeNull();
  });
});
