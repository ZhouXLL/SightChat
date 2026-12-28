import { UNKNOWN_CONTEXT_WINDOW } from '../shared/constants';
import { estimateTokens, promptBudget, sliceByTokens } from '../shared/tokens';
import { formatTimestamp } from '../shared/time';
import type { WireMessage } from './llm';

export type SummaryKind = 'page' | 'video';

export interface SummaryInput {
  kind: SummaryKind;
  title: string;
  url: string;
  /** Readable page text, or timestamped transcript lines like `[00:42] text`. */
  content: string;
  durationSec?: number;
}

export interface SummaryPlan {
  /** One chunk = single pass; multiple chunks = map stage then reduce stage. */
  chunks: string[];
  systemPrompt: string;
  chunkSystemPrompt: string;
  budgetTokens: number;
  truncated: boolean;
}

export const SUMMARY_MAX_CHUNKS = 8;
export const SUMMARY_MIN_CHUNK_TOKENS = 600;

const PAGE_SYSTEM = [
  '你是 SightChat 的网页速读助手。用户会提供网页标题、网址与正文（或各段落的提炼要点）。',
  '请仅依据提供的内容，用简体中文输出结构化速读：',
  '1. **一句话概括**：TL;DR，不超过 60 字。',
  '2. **核心要点**：3–5 条，每条一句话，保留关键数字、名称与结论。',
  '3. **关键细节**：值得记住的数据、步骤、表格结论或限制条件；没有则写「无」。',
  '4. **适合继续追问的角度**：2–3 个具体问题。',
  '不要编造原文没有的事实，不要输出与内容无关的寒暄。',
].join('\n');

const PAGE_CHUNK_SYSTEM = [
  '你是网页速读的分段提炼助手。只依据本段原文，用简体中文提炼 2–4 条要点（含关键数字、名称、结论、步骤），每条不超过 60 字。',
  '不要评论、不要寒暄、不要编造。',
].join('\n');

const VIDEO_SYSTEM = [
  '你是 SightChat 的视频字幕分析助手。用户会提供视频标题、网址、时长与带时间戳的字幕（格式 `[MM:SS] 文本`，或各时间段的提炼要点）。',
  '请仅依据提供的字幕，用简体中文输出：',
  '1. **一句话总结**：视频讲了什么，不超过 60 字。',
  '2. **章节概览**：按时间顺序列出 3–6 个章节，每行严格以 `- [MM:SS] 章节标题：一句话要点` 开头；时间戳必须是字幕中真实出现的时间，不可编造或超出视频时长。',
  '3. **核心观点与论据**：2–4 条。',
  '4. **关键结论 / 行动项**：1–3 条；没有则写「无」。',
  '不要编造字幕里没有的信息；若字幕明显不完整，请注明「字幕可能不完整」；若字幕内容与标题或主题明显无关，直接说明字幕可能与视频不匹配，不要根据标题猜测视频内容。',
].join('\n');

const VIDEO_CHUNK_SYSTEM = [
  '你是视频字幕的分段提炼助手。只依据本段字幕，用简体中文提炼 2–4 条要点，保留本段中真实出现的 `[MM:SS]` 时间戳，不要编造时间或事实。',
  '不要评论、不要寒暄。',
].join('\n');

/** Split text into token-bounded chunks, preferring line boundaries. */
export function splitIntoChunks(
  text: string,
  maxTokens: number,
  maxChunks: number,
): { chunks: string[]; truncated: boolean } {
  const limit = Math.max(200, Math.floor(maxTokens));
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const build = (perChunk: number): string[] => {
    const out: string[] = [];
    let cur = '';
    for (const raw of lines) {
      let rest = raw.trimEnd();
      if (!rest.trim()) continue;
      // A single long line must be split too, otherwise one chunk blows the budget.
      while (estimateTokens(rest) > perChunk) {
        const piece = sliceByTokens(rest, perChunk);
        if (!piece) break;
        if (cur) {
          out.push(cur);
          cur = '';
        }
        out.push(piece);
        rest = rest.slice(piece.length);
      }
      if (!rest) continue;
      const candidate = cur ? `${cur}\n${rest}` : rest;
      if (cur && estimateTokens(candidate) > perChunk) {
        out.push(cur);
        cur = rest;
      } else {
        cur = candidate;
      }
    }
    if (cur) out.push(cur);
    return out;
  };

  let chunks = build(limit);
  if (chunks.length > maxChunks) {
    const adjusted = Math.max(200, Math.floor((limit * maxChunks) / chunks.length));
    chunks = build(adjusted);
  }
  if (chunks.length <= maxChunks) return { chunks, truncated: false };

  // Still too many: keep head (and tail for videos so the ending isn't lost).
  const kept = chunks.slice(0, maxChunks - 1);
  const tailNote = '…（中间内容已省略）…\n';
  kept.push(`${tailNote}${chunks[chunks.length - 1]}`);
  return { chunks: kept, truncated: true };
}

export function buildSummaryPlan(input: SummaryInput, contextWindow: number, maxTokens: number): SummaryPlan {
  const cw = contextWindow > 0 ? contextWindow : UNKNOWN_CONTEXT_WINDOW;
  const budgetTokens = promptBudget(cw, maxTokens);
  const isVideo = input.kind === 'video';
  const systemPrompt = isVideo ? VIDEO_SYSTEM : PAGE_SYSTEM;
  const chunkSystemPrompt = isVideo ? VIDEO_CHUNK_SYSTEM : PAGE_CHUNK_SYSTEM;
  const content = input.content.trim();
  if (estimateTokens(content) <= budgetTokens) {
    return { chunks: [content], systemPrompt, chunkSystemPrompt, budgetTokens, truncated: false };
  }
  const chunkTokens = Math.max(SUMMARY_MIN_CHUNK_TOKENS, Math.floor(budgetTokens * 0.7));
  const { chunks, truncated } = splitIntoChunks(content, chunkTokens, SUMMARY_MAX_CHUNKS);
  return { chunks, systemPrompt, chunkSystemPrompt, budgetTokens, truncated };
}

function sourceHeader(input: SummaryInput): string {
  const lines = [`标题：${input.title || '（无标题）'}`, `网址：${input.url || '（未知）'}`];
  if (input.kind === 'video' && input.durationSec && input.durationSec > 0) {
    lines.push(`视频时长：${formatTimestamp(input.durationSec)}`);
  }
  return lines.join('\n');
}

export type SummaryStage = 'single' | 'map' | 'reduce';

/** Build the wire messages for one summary pass. */
export function buildSummaryMessages(
  input: SummaryInput,
  plan: SummaryPlan,
  stage: SummaryStage,
  chunkText?: string,
): WireMessage[] {
  if (stage === 'map') {
    return [
      { role: 'system', content: plan.chunkSystemPrompt },
      { role: 'user', content: chunkText ?? '' },
    ];
  }
  const header = sourceHeader(input);
  if (stage === 'single') {
    return [
      { role: 'system', content: plan.systemPrompt },
      { role: 'user', content: `${header}\n\n内容：\n${plan.chunks[0] ?? ''}` },
    ];
  }
  const body = plan.chunks.map((c, i) => `[第 ${i + 1} 段 / 共 ${plan.chunks.length} 段]\n${c}`).join('\n\n');
  return [
    {
      role: 'system',
      content: `${plan.systemPrompt}\n\n注意：输入是分段提炼后的要点（共 ${plan.chunks.length} 段），请汇总去重，不重复列举。`,
    },
    { role: 'user', content: `${header}\n\n分段要点：\n${body}` },
  ];
}
