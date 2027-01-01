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
  '请仅依据提供的内容，用简体中文输出一份有信息量、能直接读懂的速读，篇幅随原文长度自适应（短文章可精简，长文章要写得充分）：',
  '1. **一句话概括**：用一两句话讲清这篇内容在说什么、核心结论是什么（不超过 80 字）。',
  '2. **核心要点**：按重要程度列出 4–8 条；每条先用一句话给出观点或结论，再用 1–2 句补充依据、解释或原文中的关键细节（数字、名称、条件），不要只列短语。',
  '3. **关键细节与数据**：集中列出值得记住的数据、步骤、表格结论、前提条件与限制；没有则写「无」。',
  '4. **背景与术语**：解释理解本文需要的背景知识或专业术语（2–4 条）；原文没有涉及则写「无」。',
  '5. **可操作建议 / 启示**：读者可以照做的步骤、注意事项或延伸思考（2–4 条）；没有则写「无」。',
  '6. **适合继续追问的角度**：3–4 个具体、有深度的问题，帮助读者继续挖掘。',
  '不要编造原文没有的事实，不要输出与内容无关的寒暄；不要为了简短牺牲解释和依据。',
].join('\n');

const PAGE_CHUNK_SYSTEM = [
  '你是网页速读的分段提炼助手。只依据本段原文，用简体中文提炼 3–6 条要点。',
  '每条包含「要点 + 依据/细节」（关键数字、名称、步骤、结论、原因），每条 60–120 字，保留原文的关键信息，不要只写标题式短语。',
  '不要评论、不要寒暄、不要编造。',
].join('\n');

const VIDEO_SYSTEM = [
  '你是 SightChat 的视频字幕分析助手。用户会提供视频标题、网址、时长与带时间戳的字幕（格式 `[MM:SS] 文本`，或各时间段的提炼要点）。',
  '请仅依据提供的字幕，用简体中文输出一份有信息量、能直接读懂的总结，篇幅随视频长度自适应：',
  '1. **一句话总结**：用一两句话讲清视频主题与核心结论（不超过 80 字）。',
  '2. **章节概览**：按时间顺序梳理章节，数量随视频长度自适应（短视频 3–5 个，长视频 5–10 个）；每行以 `- [MM:SS] 章节标题：一句话要点` 开头，并在冒号后接着写 1–2 句展开说明这一节讲了什么、论据或例子是什么（整条保持在同一行）；时间戳必须是字幕中真实出现的时间，不可编造或超出视频时长。',
  '3. **核心观点与论据**：列出 4–8 条；每条先给观点，再补充视频中的论据、例子或解释，不要只列短语。',
  '4. **关键细节与数据**：值得记住的数字、步骤、案例、前提或限制；没有则写「无」。',
  '5. **术语与背景**：解释视频中提到的关键概念或背景知识（2–4 条）；没有则写「无」。',
  '6. **关键结论 / 行动项**：2–4 条可执行的结论或行动项；没有则写「无」。',
  '不要编造字幕里没有的信息；若字幕明显不完整，请注明「字幕可能不完整」；若字幕内容与标题或主题明显无关，直接说明字幕可能与视频不匹配，不要根据标题猜测视频内容；不要为了简短牺牲解释和依据。',
].join('\n');

const VIDEO_CHUNK_SYSTEM = [
  '你是视频字幕的分段提炼助手。只依据本段字幕，用简体中文提炼 3–6 条要点。',
  '每条包含「要点 + 依据/细节」（例子、数字、原因），保留本段中真实出现的 `[MM:SS]` 时间戳，不要编造时间或事实；每条 60–120 字，不要只写标题式短语。',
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
      content: `${plan.systemPrompt}\n\n注意：输入是分段提炼后的要点（共 ${plan.chunks.length} 段），请汇总去重，不重复列举，并把零散要点整合成完整的观点与依据。`,
    },
    { role: 'user', content: `${header}\n\n分段要点：\n${body}` },
  ];
}
