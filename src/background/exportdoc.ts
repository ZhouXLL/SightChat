import type { Conversation, Message } from '../shared/types';
import type { WireMessage } from './llm';

/** Total character budget for the transcript embedded in the export prompt. */
export const EXPORT_TRANSCRIPT_BUDGET = 24000;
export const EXPORT_MESSAGE_MAX_CHARS = 3000;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatLocalDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function formatDateTime(ts: number): string {
  const d = new Date(ts);
  return `${formatLocalDate(ts)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/**
 * Build the prompt that asks the model to turn a conversation into a clean
 * Markdown summary document (not a raw dump of every message).
 */
export function buildExportMessages(
  conv: Pick<Conversation, 'title'>,
  messages: Message[],
  nowMs = Date.now(),
): WireMessage[] {
  const usable = messages.filter((m) => m.content.trim());
  const chunks: string[] = [];
  let budget = EXPORT_TRANSCRIPT_BUDGET;
  let omitted = false;
  // Newest messages matter most: keep them first, then prefix older ones.
  for (let i = usable.length - 1; i >= 0; i--) {
    const m = usable[i];
    const raw = m.content.trim();
    const text = raw.length > EXPORT_MESSAGE_MAX_CHARS ? `${raw.slice(0, EXPORT_MESSAGE_MAX_CHARS)}…` : raw;
    const who = m.role === 'user' ? '用户' : '助手';
    const line = `[${formatDateTime(m.createdAt)}] ${who}：\n${text}`;
    if (line.length > budget) {
      if (budget >= 600) {
        chunks.unshift(`${line.slice(0, budget)}\n…（截断）`);
      }
      omitted = true;
      break;
    }
    chunks.unshift(line);
    budget -= line.length + 2;
  }
  const firstTs = usable[0]?.createdAt ?? nowMs;
  const lastTs = usable[usable.length - 1]?.createdAt ?? nowMs;
  const transcript = `${omitted ? '（更早的消息已省略）\n\n' : ''}${chunks.join('\n\n')}`;
  const system = [
    '你是文档整理助手。请把下面这段 SightChat 对话整理成一份结构清晰的 Markdown 文档。',
    '要求：',
    '1. 用「# 」写一个概括主题的标题，并在标题下注明整理日期与对话日期范围；',
    '2. 用「## 概要」概述讨论内容；',
    '3. 按日期或主题归纳用户提出的问题、得到的结论与可执行步骤，重点整理最近一天的问题，保留关键代码、命令与参数；',
    '4. 只输出 Markdown 文档正文，不要额外解释，不要用代码块包裹整篇文档。',
  ].join('\n');
  const user = [
    `会话标题：${conv.title || '未命名会话'}`,
    `整理日期：${formatLocalDate(nowMs)}`,
    `对话日期范围：${formatLocalDate(firstTs)} ~ ${formatLocalDate(lastTs)}`,
    '',
    '对话记录（按时间从早到晚）：',
    '',
    transcript,
  ].join('\n');
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/** Models sometimes wrap the whole document in a ```markdown fence; strip it. */
export function stripMarkdownFence(text: string): string {
  const trimmed = text.trim();
  const m = trimmed.match(/^```(?:markdown|md)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i);
  return (m ? m[1] : trimmed).trim();
}
