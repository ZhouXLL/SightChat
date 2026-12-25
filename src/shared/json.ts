/**
 * Tolerant JSON extraction for LLM outputs.
 * Some OpenAI-compatible endpoints ignore `response_format`, wrap JSON in code
 * fences, or prepend prose. We try strict parse, then fenced block, then the
 * first balanced object. Returns null when nothing parses (caller must drop it).
 */
export function extractJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const strict = tryParse(trimmed);
  if (strict) return strict;

  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fence) {
    const parsed = tryParse(fence[1].trim());
    if (parsed) return parsed;
  }

  const start = trimmed.indexOf('{');
  if (start < 0) return null;
  const end = findBalancedEnd(trimmed, start);
  if (end < 0) return null;
  return tryParse(trimmed.slice(start, end + 1));
}

function tryParse(raw: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(raw);
    return isPlainObject(value) ? value : null;
  } catch {
    return null;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Scan from the opening `{` to its matching `}`, respecting strings and escapes. */
function findBalancedEnd(src: string, start: number): number {
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < src.length; i++) {
    const ch = src[i];
    if (inString) {
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Simple stable-ish string hash (FNV-1a 32-bit) for dedupe / import checks. */
export function hashText(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
