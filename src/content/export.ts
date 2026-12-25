import type { Conversation, Message } from '../shared/types';

export function conversationToMarkdown(
  conv: Pick<Conversation, 'title' | 'createdAt' | 'url'>,
  messages: Message[],
): string {
  const lines: string[] = [];
  lines.push(`# ${conv.title || 'SightChat 会话'}`);
  lines.push('');
  lines.push(`> 导出时间：${new Date().toISOString()}`);
  if (conv.createdAt) lines.push(`> 创建时间：${new Date(conv.createdAt).toISOString()}`);
  if (conv.url) lines.push(`> 来源页面：${conv.url}`);
  lines.push('');
  for (const m of messages) {
    const who = m.role === 'user' ? '用户' : 'SightChat';
    const time = new Date(m.createdAt).toISOString().replace('T', ' ').slice(0, 19);
    lines.push(`## ${who}（${time}）`);
    lines.push('');
    if (m.reasoning) {
      lines.push('> 思考过程：');
      lines.push('>');
      lines.push(...m.reasoning.split('\n').map((l) => `> ${l}`));
      lines.push('');
    }
    lines.push(m.content.trim() || '（空）');
    lines.push('');
  }
  return lines.join('\n');
}

export function downloadText(filename: string, content: string, mime = 'text/markdown'): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.documentElement.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}
