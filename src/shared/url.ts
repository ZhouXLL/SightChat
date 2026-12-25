/**
 * Base URL normalization.
 *
 * Users type whatever their provider shows them: `https://api.openai.com`,
 * `https://api.openai.com/v1`, or the full `.../v1/chat/completions`.
 * Missing `/v1` is the single most common BYOK bug (silent 404), so every
 * request URL goes through these helpers.
 */

export function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function trimSlashes(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

/** Normalize a chat-completions endpoint URL. Returns '' when input is not http(s). */
export function normalizeChatUrl(input: string): string {
  const base = trimSlashes(input);
  if (!base || !isHttpUrl(base)) return '';
  if (/\/chat\/completions$/i.test(base)) return base;
  if (/\/v\d+$/i.test(base)) return `${base}/chat/completions`;
  return `${base}/v1/chat/completions`;
}

/** Normalize an embeddings endpoint URL. Returns '' when input is not http(s). */
export function normalizeEmbeddingUrl(input: string): string {
  const base = trimSlashes(input);
  if (!base || !isHttpUrl(base)) return '';
  if (/\/embeddings$/i.test(base)) return base;
  if (/\/v\d+$/i.test(base)) return `${base}/embeddings`;
  return `${base}/v1/embeddings`;
}

/** Extract the origin to request a host permission for, or null. */
export function originOf(input: string): string | null {
  const raw = trimSlashes(input);
  if (!raw || !isHttpUrl(raw)) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

/** `https://api.openai.com` → `https://api.openai.com/*` (for chrome.permissions). */
export function originPattern(input: string): string | null {
  const origin = originOf(input);
  return origin ? `${origin}/*` : null;
}
