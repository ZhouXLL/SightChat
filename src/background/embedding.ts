import { ApiError } from '../shared/errors';
import type { EmbeddingConfig } from '../shared/types';
import { normalizeEmbeddingUrl } from '../shared/url';

export interface EmbedResult {
  vectors: Float32Array[];
  model: string;
  dim: number;
}

interface OffscreenEmbedResponse {
  ok: boolean;
  vectors?: number[][];
  dim?: number;
  model?: string;
  error?: string;
}

let creatingOffscreen: Promise<void> | null = null;

/**
 * Local transformers.js embeddings MUST run in an offscreen document, not in
 * the service worker: ONNX runtime needs DOM/worker primitives and (for
 * multi-threading) cross-origin isolation, neither available in a SW.
 */
async function ensureOffscreen(): Promise<void> {
  if (await chrome.offscreen.hasDocument()) return;
  if (!creatingOffscreen) {
    creatingOffscreen = chrome.offscreen
      .createDocument({
        url: 'offscreen.html',
        reasons: [chrome.offscreen.Reason.WORKERS],
        justification: 'Run the local embedding model (ONNX/WASM) outside the service worker.',
      })
      .catch((err: unknown) => {
        // Racing createDocument calls throw "Only a single offscreen document may be created".
        if (!(err instanceof Error) || !/single offscreen/i.test(err.message)) throw err;
      })
      .finally(() => {
        creatingOffscreen = null;
      });
  }
  await creatingOffscreen;
}

export async function embedTexts(
  config: EmbeddingConfig,
  texts: string[],
  signal?: AbortSignal,
): Promise<EmbedResult> {
  if (texts.length === 0) return { vectors: [], model: '', dim: 0 };
  if (config.provider === 'local') return embedLocal(config, texts);
  return embedViaApi(config, texts, signal);
}

async function embedViaApi(
  config: EmbeddingConfig,
  texts: string[],
  signal?: AbortSignal,
): Promise<EmbedResult> {
  const url = normalizeEmbeddingUrl(config.baseUrl);
  if (!url) throw new ApiError('bad_embedding_url', 'Embedding 接口地址无效');
  if (!config.model.trim()) throw new ApiError('bad_embedding_model', '未填写 Embedding 模型名称');

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (config.apiKey.trim()) headers.Authorization = `Bearer ${config.apiKey.trim()}`;

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model: config.model.trim(), input: texts }),
    signal,
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new ApiError(`embed_http_${res.status}`, detail.slice(0, 500) || `HTTP ${res.status}`);
  }
  const data: unknown = await res.json();
  const arr = (data as { data?: unknown }).data;
  if (!Array.isArray(arr)) throw new ApiError('embed_bad_response', 'Embedding 响应缺少 data 数组');
  const rows = arr
    .map((item) =>
      item && typeof item === 'object' ? (item as { embedding?: unknown }).embedding : undefined,
    )
    .filter((e): e is number[] => Array.isArray(e));
  if (rows.length !== texts.length)
    throw new ApiError('embed_bad_response', 'Embedding 返回数量与输入数量不一致');
  const vectors = rows.map((row) => Float32Array.from(row));
  const dim = vectors[0]?.length ?? 0;
  if (dim === 0 || vectors.some((v) => v.length !== dim))
    throw new ApiError('embed_bad_response', 'Embedding 向量维度不一致');
  return { vectors, model: config.model.trim(), dim };
}

async function embedLocal(config: EmbeddingConfig, texts: string[]): Promise<EmbedResult> {
  if (!config.localModel.trim()) throw new ApiError('bad_embedding_model', '未选择本地 Embedding 模型');
  await ensureOffscreen();
  const response = (await chrome.runtime.sendMessage({
    target: 'offscreen',
    t: 'embed',
    texts,
    model: config.localModel.trim(),
    mirror: config.localMirror.trim(),
  })) as OffscreenEmbedResponse | undefined;
  if (!response || !response.ok || !response.vectors) {
    throw new ApiError(
      'local_embed_failed',
      response?.error ?? '本地 Embedding 失败（模型可能尚未下载完成）',
    );
  }
  const vectors = response.vectors.map((v) => Float32Array.from(v));
  const dim = response.dim ?? vectors[0]?.length ?? 0;
  return { vectors, model: response.model ?? config.localModel.trim(), dim };
}
