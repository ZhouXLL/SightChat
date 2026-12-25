import { CONFIG_KEY, DEFAULT_CONFIG } from '../shared/constants';
import { normalizeChatUrl, normalizeEmbeddingUrl } from '../shared/url';
import type { AppConfig, PublicConfig } from '../shared/types';

/** Deep-merge stored config with defaults so older/partial configs stay usable. */
export function mergeConfig(raw: unknown): AppConfig {
  const base = structuredClone(DEFAULT_CONFIG);
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<AppConfig>;
  const llm = { ...base.llm, ...(r.llm ?? {}) };
  // v4: the old 1024-token default cut long answers off; lift configs still on it.
  const storedVersion = typeof r.version === 'number' ? r.version : 0;
  if (storedVersion < 4 && llm.maxTokens === 1024) llm.maxTokens = base.llm.maxTokens;
  // `closeBehavior` is gone: closing the panel only hides it, sessions are
  // deleted explicitly from the session bar.
  const uiRaw: Record<string, unknown> = { ...base.ui, ...(r.ui ?? {}) };
  delete uiRaw.closeBehavior;
  const embedding = { ...base.embedding, ...(r.embedding ?? {}) };
  const ui = uiRaw as unknown as AppConfig['ui'];
  return {
    ...base,
    ...r,
    llm,
    embedding,
    systemPrompt:
      typeof r.systemPrompt === 'string' && r.systemPrompt.trim() ? r.systemPrompt : base.systemPrompt,
    ui,
    version: base.version,
  };
}

export async function loadConfig(): Promise<AppConfig> {
  const got = await chrome.storage.local.get(CONFIG_KEY);
  return mergeConfig(got[CONFIG_KEY]);
}

export async function saveConfig(config: AppConfig): Promise<void> {
  await chrome.storage.local.set({ [CONFIG_KEY]: config });
}

export function hasLlm(config: AppConfig): boolean {
  const url = normalizeChatUrl(config.llm.baseUrl);
  return Boolean(
    url && config.llm.model.trim() && (config.llm.apiKey.trim() || isLocalEndpoint(config.llm.baseUrl)),
  );
}

export function embeddingReady(config: AppConfig): boolean {
  const e = config.embedding;
  if (e.provider === 'local') return Boolean(e.localModel.trim());
  return Boolean(
    normalizeEmbeddingUrl(e.baseUrl) && e.model.trim() && (e.apiKey.trim() || isLocalEndpoint(e.baseUrl)),
  );
}

export function isLocalEndpoint(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(url.trim());
}

/** Config subset that is safe to hand to content scripts (never includes secrets). */
export function toPublicConfig(config: AppConfig): PublicConfig {
  return {
    configured: hasLlm(config),
    model: config.llm.model,
    embeddingKind: config.embedding.provider,
    embeddingReady: embeddingReady(config),
    speechEnabled: config.ui.speechEnabled,
    speechLang: config.ui.speechLang,
    includePageUrl: config.ui.includePageUrl,
    autoExtract: config.ui.autoExtract,
    extractEveryN: config.ui.extractEveryN,
    autoPopup: config.ui.autoPopup,
    systemPrompt: config.systemPrompt,
    hasLlm: hasLlm(config),
  };
}
