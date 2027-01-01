import {
  IMAGE_TOKEN_EST,
  MIN_KEEP_ROUNDS,
  PROFILE_MAX_TOKENS,
  SELECTION_MAX_TOKENS,
  SHORT_TERM_ROUNDS,
  SUMMARY_MAX_TOKENS,
} from '../shared/constants';
import { estimateTokens, promptBudget, sliceByTokens, truncateMiddle } from '../shared/tokens';
import type { InjectedMeta, Message, ProfileRecord } from '../shared/types';
import { serializeProfile } from './profile';
import type { ScoredMemory } from './recall';

export interface HistoryRound {
  round: number;
  user: string;
  assistant: string;
}

export interface AssembleInput {
  systemPrompt: string;
  profile: ProfileRecord | null;
  /** Already ranked by score desc and filtered by the similarity threshold. */
  memories: ScoredMemory[];
  summary: string;
  selection: string;
  /** Oldest first, at most SHORT_TERM_ROUNDS entries. */
  history: HistoryRound[];
  userText: string;
  imageCount: number;
  /** 0 = unknown → 8192 fallback. */
  contextWindow: number;
  maxTokens: number;
}

export interface AssembleOutput {
  systemText: string;
  history: HistoryRound[];
  userText: string;
  selectionText: string;
  meta: InjectedMeta;
}

const wrap = (tag: string, body: string) => `<${tag}>\n${body}\n</${tag}>`;

export function roundsFromMessages(messages: Message[], limit = SHORT_TERM_ROUNDS): HistoryRound[] {
  const byRound = new Map<number, { user?: string; assistant?: string }>();
  for (const m of messages) {
    const pair = byRound.get(m.round) ?? {};
    if (m.role === 'user') pair.user = m.content;
    else pair.assistant = m.content;
    byRound.set(m.round, pair);
  }
  return [...byRound.entries()]
    .sort((a, b) => a[0] - b[0])
    .filter(([, p]) => p.user !== undefined && p.assistant !== undefined)
    .map(([round, p]) => ({ round, user: p.user as string, assistant: p.assistant as string }))
    .slice(-limit);
}

/**
 * Assemble the prompt for one turn and enforce the token budget.
 *
 * Before anything else can use the budget, selection, history and memories are
 * all fitted into what is left after system prompt + current input + profile
 * + summary. Within that budget history is filled newest-first (always keeping
 * the latest MIN_KEEP_ROUNDS), and memories only get the leftover space in
 * score order — so low-score memories go first, and oldest rounds only go once
 * the budget cannot even hold them.
 *
 * Trimming order:
 *   fixed   system prompt + current user message         → never trimmed
 *   1       selection                                    → hard cap SELECTION_MAX_TOKENS, then shrink
 *   2       long-term memories                           → only what fits in leftover budget, score desc
 *   3       history rounds                               → newest first, always keep the latest MIN_KEEP_ROUNDS
 *   4       profile / summary                            → pre-capped, dropped only when the fixed parts overflow
 */
