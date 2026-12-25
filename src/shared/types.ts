export type Role = 'system' | 'user' | 'assistant';

export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  url: string;
  pageTitle: string;
  summary: string;
  /** The round up to which `summary` already covers (for incremental summarization). */
  summaryThroughRound: number;
  messageCount: number;
  memoryCount: number;
}

export interface InjectedMeta {
  memoryCount: number;
  memoryIds: string[];
  memoryTokens: number;
  droppedMemories: number;
  droppedRounds: number;
  profileIncluded: boolean;
  summaryIncluded: boolean;
  selectionTokens: number;
  selectionTruncated: boolean;
  promptTokensEst: number;
  budgetTokens: number;
}

export interface Message {
  id: string;
  conversationId: string;
  round: number;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  assets: string[];
  tokens: number;
  createdAt: number;
  finishReason?: string;
  truncated?: boolean;
  injected?: InjectedMeta;
  error?: string;
}

export interface MemoryRecord {
  id: string;
  conversationId: string;
  text: string;
  vector: Float32Array;
  model: string;
  dim: number;
  tags: string[];
  importance: number;
  createdAt: number;
  updatedAt: number;
  lastUsedAt: number;
  recallCount: number;
}

export interface ProfileRecord {
  conversationId: string;
  summary: string;
  fields: Record<string, string>;
  updatedAt: number;
  lastMergedAt: number;
}

export interface AssetRecord {
  id: string;
  conversationId: string;
  blob: Blob;
  mime: string;
  width: number;
  height: number;
  bytes: number;
  createdAt: number;
}

export type JobStatus = 'pending' | 'running' | 'done' | 'failed' | 'cancelled';

export interface JobPayload {
  round?: number;
  userText?: string;
  assistantText?: string;
  selection?: string;
  fromRound?: number;
  toRound?: number;
}

export interface JobRecord {
  id: string;
  conversationId: string;
  type: 'extract' | 'summary' | 'profile';
  status: JobStatus;
  payload: JobPayload;
  attempts: number;
  createdAt: number;
  updatedAt: number;
  error?: string;
}

/* ---------- configuration ---------- */

export type EmbeddingProviderKind = 'api' | 'local';
export type CloseBehavior = 'ask' | 'keep' | 'clear';

export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  maxTokens: number;
  /** 0 = auto (use model preset, fallback 8192). */
  contextWindow: number;
}

export interface EmbeddingConfig {
  provider: EmbeddingProviderKind;
  baseUrl: string;
  apiKey: string;
  model: string;
  localModel: string;
  localMirror: string;
}

export interface UiPrefs {
  closeBehavior: CloseBehavior;
  autoExtract: boolean;
  extractEveryN: number;
  speechEnabled: boolean;
  speechLang: string;
  includePageUrl: boolean;
  onboarded: boolean;
  summaryEnabled: boolean;
  /** Auto-open the panel when the user selects text on a page. */
  autoPopup: boolean;
}

export interface AppConfig {
  version: number;
  llm: LlmConfig;
  embedding: EmbeddingConfig;
  systemPrompt: string;
  ui: UiPrefs;
}

export interface PublicConfig {
  configured: boolean;
  model: string;
  embeddingKind: 'api' | 'local';
  embeddingReady: boolean;
  speechEnabled: boolean;
  speechLang: string;
  includePageUrl: boolean;
  autoExtract: boolean;
  extractEveryN: number;
  closeBehavior: CloseBehavior;
  autoPopup: boolean;
  systemPrompt: string;
  hasLlm: boolean;
}

export interface SessionsDetail {
  conversation: Conversation;
  messages: Message[];
  profile: ProfileRecord | null;
  pendingJobs: number;
}
