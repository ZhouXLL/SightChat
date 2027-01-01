import type { AppConfig } from './types';

export const APP_NAME = 'SightChat';
export const CONFIG_KEY = 'sightchat.config';
export const PORT_NAME = 'sightchat.port';
export const DB_NAME = 'sightchat';
export const DB_VERSION = 3;

/** Short-term window: 10 rounds (20 raw messages). */
export const SHORT_TERM_ROUNDS = 10;
/** Always keep at least the latest N rounds when trimming history. */
export const MIN_KEEP_ROUNDS = 2;

export const MAX_SELECTION_CHARS = 4000;
export const SELECTION_MAX_TOKENS = 2000;
export const SCREENSHOT_MAX_DIM = 1536;

export const MEMORY_TOPK = 5;
export const MEMORY_MIN_SIM = 0.3;
export const MEMORY_DEDUP_SIM = 0.92;
export const MEMORY_RECALL_WEIGHT = 0.85;
export const MEMORY_FRESH_WEIGHT = 0.15;
/** recency half-life in days */
export const MEMORY_HALF_LIFE_DAYS = 30;

export const PROFILE_MAX_TOKENS = 400;
export const SUMMARY_MAX_TOKENS = 300;
export const EXTRACT_MAX_ITEMS = 3;
export const EXTRACT_MAX_CHARS = 200;
export const PROFILE_MERGE_EVERY_ROUNDS = 20;

export const IMAGE_TOKEN_EST = 765;
export const CONTEXT_SAFETY = 0.15;
export const UNKNOWN_CONTEXT_WINDOW = 8192;

export const TEST_TIMEOUT_MS = 20000;
/** Recall sits on the critical path before the LLM request, so fail fast. */
export const RECALL_TIMEOUT_MS = 3000;
/** Background jobs yield to the user's chat for this long after the last run. */
export const JOB_IDLE_DELAY_MS = 6000;
export const CHAT_REQUEST_TIMEOUT_MS = 120000;
export const EXTRACT_TIMEOUT_MS = 60000;

export const DEFAULT_SYSTEM_PROMPT =
  '你是 SightChat，一个嵌入在浏览器里的 AI 助手。' +
  '回答要准确、简洁、结构清晰，默认使用简体中文（除非用户使用其他语言提问）。' +
  '用户可能会附上划选的网页文本，请优先围绕这段文本回答。' +
  '如果上下文里提供了用户画像或长期记忆，请自然地利用它们，但不要编造记忆中没有的信息。';

export const DEFAULT_CONFIG: AppConfig = {
  version: 4,
  llm: {
    baseUrl: '',
    apiKey: '',
    model: '',
    temperature: 0.7,
    maxTokens: 4096,
    contextWindow: 0,
  },
  embedding: {
    provider: 'local',
    baseUrl: '',
    apiKey: '',
    model: '',
    localModel: 'Xenova/all-MiniLM-L6-v2',
    localMirror: '',
  },
  systemPrompt: DEFAULT_SYSTEM_PROMPT,
  ui: {
    autoExtract: true,
    extractEveryN: 2,
    speechEnabled: true,
    speechLang: 'zh-CN',
    includePageUrl: true,
    onboarded: false,
    summaryEnabled: true,
    autoPopup: true,
  },
};
