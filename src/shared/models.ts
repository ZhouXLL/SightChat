import { UNKNOWN_CONTEXT_WINDOW } from './constants';

export interface ProviderTemplate {
  id: string;
  label: string;
  /** Base URL prefill; chat/embeddings endpoints are derived by the URL normalizer. */
  baseUrl: string;
  defaultModel: string;
  models: string[];
  needsKey: boolean;
  embedding: { baseUrl: string; model: string; needsKey: boolean };
}

export const PROVIDER_TEMPLATES: ProviderTemplate[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
    needsKey: true,
    embedding: { baseUrl: 'https://api.openai.com/v1', model: 'text-embedding-3-small', needsKey: true },
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    needsKey: true,
    embedding: { baseUrl: '', model: '', needsKey: true },
  },
  {
    id: 'siliconflow',
    label: '硅基流动 SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'Qwen/Qwen2.5-7B-Instruct',
    models: ['Qwen/Qwen2.5-7B-Instruct', 'deepseek-ai/DeepSeek-V3'],
    needsKey: true,
    embedding: { baseUrl: 'https://api.siliconflow.cn/v1', model: 'BAAI/bge-m3', needsKey: true },
  },
  {
    id: 'zhipu',
    label: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-flash',
    models: ['glm-4-flash', 'glm-4-plus'],
    needsKey: true,
    embedding: { baseUrl: '', model: '', needsKey: true },
  },
  {
    id: 'moonshot',
    label: 'Kimi (Moonshot)',
    baseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'moonshot-v1-8k',
    models: ['moonshot-v1-8k', 'moonshot-v1-32k'],
    needsKey: true,
    embedding: { baseUrl: '', model: '', needsKey: true },
  },
  {
    id: 'ollama',
    label: 'Ollama（本地）',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen2.5:7b',
    models: ['qwen2.5:7b', 'llama3.1:8b'],
    needsKey: false,
    embedding: { baseUrl: 'http://localhost:11434/v1', model: 'nomic-embed-text', needsKey: false },
  },
  {
    id: 'custom',
    label: '自定义',
    baseUrl: '',
    defaultModel: '',
    models: [],
    needsKey: true,
    embedding: { baseUrl: '', model: '', needsKey: true },
  },
];

export interface ModelCapability {
  pattern: RegExp;
  contextWindow: number;
  vision: boolean;
  label: string;
}

export const MODEL_CAPABILITIES: ModelCapability[] = [
  { pattern: /^gpt-(4o|4\.1|4\.5|4-turbo|5)/i, contextWindow: 128000, vision: true, label: 'GPT-4o/4.1/5' },
  { pattern: /^gpt-3\.5/i, contextWindow: 16385, vision: false, label: 'GPT-3.5' },
  { pattern: /^o[134](-mini)?$/i, contextWindow: 128000, vision: true, label: 'OpenAI o-series' },
  { pattern: /^deepseek-reasoner/i, contextWindow: 64000, vision: false, label: 'DeepSeek R1' },
  { pattern: /^deepseek-(chat|v3)/i, contextWindow: 64000, vision: false, label: 'DeepSeek V3' },
  { pattern: /deepseek-(vl|v2\.5|ocr)/i, contextWindow: 64000, vision: true, label: 'DeepSeek VL' },
  { pattern: /^glm-4v/i, contextWindow: 128000, vision: true, label: 'GLM-4V' },
  { pattern: /^glm-4/i, contextWindow: 128000, vision: false, label: 'GLM-4' },
  { pattern: /^glm-z1/i, contextWindow: 128000, vision: false, label: 'GLM-Z1' },
  { pattern: /^qwen.*vl|^qvq/i, contextWindow: 128000, vision: true, label: 'Qwen-VL' },
  {
    pattern: /^qwen3|^qwen[-_.]?max|^qwen[-_.]?plus|^qwen2\.5/i,
    contextWindow: 128000,
    vision: false,
    label: 'Qwen',
  },
  { pattern: /^moonshot-v1-8k/i, contextWindow: 8192, vision: false, label: 'Moonshot 8K' },
  { pattern: /^moonshot-v1-32k/i, contextWindow: 32768, vision: false, label: 'Moonshot 32K' },
  { pattern: /^moonshot-v1-128k/i, contextWindow: 131072, vision: false, label: 'Moonshot 128K' },
  { pattern: /^claude/i, contextWindow: 200000, vision: true, label: 'Claude' },
  { pattern: /^gemini/i, contextWindow: 1000000, vision: true, label: 'Gemini' },
  { pattern: /^llama-?3\.[123]|^llama3/i, contextWindow: 131072, vision: false, label: 'Llama 3' },
];

export interface ModelInfo {
  matched: boolean;
  contextWindow: number;
  /** true/false when known, null when the model is unknown ("未确认"). */
  vision: boolean | null;
  label: string;
}

export function lookupModel(model: string): ModelInfo {
  const name = extractModelSegment(model);
  for (const cap of MODEL_CAPABILITIES) {
    if (cap.pattern.test(name)) {
      return { matched: true, contextWindow: cap.contextWindow, vision: cap.vision, label: cap.label };
    }
  }
  return { matched: false, contextWindow: UNKNOWN_CONTEXT_WINDOW, vision: null, label: '未知模型' };
}

/** Handles provider prefixes like `Qwen/Qwen2.5-7B-Instruct` or `openai/gpt-4o-mini`. */
function extractModelSegment(model: string): string {
  const idx = model.lastIndexOf('/');
  return idx >= 0 ? model.slice(idx + 1) : model;
}

export const FALLBACK_CONTEXT_WINDOW = UNKNOWN_CONTEXT_WINDOW;
