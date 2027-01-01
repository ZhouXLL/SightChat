import { EXTRACT_TIMEOUT_MS, JOB_IDLE_DELAY_MS, MEMORY_DEDUP_SIM } from '../shared/constants';
import { errorInfo } from '../shared/errors';
import { newId, now, sleep } from '../shared/ids';
import type { AppConfig, JobPayload, JobRecord, MemoryRecord } from '../shared/types';
import { roundsFromMessages } from '../memory/assemble';
import { buildExtractPrompt, parseExtractResult } from '../memory/extract';
import {
  applyProfileMerge,
  applyProfilePatch,
  buildProfileMergePrompt,
  emptyProfile,
  parseProfileMerge,
  serializeProfile,
} from '../memory/profile';
import { findDuplicate } from '../memory/recall';
import { buildIncrementalSummaryPrompt, cleanSummary } from '../memory/summarize';
import { loadConfig } from '../storage/config';
import {
  countPendingJobs,
  getConversation,
  getJob,
  getMessagesByRoundRange,
  getProfile,
  listJobsByStatus,
  listMemories,
  patchConversation,
  putJob,
  putMemory,
  putProfile,
  refreshMemoryCount,
} from '../storage/repo';
import { embedTexts } from './embedding';
import { streamChat } from './llm';

const MAX_ATTEMPTS = 3;

let running = false;
let chatRuns = 0;
let lastChatEndAt = 0;
let yieldTimer: ReturnType<typeof setTimeout> | null = null;
let onJobsChanged: ((conversationId: string, pending: number) => void) | null = null;

export function setJobNotifier(fn: (conversationId: string, pending: number) => void): void {
  onJobsChanged = fn;
}

export async function enqueueJob(input: {
  conversationId: string;
  type: JobRecord['type'];
  payload: JobPayload;
}): Promise<JobRecord> {
  const job: JobRecord = {
    id: newId('job'),
    conversationId: input.conversationId,
    type: input.type,
    status: 'pending',
    payload: input.payload,
    attempts: 0,
    createdAt: now(),
    updatedAt: now(),
  };
  await putJob(job);
  return job;
}

/** Called while a user chat is streaming; defers background jobs until it ends. */
export function beginChat(): void {
  chatRuns++;
  if (yieldTimer) {
    clearTimeout(yieldTimer);
    yieldTimer = null;
  }
}

export function endChat(): void {
  chatRuns = Math.max(0, chatRuns - 1);
  if (chatRuns === 0) {
    lastChatEndAt = Date.now();
    scheduleYieldKick(JOB_IDLE_DELAY_MS);
  }
}

function scheduleYieldKick(delay: number): void {
  if (yieldTimer) return;
  yieldTimer = setTimeout(() => {
    yieldTimer = null;
    kickQueue();
  }, Math.max(0, delay));
}

/**
 * Serial queue: one job at a time, and it yields to active user chats so
 * background extraction never competes with the user's own API requests.
 * `force` bypasses the idle delay for explicit "run jobs now" actions.
 */
export function kickQueue(force = false): void {
  if (running) return;
  if (yieldTimer) {
    clearTimeout(yieldTimer);
    yieldTimer = null;
  }
  if (!force) {
    if (chatRuns > 0) return; // endChat() will kick once the stream finishes
    const elapsed = Date.now() - lastChatEndAt;
    if (elapsed < JOB_IDLE_DELAY_MS) {
      scheduleYieldKick(JOB_IDLE_DELAY_MS - elapsed);
      return;
    }
  }
  running = true;
  void drainQueue(force)
    .catch((err) => console.warn('[sightchat] queue drain failed', err))
    .finally(() => {
      running = false;
    });
}

async function drainQueue(force: boolean): Promise<void> {
  for (;;) {
    if (!force && chatRuns > 0) return;
    const pending = await listJobsByStatus('pending');
    if (pending.length === 0) return;
    pending.sort((a, b) => a.createdAt - b.createdAt);
    await processJob(pending[0]);
  }
}

async function processJob(job: JobRecord): Promise<void> {
  const conv = await getConversation(job.conversationId);
  if (!conv) {
    job.status = 'cancelled';
    job.updatedAt = now();
    await putJob(job);
    return;
  }

  const config = await loadConfig();
  job.status = 'running';
  job.attempts += 1;
  job.updatedAt = now();
  await putJob(job);

  try {
    if (job.type === 'extract') await runExtractJob(job, config);
    else if (job.type === 'profile') await runProfileJob(job, config);
    else await runSummaryJob(job, config);

    // The session may have been deleted while the LLM call was in flight.
    const fresh = await getJob(job.id);
    if (fresh && fresh.status === 'cancelled') return;
    job.status = 'done';
    job.error = undefined;
    job.updatedAt = now();
    await putJob(job);
  } catch (err) {
    const info = errorInfo(err);
    job.error = `${info.code}: ${info.message}`.slice(0, 300);
    job.updatedAt = now();
    if (job.attempts >= MAX_ATTEMPTS) {
      job.status = 'failed';
    } else {
      job.status = 'pending';
    }
    await putJob(job);
    if (job.status === 'pending') await sleep(800 * job.attempts);
  } finally {
    await reportPending(job.conversationId);
  }
}

