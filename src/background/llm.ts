import { ApiError } from '../shared/errors';
import type { LlmConfig } from '../shared/types';
import { normalizeChatUrl } from '../shared/url';

export type WirePart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
export interface WireMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | WirePart[];
}

export interface ChatResult {
  text: string;
  reasoning: string;
  finishReason: string;
}

export interface Delta {
  text?: string;
  reasoning?: string;
}

const IMAGE_REJECTION_RE =
  /(?:image_url|image|vision|multimodal|multi-modal|图片)[\s\S]{0,80}?(?:not\s+support|unsupport|not\s+allow|only\s+support|unknown\s+variant|invalid\s+content|cannot\s+be|not\s+available)|(?:not\s+support|unsupport|does\s+not\s+support|doesn't\s+support|only\s+supports?)[\s\S]{0,40}?(?:image|vision|multimodal|image_url)|unknown\s+variant[\s\S]{0,24}?(?:image_url|image|vision|multimodal)/i;

const CONTEXT_OVERFLOW_RE =
  /(?:context[_\s-]?length|maximum\s+context|context\s+window|too\s+many\s+tokens|token\s+limit|prompt\s+is\s+too\s+long|input\s+is\s+too\s+long|request\s+too\s+large|reduce\s+(?:the\s+)?length|context_length_exceeded|range\s+of\s+input\s+length|maximum\s+prompt|长度超过|超过.{0,8}(?:长度|token|上限))/i;

interface ParamSupport {
  temperatureOk: boolean;
  maxTokensOk: boolean;
}
/** Remember which optional request fields a model rejects to avoid 400 retries on every turn. */
const paramSupport = new Map<string, ParamSupport>();

/** True when a provider's HTTP 400 body says the model does not accept image parts. */
export function looksLikeImageRejection(detail: string): boolean {
  return IMAGE_REJECTION_RE.test(detail);
}

/** True when a provider's HTTP 400 body says the assembled prompt exceeds the context window. */
export function looksLikeContextOverflow(detail: string): boolean {
  return CONTEXT_OVERFLOW_RE.test(detail);
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

async function safeText(res: Response): Promise<string> {
  try {
    return extractErrorMessage((await res.text()).slice(0, 4000));
  } catch {
    return '';
  }
}

/** Providers usually wrap failures as `{error:{message}}`; show that line instead of raw JSON. */
export function extractErrorMessage(raw: string): string {
  const text = raw.trim();
  if (!text) return '';
  try {
    const parsed: unknown = JSON.parse(text);
    if (isObj(parsed)) {
      const err = parsed.error;
      if (isObj(err) && typeof err.message === 'string' && err.message.trim()) {
        return err.message.trim().slice(0, 400);
      }
      if (typeof parsed.message === 'string' && parsed.message.trim()) {
        return parsed.message.trim().slice(0, 400);
      }
    }
  } catch {
    /* plain-text or HTML error body */
  }
  return text.slice(0, 400);
}

function readDelta(payload: unknown): { text: string; reasoning: string; finishReason: string } {
  const out = { text: '', reasoning: '', finishReason: '' };
  if (!isObj(payload)) return out;
  const choices = payload.choices;
  if (!Array.isArray(choices) || choices.length === 0) return out;
  const choice = choices[0];
  if (!isObj(choice)) return out;
  if (typeof choice.finish_reason === 'string' && choice.finish_reason)
    out.finishReason = choice.finish_reason;
  const delta = isObj(choice.delta) ? choice.delta : isObj(choice.message) ? choice.message : null;
  if (!delta) return out;
  if (typeof delta.content === 'string') out.text = delta.content;
  if (typeof delta.reasoning_content === 'string') out.reasoning = delta.reasoning_content;
  else if (typeof delta.reasoning === 'string') out.reasoning = delta.reasoning;
  return out;
}

/**
 * Streams a chat completion over SSE.
 * Normalizes provider differences: `delta.content`, `delta.reasoning_content`,
 * and non-streaming JSON bodies (`message.content`) all funnel into `onDelta`.
 */
export async function streamChat(
  config: LlmConfig,
  messages: WireMessage[],
  signal: AbortSignal,
  onDelta: (delta: Delta) => void,
): Promise<ChatResult> {
  const url = normalizeChatUrl(config.baseUrl);
  if (!url) throw new ApiError('bad_url', '接口地址无效，请填写 http(s) 开头的地址');
  if (!config.model.trim()) throw new ApiError('bad_model', '未填写模型名称');

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (config.apiKey.trim()) headers.Authorization = `Bearer ${config.apiKey.trim()}`;

  const buildBody = (withTemperature: boolean, withMaxTokens: boolean): string => {
    const body: Record<string, unknown> = {
      model: config.model.trim(),
      messages,
      stream: true,
    };
    const maxTokens = Math.floor(config.maxTokens || 0);
    if (withMaxTokens && maxTokens > 0) body.max_tokens = Math.max(16, maxTokens);
    if (withTemperature) body.temperature = config.temperature;
    return JSON.stringify(body);
  };

  const cacheKey = `${url}|${config.model.trim()}`;
  const support = paramSupport.get(cacheKey) ?? { temperatureOk: true, maxTokensOk: true };
  let withTemperature = support.temperatureOk;
  let withMaxTokens = support.maxTokensOk && Math.floor(config.maxTokens || 0) > 0;
  let res: Response;
  // Some reasoning models reject `temperature`; newer OpenAI models reject
  // `max_tokens` (they want max_completion_tokens). Drop whichever is refused
  // and retry (at most once per parameter), remembering the result per model.
  for (let attempt = 0; ; attempt++) {
    res = await fetch(url, {
      method: 'POST',
      headers,
      body: buildBody(withTemperature, withMaxTokens),
      signal,
    });
    if (res.status !== 400) break;
    const detail = await safeText(res);
    const dropTemp = withTemperature && /temperature/i.test(detail);
    const dropMax = withMaxTokens && /max_tokens|max_completion_tokens|max_output_tokens/i.test(detail);
    if (!dropTemp && !dropMax) throw new ApiError('http_400', detail || 'Bad Request');
    if (attempt >= 2) throw new ApiError('http_400', detail || 'Bad Request');
    if (dropTemp) {
      withTemperature = false;
      support.temperatureOk = false;
    }
    if (dropMax) {
      withMaxTokens = false;
      support.maxTokensOk = false;
    }
    paramSupport.set(cacheKey, support);
  }
  if (!res.ok) {
    const detail = await safeText(res);
    throw new ApiError(`http_${res.status}`, detail || `HTTP ${res.status}`);
  }

  const contentType = res.headers.get('content-type') ?? '';
  if (!res.body || !contentType.includes('text/event-stream')) {
    // Fallback: provider ignored stream:true and returned a plain JSON body.
    const data: unknown = await res.json();
    const parsed = readDelta({ choices: isObj(data) && Array.isArray(data.choices) ? data.choices : [] });
    if (parsed.text) onDelta({ text: parsed.text });
    if (parsed.reasoning) onDelta({ reasoning: parsed.reasoning });
    return { text: parsed.text, reasoning: parsed.reasoning, finishReason: parsed.finishReason || 'stop' };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let reasoning = '';
  let finishReason = '';

  const handleLine = (rawLine: string): boolean => {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) return false;
    const payload = line.slice(5).trim();
    if (!payload) return false;
    if (payload === '[DONE]') {
      finishReason = finishReason || 'stop';
      return true;
    }
    let json: unknown;
    try {
      json = JSON.parse(payload);
    } catch {
      return false;
    }
    const d = readDelta(json);
    if (d.text) {
      text += d.text;
      onDelta({ text: d.text });
    }
    if (d.reasoning) {
      reasoning += d.reasoning;
      onDelta({ reasoning: d.reasoning });
    }
    if (d.finishReason) finishReason = d.finishReason;
    return false;
  };

  try {
    let done = false;
    while (!done) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        if (handleLine(line)) {
          done = true;
          break;
        }
      }
    }
    if (!done && buffer.trim()) handleLine(buffer);
  } finally {
    try {
      reader.releaseLock();
    } catch {
      /* already released */
    }
  }

  return { text, reasoning, finishReason: finishReason || 'stop' };
}