export function assembleContext(input: AssembleInput): AssembleOutput {
  const budget = promptBudget(input.contextWindow, input.maxTokens);
  const imageTokens = Math.max(0, input.imageCount) * IMAGE_TOKEN_EST;

  const profileBody = input.profile ? serializeProfile(input.profile) : '';
  let profileText = profileBody
    ? wrap('user_profile', truncateMiddle(profileBody, PROFILE_MAX_TOKENS - 12).text)
    : '';
  let summaryText = input.summary
    ? wrap('conversation_summary', truncateMiddle(input.summary, SUMMARY_MAX_TOKENS - 12).text)
    : '';

  let userText = input.userText;
  let remaining =
    budget -
    estimateTokens(input.systemPrompt) -
    estimateTokens(userText) -
    imageTokens -
    estimateTokens(profileText) -
    estimateTokens(summaryText);

  // Last-resort squeeze: summary first, then profile, then shrink the user's own message.
  if (remaining < 0 && summaryText) {
    remaining += estimateTokens(summaryText);
    summaryText = '';
  }
  if (remaining < 0 && profileText) {
    remaining += estimateTokens(profileText);
    profileText = '';
  }
  if (remaining < 0) {
    const allowed = Math.max(64, estimateTokens(userText) + remaining - 32);
    userText = sliceByTokens(userText, allowed);
    remaining =
      budget -
      estimateTokens(input.systemPrompt) -
      estimateTokens(userText) -
      imageTokens -
      estimateTokens(profileText) -
      estimateTokens(summaryText);
  }

  // 1) Selection: hard-capped, then constrained by what is left.
  let selectionText = '';
  let selectionTruncated = false;
  const rawSelection = input.selection.trim();
  if (rawSelection) {
    const selBudget = Math.min(SELECTION_MAX_TOKENS, Math.max(0, remaining - 64));
    if (selBudget >= 48) {
      const res = truncateMiddle(rawSelection, selBudget - 14);
      selectionText = wrap('selected_text', res.text);
      selectionTruncated = res.truncated;
      remaining -= estimateTokens(selectionText);
    } else {
      selectionTruncated = true;
    }
  }

  // 2) History: newest rounds first; keep latest MIN_KEEP_ROUNDS no matter what.  (dropped before memories)
  const rounds = input.history.slice(-SHORT_TERM_ROUNDS);
  let startIdx = rounds.length;
  let droppedRounds = 0;
  for (let i = rounds.length - 1; i >= 0; i--) {
    const r = rounds[i];
    const cost = estimateTokens(r.user) + estimateTokens(r.assistant) + 8;
    const keptNewer = rounds.length - 1 - i;
    if (keptNewer < MIN_KEEP_ROUNDS) {
      startIdx = i;
      remaining -= cost;
      continue;
    }
    if (cost <= remaining) {
      startIdx = i;
      remaining -= cost;
      continue;
    }
    droppedRounds = i + 1;
    break;
  }
  const keptRounds = rounds.slice(startIdx);

  // 3) Memories: highest score first, only while they fit.
  const includedMemories: ScoredMemory[] = [];
  for (const sm of input.memories) {
    const cost = estimateTokens(sm.memory.text) + 4;
    if (cost <= remaining) {
      includedMemories.push(sm);
      remaining -= cost;
    }
  }
  const droppedMemories = input.memories.length - includedMemories.length;

  const memoryItems = includedMemories.map((m) => m.memory.text);
  const memorySection = memoryItems.length
    ? wrap('long_term_memory', memoryItems.map((t) => `- ${t}`).join('\n'))
    : '';
  // Order from most stable to most volatile so the `system` prefix stays
  // identical across turns when memory recall or the profile shifts, allowing
  // providers with automatic prompt caching to reuse the cached prefix.
  // Stable systemPrompt → summary (updates every ~10 rounds) → profile →
  // query-dependent memories (re-ranked on every turn).
  const systemText = [input.systemPrompt, summaryText, profileText, memorySection]
    .filter(Boolean)
    .join('\n\n');

  const meta: InjectedMeta = {
    memoryCount: includedMemories.length,
    memoryIds: includedMemories.map((m) => m.memory.id),
    memoryTokens: memoryItems.reduce((sum, t) => sum + estimateTokens(t), 0),
    droppedMemories,
    droppedRounds,
    profileIncluded: Boolean(profileText),
    summaryIncluded: Boolean(summaryText),
    selectionTokens: selectionText ? estimateTokens(selectionText) : 0,
    selectionTruncated,
    promptTokensEst:
      estimateTokens(systemText) +
      keptRounds.reduce((sum, r) => sum + estimateTokens(r.user) + estimateTokens(r.assistant) + 8, 0) +
      estimateTokens(selectionText) +
      estimateTokens(userText) +
      imageTokens,
    budgetTokens: budget,
  };

  return { systemText, history: keptRounds, userText, selectionText, meta };
}
