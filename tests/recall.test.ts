import { describe, expect, it } from 'vitest';
import { cosine, findDuplicate, rankMemories, recencyFactor, scoreMemory } from '../src/memory/recall';
import type { MemoryRecord } from '../src/shared/types';

function mem(id: string, vector: number[], extra: Partial<MemoryRecord> = {}): MemoryRecord {
  return {
    id,
    conversationId: 'c1',
    text: id,
    vector: Float32Array.from(vector),
    model: 'm1',
    dim: vector.length,
    tags: [],
    importance: 0.5,
    createdAt: 0,
    updatedAt: 0,
    lastUsedAt: 0,
    recallCount: 0,
    ...extra,
  };
}

describe('cosine', () => {
  it('is 1 for identical vectors and 0 for orthogonal ones', () => {
    expect(cosine([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosine([1, 0], [0, 1])).toBeCloseTo(0);
  });

  it('returns 0 for length mismatch or zero vectors', () => {
    expect(cosine([1, 0], [1, 0, 0])).toBe(0);
    expect(cosine([0, 0], [1, 0])).toBe(0);
  });
});

describe('recency / score', () => {
  it('halves after one half-life', () => {
    const now = 1_000_000_000_000;
    expect(recencyFactor(now, now)).toBe(1);
    expect(recencyFactor(now - 30 * 86_400_000, now)).toBeCloseTo(0.5, 5);
  });

  it('score is 0.85*sim + 0.15*recency', () => {
    expect(scoreMemory(0.8, 0, 0)).toBeCloseTo(0.85 * 0.8 + 0.15);
  });
});

describe('rankMemories', () => {
  const now = 1_000_000;
  const memories = [
    mem('a', [1, 0], { updatedAt: now }),
    mem('b', [0, 1], { updatedAt: now }),
    mem('c', [0.995, 0.1], { updatedAt: now }),
    mem('d', [1, 0], { model: 'other', updatedAt: now }),
  ];

  it('filters by similarity threshold and model', () => {
    const ranked = rankMemories(memories, Float32Array.from([1, 0]), { nowMs: now, model: 'm1', dim: 2 });
    expect(ranked.map((r) => r.memory.id)).toEqual(['a', 'c']);
  });

  it('respects topK', () => {
    const ranked = rankMemories(memories, Float32Array.from([1, 0]), { nowMs: now, topK: 1 });
    expect(ranked).toHaveLength(1);
  });

  it('returns nothing when all memories are below the threshold', () => {
    const far = [mem('x', [0, 1], { updatedAt: now })];
    expect(rankMemories(far, Float32Array.from([1, 0]), { nowMs: now })).toHaveLength(0);
  });

  it('prefers fresher memories when similarity is equal', () => {
    const old = mem('old', [1, 0], { updatedAt: now - 200 * 86_400_000 });
    const fresh = mem('fresh', [1, 0], { updatedAt: now });
    const ranked = rankMemories([old, fresh], Float32Array.from([1, 0]), { nowMs: now });
    expect(ranked[0].memory.id).toBe('fresh');
  });
});

describe('findDuplicate', () => {
  it('detects near-identical vectors in the same model space', () => {
    const existing = [mem('a', [1, 0], { updatedAt: 10 })];
    expect(findDuplicate(existing, Float32Array.from([0.999, 0.02]), 0.92, 'm1', 2)?.id).toBe('a');
    expect(findDuplicate(existing, Float32Array.from([0.6, 0.8]), 0.92, 'm1', 2)).toBeNull();
    expect(findDuplicate(existing, Float32Array.from([1, 0]), 0.92, 'm2', 2)).toBeNull();
  });
});
