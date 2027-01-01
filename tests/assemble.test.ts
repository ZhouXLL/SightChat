import { describe, expect, it } from 'vitest';
import { assembleContext, roundsFromMessages, type HistoryRound } from '../src/memory/assemble';
import type { ScoredMemory } from '../src/memory/recall';
import { promptBudget } from '../src/shared/tokens';
import type { MemoryRecord, Message, ProfileRecord } from '../src/shared/types';

function scored(id: string, text: string, score: number): ScoredMemory {
  const memory: MemoryRecord = {
    id,
    conversationId: 'c1',
    text,
    vector: new Float32Array([1, 0]),
    model: 'm',
    dim: 2,
    tags: [],
    importance: 0.5,
    createdAt: 0,
    updatedAt: 0,
    lastUsedAt: 0,
    recallCount: 0,
  };
  return { memory, similarity: score, score };
}

const baseProfile: ProfileRecord = {
  conversationId: 'c1',
  summary: '',
  fields: { interests: 'Rust, AI' },
  updatedAt: 0,
  lastMergedAt: 0,
};

describe('assembleContext', () => {
  it('includes every section when the budget is comfortable', () => {
    const out = assembleContext({
      systemPrompt: 'sys',
      profile: baseProfile,
      memories: [scored('m1', '用户喜欢 Rust', 0.9), scored('m2', '用户住在北京', 0.8)],
      summary: '之前聊了 A',
      selection: 'hello selection',
      history: [
        { round: 1, user: 'u1', assistant: 'a1' },
        { round: 2, user: 'u2', assistant: 'a2' },
      ],
      userText: 'question',
      imageCount: 0,
      contextWindow: 128000,
      maxTokens: 1024,
    });
    expect(out.meta.memoryCount).toBe(2);
    expect(out.meta.droppedMemories).toBe(0);
    expect(out.history).toHaveLength(2);
    expect(out.systemText).toContain('<long_term_memory>');
    expect(out.systemText).toContain('用户喜欢 Rust');
    expect(out.systemText).toContain('<user_profile>');
    expect(out.systemText).toContain('<conversation_summary>');
    expect(out.selectionText).toContain('hello selection');
    expect(out.meta.selectionTruncated).toBe(false);
    expect(out.meta.budgetTokens).toBe(promptBudget(128000, 1024));
    expect(out.meta.promptTokensEst).toBeLessThanOrEqual(out.meta.budgetTokens);
  });

  it('keeps the stable system prefix unchanged when profile or recalled memories change', () => {
    const base = {
      systemPrompt: 'sys',
      summary: '之前聊了 A',
      selection: '',
      history: [],
      userText: 'question',
      imageCount: 0,
      contextWindow: 128000,
      maxTokens: 1024,
    };
    const a = assembleContext({
      ...base,
      profile: baseProfile,
      memories: [scored('m1', '旧记忆', 0.9)],
    });
    const b = assembleContext({
      ...base,
      profile: { ...baseProfile, fields: { interests: 'Go' } },
      memories: [scored('m2', '新记忆', 0.8)],
    });
    const stablePrefix = 'sys\n\n<conversation_summary>\n之前聊了 A\n</conversation_summary>';
    expect(a.systemText.startsWith(stablePrefix)).toBe(true);
    expect(b.systemText.startsWith(stablePrefix)).toBe(true);
    expect(a.systemText.indexOf('<user_profile>')).toBeLessThan(a.systemText.indexOf('<long_term_memory>'));
  });

  it('drops the oldest rounds first while always keeping the latest 2', () => {
    const budget = promptBudget(1000, 200); // 650
    expect(budget).toBe(650);
    const long = 'a'.repeat(200); // 50 tokens, round costs 50 + 50 + 8 = 108
    const history: HistoryRound[] = Array.from({ length: 10 }, (_, i) => ({
      round: i + 1,
      user: long,
      assistant: long,
    }));
    const out = assembleContext({
      systemPrompt: 'sys',
      profile: null,
      memories: [],
      summary: '',
      selection: '',
      history,
      userText: 'q',
      imageCount: 0,
      contextWindow: 1000,
      maxTokens: 200,
    });
    expect(out.history).toHaveLength(6);
    expect(out.meta.droppedRounds).toBe(4);
    expect(out.history[out.history.length - 1].round).toBe(10);
    expect(out.meta.promptTokensEst).toBeLessThanOrEqual(budget);
  });

  it('drops lowest-score memories when they do not fit', () => {
    const budget = promptBudget(1000, 200); // 650
    const round = { round: 1, user: 'u'.repeat(100), assistant: 'u'.repeat(100) }; // 25 + 25 + 8 = 58
    const memories = Array.from({ length: 5 }, (_, i) => scored(`m${i}`, 'b'.repeat(400), 1 - i * 0.1)); // 104 each
    const out = assembleContext({
      systemPrompt: 'sys',
      profile: null,
      memories,
      summary: '',
      selection: '',
      history: [round, round, round],
      userText: 'q',
      imageCount: 0,
      contextWindow: 1000,
      maxTokens: 200,
    });
    expect(out.meta.memoryCount).toBe(4);
    expect(out.meta.droppedMemories).toBe(1);
    expect(out.meta.memoryIds).toEqual(['m0', 'm1', 'm2', 'm3']);
    expect(out.meta.promptTokensEst).toBeLessThanOrEqual(budget);
  });

  it('truncates the selection before touching memories or rounds', () => {
    const out = assembleContext({
      systemPrompt: 'sys',
      profile: null,
      memories: [scored('m1', '用户喜欢 Rust', 0.9)],
      summary: '',
      selection: 'c'.repeat(4000), // 1000 tokens
      history: [],
      userText: 'q',
      imageCount: 0,
      contextWindow: 1000,
      maxTokens: 200,
    });
    expect(out.meta.selectionTruncated).toBe(true);
    expect(out.selectionText).toContain('中间已省略');
    expect(out.meta.memoryCount).toBe(1);
    expect(out.meta.promptTokensEst).toBeLessThanOrEqual(out.meta.budgetTokens);
  });

  it('counts image tokens against the budget', () => {
    const out = assembleContext({
      systemPrompt: 'sys',
      profile: null,
      memories: [],
      summary: '',
      selection: '',
      history: [],
      userText: 'look at this',
      imageCount: 2,
      contextWindow: 128000,
      maxTokens: 1024,
    });
    expect(out.meta.promptTokensEst).toBeGreaterThanOrEqual(2 * 765);
  });
});

describe('roundsFromMessages', () => {
  it('groups complete rounds and ignores incomplete ones', () => {
    const mk = (round: number, role: 'user' | 'assistant', content: string): Message => ({
      id: `${round}-${role}`,
      conversationId: 'c1',
      round,
      role,
      content,
      assets: [],
      tokens: 0,
      createdAt: 0,
    });
    const messages = [
      mk(1, 'user', 'u1'),
      mk(1, 'assistant', 'a1'),
      mk(2, 'user', 'u2'),
      mk(3, 'user', 'u3'),
      mk(3, 'assistant', 'a3'),
    ];
    expect(roundsFromMessages(messages)).toEqual([
      { round: 1, user: 'u1', assistant: 'a1' },
      { round: 3, user: 'u3', assistant: 'a3' },
    ]);
  });
});
