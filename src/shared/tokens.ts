import { CONTEXT_SAFETY, UNKNOWN_CONTEXT_WINDOW } from './constants';

const CJK_WEIGHT = 1.2;
const OTHER_WEIGHT = 0.25;

function charWeight(ch: string): number {
  const cp = ch.codePointAt(0) ?? 0;
  // CJK ideographs, kana, hangul, full-width punctuation, CJK symbols
  return cp >= 0x2e80 ? CJK_WEIGHT : OTHER_WEIGHT;
}

/** Cheap, dependency-free token estimate (no tiktoken). */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  let sum = 0;
  for (const ch of text) sum += charWeight(ch);
  return Math.ceil(sum);
}

/** Take a prefix that fits into the given token budget. */
export function sliceByTokens(text: string, budget: number): string {
  if (budget <= 0) return '';
  let sum = 0;
  let end = 0;
  for (const ch of text) {
    const w = charWeight(ch);
    if (sum + w > budget) break;
    sum += w;
    end += ch.length;
  }
  return text.slice(0, end);
}

/** Take a suffix that fits into the given token budget. */
export function sliceFromEndByTokens(text: string, budget: number): string {
  if (budget <= 0) return '';
  const chars = Array.from(text);
  let sum = 0;
  let start = chars.length;
  for (let i = chars.length - 1; i >= 0; i--) {
    const w = charWeight(chars[i]);
    if (sum + w > budget) break;
    sum += w;
    start = i;
  }
  return chars.slice(start).join('');
}

export interface TruncateResult {
  text: string;
  truncated: boolean;
  droppedChars: number;
}

/**
 * Keep head + tail, drop the middle. Used for long selections and long older rounds.
 * Keeps 70% of the budget for the head and 30% for the tail (most informative ends).
 */
export function truncateMiddle(text: string, maxTokens: number): TruncateResult {
  if (maxTokens <= 0) return { text: '', truncated: text.length > 0, droppedChars: text.length };
  const total = estimateTokens(text);
  if (total <= maxTokens) return { text, truncated: false, droppedChars: 0 };

  const marker = '\n\n…（中间已省略）…\n\n';
  const markerTokens = estimateTokens(marker);
  const rest = Math.max(0, maxTokens - markerTokens);
  const head = sliceByTokens(text, Math.floor(rest * 0.7));
  const tail = sliceFromEndByTokens(text, Math.ceil(rest * 0.3));
  const droppedChars = Math.max(0, text.length - head.length - tail.length);
  return { text: `${head}${marker}${tail}`, truncated: true, droppedChars };
}

/** Output tokens to reserve when the user leaves max_tokens at 0 (provider default). */
const DEFAULT_OUTPUT_RESERVE = 4096;

/** Usable prompt budget after reserving max_tokens and a safety margin. */
export function promptBudget(contextWindow: number, maxTokens: number): number {
  const cw = contextWindow > 0 ? contextWindow : UNKNOWN_CONTEXT_WINDOW;
  const reserve = maxTokens > 0 ? maxTokens : DEFAULT_OUTPUT_RESERVE;
  const safe = Math.floor(cw * (1 - CONTEXT_SAFETY)) - reserve;
  return Math.max(256, safe);
}