async function reportPending(conversationId: string): Promise<void> {
  if (!onJobsChanged) return;
  try {
    onJobsChanged(conversationId, await countPendingJobs(conversationId));
  } catch {
    /* conversation deleted */
  }
}

/* ------------------------------- extract job ------------------------------- */

async function runExtractJob(job: JobRecord, config: AppConfig): Promise<void> {
  const userText = job.payload.userText ?? '';
  const assistantText = job.payload.assistantText ?? '';
  if (!userText || !assistantText) throw new Error('bad_job_payload: extract');

  const existing = await listMemories(job.conversationId);
  const profileBefore = (await getProfile(job.conversationId)) ?? emptyProfile(job.conversationId);

  const prompt = buildExtractPrompt({
    userText,
    assistantText,
    selection: job.payload.selection ?? '',
    existingMemories: existing.slice(0, 12).map((m) => m.text),
    profileSummary: serializeProfile(profileBefore),
  });

  const result = await streamChat(
    config.llm,
    [
      { role: 'system', content: prompt.system },
      { role: 'user', content: prompt.user },
    ],
    AbortSignal.timeout(EXTRACT_TIMEOUT_MS),
    () => {},
  );

  const outcome = parseExtractResult(result.text);
  if (!outcome.ok) throw new Error(`extract_${outcome.error}`);
  const extracted = outcome.result;

  // Hard guard: a deleted session must never be resurrected by a late job.
  const conv = await getConversation(job.conversationId);
  if (!conv) return;

  // 1) Incremental profile patch (applied even when save=false, e.g. profile tweaks).
  if (Array.isArray(extracted.profilePatch) && extracted.profilePatch.length > 0) {
    const updated = applyProfilePatch(profileBefore, extracted.profilePatch);
    if (updated !== profileBefore) await putProfile(updated);
  }

  if (!extracted.save || extracted.memories.length === 0) return;

  // 2) Embed + dedupe + store (only inside this conversation).
  const embedded = await embedTexts(
    config.embedding,
    extracted.memories.map((m) => m.text),
    AbortSignal.timeout(EXTRACT_TIMEOUT_MS),
  );
  const latest = await listMemories(job.conversationId);
  const t = now();
  for (let i = 0; i < extracted.memories.length; i++) {
    const item = extracted.memories[i];
    const vector = embedded.vectors[i];
    if (!vector) continue;
    const dup = findDuplicate(latest, vector, MEMORY_DEDUP_SIM, embedded.model, embedded.dim);
    if (dup) {
      dup.updatedAt = t;
      dup.importance = Math.max(dup.importance, item.importance);
      dup.tags = [...new Set([...dup.tags, ...item.tags])].slice(0, 6);
      await putMemory(dup);
    } else {
      const record: MemoryRecord = {
        id: newId('mem'),
        conversationId: job.conversationId,
        text: item.text,
        vector,
        model: embedded.model,
        dim: embedded.dim,
        tags: item.tags,
        importance: item.importance,
        createdAt: t,
        updatedAt: t,
        lastUsedAt: 0,
        recallCount: 0,
      };
      await putMemory(record);
      latest.push(record);
    }
  }
  await refreshMemoryCount(job.conversationId);
}

/* ------------------------------- profile job ------------------------------- */

async function runProfileJob(job: JobRecord, config: AppConfig): Promise<void> {
  const conv = await getConversation(job.conversationId);
  if (!conv) return;
  const snapshot = await getProfile(job.conversationId);
  if (!snapshot || Object.values(snapshot.fields).every((v) => !v.trim())) return;

  const prompt = buildProfileMergePrompt(snapshot);
  const result = await streamChat(
    config.llm,
    [
      { role: 'system', content: prompt.system },
      { role: 'user', content: prompt.user },
    ],
    AbortSignal.timeout(EXTRACT_TIMEOUT_MS),
    () => {},
  );
  const merged = parseProfileMerge(result.text);
  if (!merged) throw new Error('profile_merge_unparseable');

  // Re-check after the await: a deleted session must never be resurrected.
  const fresh = await getConversation(job.conversationId);
  if (!fresh) return;
  const current = (await getProfile(job.conversationId)) ?? snapshot;
  await putProfile(applyProfileMerge(current, snapshot, merged));
}

/* ------------------------------- summary job ------------------------------- */

async function runSummaryJob(job: JobRecord, config: AppConfig): Promise<void> {
  const conv = await getConversation(job.conversationId);
  if (!conv) return;
  const fromRound = job.payload.fromRound ?? 1;
  const toRound = job.payload.toRound ?? 0;
  if (toRound < fromRound) return;

  const all = await getMessagesByRoundRange(job.conversationId, fromRound, toRound);
  const victimRounds = roundsFromMessages(all, 10_000);
  if (victimRounds.length === 0) return;

  const prompt = buildIncrementalSummaryPrompt(conv.summary, victimRounds);
  const result = await streamChat(
    config.llm,
    [
      { role: 'system', content: prompt.system },
      { role: 'user', content: prompt.user },
    ],
    AbortSignal.timeout(EXTRACT_TIMEOUT_MS),
    () => {},
  );
  const summary = cleanSummary(result.text);
  if (!summary) return;

  const fresh = await getConversation(job.conversationId);
  if (!fresh) return;
  await patchConversation(job.conversationId, { summary, summaryThroughRound: toRound });
}
