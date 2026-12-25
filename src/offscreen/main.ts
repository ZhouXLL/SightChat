/**
 * Offscreen document: hosts the local transformers.js embedding model.
 *
 * Why here and not in the service worker?
 *   ONNX runtime (wasm) needs a DOM-like context, and multi-threaded wasm needs
 *   cross-origin isolation (SharedArrayBuffer) which a service worker does not
 *   have. The SW proxies every local embedding call to this document via
 *   chrome.runtime.sendMessage.
 */
import { env, pipeline } from '@huggingface/transformers';

type Extractor = (
  texts: string[],
  options: { pooling: 'mean'; normalize: boolean },
) => Promise<{ tolist(): number[][] }>;

interface EmbedRequest {
  target: 'offscreen';
  t: 'embed';
  texts: string[];
  model: string;
  mirror: string;
}

interface EmbedResponse {
  ok: boolean;
  vectors?: number[][];
  dim?: number;
  model?: string;
  error?: string;
}

let extractor: Extractor | null = null;
let currentKey = '';
let loading: Promise<Extractor> | null = null;

async function getExtractor(model: string, mirror: string): Promise<Extractor> {
  const key = `${model}@${mirror}`;
  if (extractor && currentKey === key) return extractor;
  if (loading) {
    try {
      await loading;
    } catch {
      /* retry below */
    }
    if (extractor && currentKey === key) return extractor;
  }

  currentKey = key;
  extractor = null;
  env.allowLocalModels = false;
  env.useBrowserCache = true;
  env.remoteHost = mirror || 'https://huggingface.co';
  const backends = env.backends as unknown as { onnx?: { wasm?: { wasmPaths?: string } } };
  if (backends.onnx?.wasm) backends.onnx.wasm.wasmPaths = chrome.runtime.getURL('ort/');

  loading = (async () => {
    const pipe = await pipeline('feature-extraction', model, { dtype: 'q8' });
    const ex = pipe as unknown as Extractor;
    extractor = ex;
    return ex;
  })();
  try {
    return await loading;
  } finally {
    loading = null;
  }
}

async function handleEmbed(req: EmbedRequest): Promise<EmbedResponse> {
  try {
    const ex = await getExtractor(req.model, req.mirror);
    const output = await ex(req.texts, { pooling: 'mean', normalize: true });
    const vectors = output.tolist();
    const dim = vectors[0]?.length ?? 0;
    if (vectors.length !== req.texts.length || dim === 0) {
      return { ok: false, error: '本地模型返回的向量数量或维度异常' };
    }
    return { ok: true, vectors, dim, model: req.model };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  const req = message as EmbedRequest | undefined;
  if (!req || typeof req !== 'object' || req.target !== 'offscreen' || req.t !== 'embed') return undefined;
  void handleEmbed(req).then(sendResponse);
  return true;
});
