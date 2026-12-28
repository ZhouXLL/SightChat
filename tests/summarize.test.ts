import { describe, expect, it } from 'vitest';
import { estimateTokens } from '../src/shared/tokens';
import { formatTimestamp } from '../src/shared/time';
import {
  buildSummaryMessages,
  buildSummaryPlan,
  splitIntoChunks,
  SUMMARY_MAX_CHUNKS,
  type SummaryInput,
} from '../src/background/summarize';

const page: SummaryInput = {
  kind: 'page',
  title: '测试文章',
  url: 'https://example.com/article',
  content: '这是一段测试正文。它包含关键数据 42 与结论。',
};

const video: SummaryInput = {
  kind: 'video',
  title: '测试视频',
  url: 'https://www.youtube.com/watch?v=abc',
  durationSec: 185,
  content: '[00:12] 开场介绍\n[01:30] 核心观点\n[03:05] 结论',
};

describe('buildSummaryPlan', () => {
  it('uses a single pass for short content', () => {
    const plan = buildSummaryPlan(page, 8192, 4096);
    expect(plan.chunks).toHaveLength(1);
    expect(plan.truncated).toBe(false);
    expect(plan.systemPrompt).toContain('一句话概括');
  });

  it('splits long content into bounded chunks and caps the chunk count', () => {
    const long = Array.from({ length: 400 }, (_, i) => `第 ${i + 1} 行：${'内容'.repeat(30)}`).join('\n');
    const plan = buildSummaryPlan({ ...page, content: long }, 4096, 512);
    expect(plan.chunks.length).toBeGreaterThan(1);
    expect(plan.chunks.length).toBeLessThanOrEqual(SUMMARY_MAX_CHUNKS);
    for (const c of plan.chunks) {
      expect(estimateTokens(c)).toBeLessThanOrEqual(plan.budgetTokens);
    }
  });

  it('keeps the tail of a long video transcript', () => {
    const long = Array.from(
      { length: 2000 },
      (_, i) => `[${formatTimestamp(i)}] 片段 ${i} ${'说明'.repeat(10)}`,
    ).join('\n');
    const plan = buildSummaryPlan({ ...video, content: long }, 4096, 512);
    expect(plan.truncated).toBe(true);
    expect(plan.chunks.at(-1)).toContain(`[${formatTimestamp(1999)}]`);
  });

  it('uses video-specific prompts with timestamp rules', () => {
    const plan = buildSummaryPlan(video, 8192, 4096);
    expect(plan.systemPrompt).toContain('[MM:SS]');
    expect(plan.chunkSystemPrompt).toContain('[MM:SS]');
  });
});

describe('splitIntoChunks', () => {
  it('splits a single very long line', () => {
    const res = splitIntoChunks('a'.repeat(2000), 300, 8);
    expect(res.chunks.length).toBeGreaterThan(1);
  });
});

describe('buildSummaryMessages', () => {
  it('includes title, url and content in single pass', () => {
    const msgs = buildSummaryMessages(page, buildSummaryPlan(page, 8192, 4096), 'single');
    expect(msgs).toHaveLength(2);
    expect(msgs[0].role).toBe('system');
    expect(typeof msgs[1].content === 'string' && msgs[1].content).toContain('测试文章');
    expect(typeof msgs[1].content === 'string' && msgs[1].content).toContain('关键数据 42');
  });

  it('builds a map pass for a chunk and a reduce pass for all chunks', () => {
    const long = Array.from({ length: 200 }, (_, i) => `第 ${i + 1} 段内容 ${'重要'.repeat(20)}`).join('\n');
    const plan = buildSummaryPlan({ ...page, content: long }, 4096, 512);
    const map = buildSummaryMessages(page, plan, 'map', plan.chunks[0]);
    expect(typeof map[1].content === 'string' && map[1].content).toBe(plan.chunks[0]);
    const reduce = buildSummaryMessages(page, plan, 'reduce');
    expect(typeof reduce[1].content === 'string' && reduce[1].content).toContain('分段要点');
    expect(reduce[0].content).toContain('汇总去重');
  });

  it('adds video duration to the header', () => {
    const msgs = buildSummaryMessages(video, buildSummaryPlan(video, 8192, 4096), 'single');
    expect(typeof msgs[1].content === 'string' && msgs[1].content).toContain('视频时长：03:05');
  });
});
