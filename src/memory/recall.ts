import {
  MEMORY_FRESH_WEIGHT,
  MEMORY_HALF_LIFE_DAYS,
  MEMORY_MIN_SIM,
  MEMORY_RECALL_WEIGHT,
  MEMORY_TOPK,
} from '../shared/constants';
import type { MemoryRecord } from '../shared/types';

export interface ScoredMemory {
  memory: MemoryRecord;
  similarity: number;
  score: number;
}

export function cosine(a: Float32Array | number[], b: Float32Array | number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom === 0 ? 0 : dot / denom;
}

/** Exponential decay with a half-life; 1 when fresh, → 0 as the memory ages. */
export function recencyFactor(
  updatedAt: number,
  nowMs: number,
  halfLifeDays = MEMORY_HALF_LIFE_DAYS,
): number {
  const days = Math.max(0, (nowMs - updatedAt) / 86_400_000);
  return Math.pow(0.5, days / halfLifeDays);
}

export function scoreMemory(similarity: number, updatedAt: number, nowMs: number): number {
  return MEMORY_RECALL_WEIGHT * similarity + MEMORY_FRESH_WEIGHT * recencyFactor(updatedAt, nowMs);
}

export interface RankOptions {
  topK?: number;
  minSimilarity?: number;
  nowMs?: number;
  /** Only memories embedded with this model+dim are comparable. */
  model?: string;
  dim?: number;
}

/**
 * Brute-force ranking inside ONE conversation's memory set.
 * 5k × 384 dims ≈ 2M multiply-adds → ~10ms; no wasm vector index needed.
 */
export function rankMemories(
  memories: MemoryRecord[],
  queryVector: Float32Array,
  opts: RankOptions = {},
): ScoredMemory[] {
  const topK = opts.topK ?? MEMORY_TOPK;
  const minSim = opts.minSimilarity ?? MEMORY_MIN_SIM;
  const nowMs = opts.nowMs ?? Date.now();
  const scored: ScoredMemory[] = [];
  for (const memory of memories) {
    if (opts.model !== undefined && memory.model !== opts.model) continue;
    if (opts.dim !== undefined && memory.dim !== opts.dim) continue;
    if (!memory.vector || memory.vector.length !== queryVector.length) continue;
    const similarity = cosine(memory.vector, queryVector);
    if (similarity < minSim) continue;
    scored.push({ memory, similarity, score: scoreMemory(similarity, memory.updatedAt, nowMs) });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}

/** Duplicate detection at insert time (cosine > 0.92 counts as the same memory). */
export function findDuplicate(
  memories: MemoryRecord[],
  vector: Float32Array,
  threshold: number,
  model: string,
  dim: number,
): MemoryRecord | null {
  let best: MemoryRecord | null = null;
  let bestSim = threshold;
  for (const memory of memories) {
    if (memory.model !== model || memory.dim !== dim) continue;
    if (!memory.vector || memory.vector.length !== vector.length) continue;
    const sim = cosine(memory.vector, vector);
    if (sim >= bestSim) {
      bestSim = sim;
      best = memory;
    }
  }
  return best;
}
