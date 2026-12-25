import { describe, expect, it } from 'vitest';
import {
  EXPORT_MESSAGE_MAX_CHARS,
  EXPORT_TRANSCRIPT_BUDGET,
  buildExportMessages,
  stripMarkdownFence,
} from '../src/background/exportdoc';
import type { Message } from '../src/shared/types';

function msg(id: number, role: 'user' | 'assistant', content: string, createdAt: number): Message {
  return {
    id: `m${id}`,
    conversationId: 'c1',
    round: id,
    role,
    content,
    assets: [],
    tokens: Math.ceil(content.length / 4),
    createdAt,
  };
}

const DAY = 24 * 60 * 60 * 1000;

function text(m: { content: unknown }): string {
  return m.content as string;
}

describe('buildExportMessages', () => {
  it('asks the model to summarise into a Markdown document with dates and transcript', () => {
    const t0 = new Date(2026, 11, 24, 10, 5).getTime();
    const t1 = new Date(2026, 11, 25, 9, 30).getTime();
    const out = buildExportMessages(
      { title: '排错记录' },
      [
        msg(1, 'user', '  先看日志  ', t0),
        msg(2, 'assistant', '日志显示端口被占用', t0 + 60000),
        msg(3, 'user', '   ', t0 + 120000),
        msg(4, 'assistant', '已释放端口并重启服务', t1),
      ],
      t1,
    );
    expect(out).toHaveLength(2);
    expect(out[0].role).toBe('system');
    expect(text(out[0])).toContain('Markdown 文档');
    expect(text(out[0])).not.toContain('先看日志');
    const user = text(out[1]);
    expect(user).toContain('会话标题：排错记录');
    expect(user).toContain('整理日期：2026-12-25');
    expect(user).toContain('对话日期范围：2026-12-24 ~ 2026-12-25');
    expect(user).toContain('[2026-12-24 10:05] 用户：\n先看日志');
    expect(user).toContain('[2026-12-25 09:30] 助手：\n已释放端口并重启服务');
    expect(user.indexOf('先看日志')).toBeLessThan(user.indexOf('已释放端口并重启服务'));
    expect(user).not.toContain('（更早的消息已省略）');
  });

  it('keeps the newest messages when the transcript exceeds the budget', () => {
    const base = new Date(2026, 11, 20, 8, 0).getTime();
    const line = 'x'.repeat(1000);
    const messages = Array.from({ length: 40 }, (_, i) =>
      msg(i, i % 2 ? 'assistant' : 'user', line, base + i * DAY),
    );
    const user = buildExportMessages({ title: '' }, messages, base + 50 * DAY)[1].content;
    expect(user).toContain('（更早的消息已省略）');
    expect(user).toContain('x'.repeat(1000));
    // Every message is bounded, and the total transcript stays near the budget.
    expect(user.length).toBeLessThan(EXPORT_TRANSCRIPT_BUDGET + EXPORT_MESSAGE_MAX_CHARS + 1000);
    expect(user).not.toContain(line + line);
  });

  it('truncates overlong single messages and keeps newest-first selection', () => {
    const base = new Date(2026, 11, 25, 12, 0).getTime();
    const out = buildExportMessages(
      { title: '长回答' },
      [
        msg(1, 'user', '旧问题', base),
        msg(2, 'assistant', 'y'.repeat(EXPORT_MESSAGE_MAX_CHARS + 500), base + 1000),
      ],
      base + 2000,
    );
    const user = text(out[1]);
    expect(user).toContain('旧问题');
    expect(user).toContain('…');
    expect(user).not.toContain('y'.repeat(EXPORT_MESSAGE_MAX_CHARS + 1));
  });

  it('reports the date range only over non-empty messages', () => {
    const t0 = new Date(2026, 10, 1, 9, 0).getTime();
    const out = buildExportMessages(
      { title: 't' },
      [msg(1, 'user', '有意义的问题', t0), msg(2, 'assistant', '   ', t0 + 20 * DAY)],
      t0 + 21 * DAY,
    );
    expect(text(out[1])).toContain('对话日期范围：2026-11-01 ~ 2026-11-01');
  });
});

describe('stripMarkdownFence', () => {
  it('strips a whole-document markdown fence', () => {
    expect(stripMarkdownFence('```markdown\n# 标题\n\n正文\n```')).toBe('# 标题\n\n正文');
    expect(stripMarkdownFence('```md\n# 标题\n```')).toBe('# 标题');
    expect(stripMarkdownFence('```\n# 标题\n```')).toBe('# 标题');
  });

  it('leaves ordinary markdown and inner code fences intact', () => {
    const doc = '# 标题\n\n```ts\nconst a = 1;\n```\n\n结尾';
    expect(stripMarkdownFence(doc)).toBe(doc);
    expect(stripMarkdownFence('  # 标题\n正文  ')).toBe('# 标题\n正文');
  });
});
