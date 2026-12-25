import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/shared/constants';
import { mergeConfig } from '../src/storage/config';

describe('mergeConfig', () => {
  it('fills missing fields from defaults', () => {
    const merged = mergeConfig({ llm: { model: 'deepseek-chat' } });
    expect(merged.llm.model).toBe('deepseek-chat');
    expect(merged.llm.maxTokens).toBe(DEFAULT_CONFIG.llm.maxTokens);
    expect(merged.llm.maxTokens).toBe(4096);
    expect(merged.version).toBe(DEFAULT_CONFIG.version);
  });

  it('lifts the old 1024 maxTokens default for pre-v4 configs', () => {
    const old = {
      version: 3,
      llm: {
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'k',
        model: 'deepseek-chat',
        temperature: 0.7,
        maxTokens: 1024,
        contextWindow: 0,
      },
    };
    expect(mergeConfig(old).llm.maxTokens).toBe(4096);
    expect(mergeConfig({ llm: { maxTokens: 1024 } }).llm.maxTokens).toBe(4096);
  });

  it('keeps explicit non-default limits, including 1024 saved in v4', () => {
    expect(mergeConfig({ version: 4, llm: { maxTokens: 1024 } }).llm.maxTokens).toBe(1024);
    expect(mergeConfig({ version: 3, llm: { maxTokens: 8192 } }).llm.maxTokens).toBe(8192);
    expect(mergeConfig({ version: 3, llm: { maxTokens: 0 } }).llm.maxTokens).toBe(0);
  });

  it('drops the removed closeBehavior preference from stored ui prefs', () => {
    const merged = mergeConfig({
      ui: { closeBehavior: 'clear', autoPopup: false, speechEnabled: true },
    });
    expect('closeBehavior' in merged.ui).toBe(false);
    expect(merged.ui.autoPopup).toBe(false);
    expect(merged.ui.speechEnabled).toBe(true);
  });
});
