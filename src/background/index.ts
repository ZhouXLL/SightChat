import {
  CHAT_REQUEST_TIMEOUT_MS,
  MAX_SELECTION_CHARS,
  MIN_KEEP_ROUNDS,
  PORT_NAME,
  PROFILE_MERGE_EVERY_ROUNDS,
  RECALL_TIMEOUT_MS,
  SHORT_TERM_ROUNDS,
  TEST_TIMEOUT_MS,
} from '../shared/constants';
import { ApiError, errorInfo } from '../shared/errors';
import { newId, now } from '../shared/ids';
import { lookupModel } from '../shared/models';
import {
  isRpcRequest,
  type PortChatMessage,
  type PortClientMessage,
  type PortSummarizeMessage,
  type PortServerMessage,
  type RpcRequest,
  type RpcResponse,
} from '../shared/protocol';
import { estimateTokens } from '../shared/tokens';
import { originOf, originPattern } from '../shared/url';
import type {
  AppConfig,
  AssetRecord,
  Conversation,
  JobPayload,
  Message,
  SessionsDetail,
} from '../shared/types';
import { assembleContext, roundsFromMessages } from '../memory/assemble';
import { rankMemories, type ScoredMemory } from '../memory/recall';
import { embeddingReady, hasLlm, loadConfig, saveConfig, toPublicConfig } from '../storage/config';
import {
  addMessage,
  cancelJobsForConversation,
  cleanupOrphans,
  countPendingJobs,
  createConversation,
  deleteConversationCascade,
  getAsset,
  getConversation,
  getLastRound,
  getMessages,
  getProfile,
  getRecentMessages,
  listConversations,
  listJobsByStatus,
  listMemories,
  patchConversation,
  putAsset,
  putJob,
  putMemory,
  refreshMemoryCount,
  renameConversation,
} from '../storage/repo';
import { embedTexts, warmupEmbedding } from './embedding';
import { buildExportMessages, stripMarkdownFence } from './exportdoc';
import {
  looksLikeContextOverflow,
  looksLikeImageRejection,
  streamChat,
  type WireMessage,
  type WirePart,
} from './llm';
import { beginChat, endChat, enqueueJob, kickQueue, setJobNotifier } from './queue';
import { buildSummaryMessages, buildSummaryPlan, type SummaryInput } from './summarize';

/* ----------------------------- runtime state ------------------------------- */

const ports = new Set<chrome.runtime.Port>();

interface ActiveRun {
  conversationId: string;
  controller: AbortController;
}
/** runId → active generation; also used to abort everything belonging to a deleted session. */
const runs = new Map<string, ActiveRun>();

/**
 * MV3 workers are killed after ~30s without events. A pending fetch with no
 * bytes yet (slow reasoning models, long prompts) produces no events, so the
 * worker could die before the first token. While any run is active we call an
 * extension API periodically (and the content script also pings the port), both
 * of which reset the idle timer.
 */
let keepAliveTimer: ReturnType<typeof setInterval> | null = null;
let keepAliveRefs = 0;

function startKeepAlive(): void {
  keepAliveRefs++;
  if (keepAliveTimer !== null) return;
  keepAliveTimer = setInterval(() => {
    try {
      void Promise.resolve(chrome.runtime.getPlatformInfo()).catch(() => {});
    } catch {
      /* worker is going away */
    }
  }, 15000);
}

function stopKeepAlive(): void {
  keepAliveRefs = Math.max(0, keepAliveRefs - 1);
  if (keepAliveRefs > 0 || keepAliveTimer === null) return;
  clearInterval(keepAliveTimer);
  keepAliveTimer = null;
}

function post(port: chrome.runtime.Port, message: PortServerMessage): void {
  try {
    port.postMessage(message);
  } catch {
    /* port was closed by the page */
  }
}

function broadcastJobs(conversationId: string, pending: number): void {
  for (const port of ports) post(port, { t: 'jobs', conversationId, pending });
}

setJobNotifier((conversationId, pending) => broadcastJobs(conversationId, pending));

/* --------------------------------- helpers ---------------------------------- */

async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${blob.type || 'image/jpeg'};base64,${btoa(binary)}`;
}

function dataUrlToBlob(dataUrl: string): { blob: Blob; mime: string } {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) throw new ApiError('bad_data_url', '图片数据格式无效');
  const head = dataUrl.slice(0, comma);
  const mime = /data:([^;]+)/.exec(head)?.[1] ?? 'image/jpeg';
  const bin = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { blob: new Blob([bytes], { type: mime }), mime };
}

async function loadImageParts(ids: string[]): Promise<WirePart[]> {
  const assets = await Promise.all(ids.map((id) => getAsset(id)));
  const parts = await Promise.all(
    assets.map(async (asset): Promise<WirePart | null> => {
      if (!asset) return null;
      return { type: 'image_url', image_url: { url: await blobToDataUrl(asset.blob) } };
    }),
  );
  return parts.filter((p): p is WirePart => p !== null);
}

/* -------------------------------- session ops ------------------------------- */

/**
 * Delete a session with full cascade:
 *   abort its in-flight runs → cancel its jobs → single-transaction delete of
 *   all six stores → notify UIs. Job writers re-check that the session still
 *   exists, so a late extraction can never resurrect deleted memories.
 */
async function deleteSession(id: string): Promise<{ deleted: boolean }> {
  for (const [runId, run] of [...runs.entries()]) {
    if (run.conversationId === id) {
      run.controller.abort();
      runs.delete(runId);
    }
  }
  await cancelJobsForConversation(id);
  const deleted = await deleteConversationCascade(id);
  console.info(`[sightchat] session deleted: ${deleted.messages} messages, ${deleted.memories} memories`);
  broadcastJobs(id, 0);
  return { deleted: true };
}

/* --------------------------------- chat flow -------------------------------- */

/**
 * Turn a bare "Failed to fetch" into something the user can act on: either the
 * host permission for the API origin was never granted, or the origin really is
 * unreachable (offline, DNS, firewall, missing proxy).
 */
async function enrichFetchError(err: unknown, baseUrl: string): Promise<unknown> {
  const info = errorInfo(err);
  if (info.code !== 'network') return err;
  const origin = originOf(baseUrl);
  if (!origin) return err;
  const pattern = originPattern(baseUrl);
  let granted = true;
  if (pattern) {
    try {
      granted = await chrome.permissions.contains({ origins: [pattern] });
    } catch {
      granted = true;
    }
  }
  if (!granted) {
    return new ApiError('perm_denied', `未授权访问 ${origin}，请在设置页点击「授予访问权限」`);
  }
  return new ApiError('network', `无法连接 ${origin}，请检查接口地址、网络或代理`);
}

async function handleChat(port: chrome.runtime.Port, msg: PortChatMessage): Promise<void> {
  const { runId, conversationId } = msg;
  const controller = new AbortController();
  runs.set(runId, { conversationId, controller });
  startKeepAlive();
  beginChat();

  try {
    const config = await loadConfig();
    if (!hasLlm(config)) {
      post(port, {
        t: 'error',
        runId,
        code: 'not_configured',
        message: '尚未配置模型，请先到设置页填写。',
      });
      return;
    }

    // Everything needed for the first prompt is independent of config except
    // the embedding call, so start them all together instead of stacking waits.
    const recallEnabled = embeddingReady(config);
    const queryText = [msg.selection.slice(0, 400), msg.text].filter(Boolean).join('\n');
    const [convBefore, messages, profile, lastRound, pool, embedded, imageParts] = await Promise.all([
      getConversation(conversationId),
      getRecentMessages(conversationId),
      getProfile(conversationId).then((p) => p ?? null),
      getLastRound(conversationId),
      recallEnabled ? listMemories(conversationId) : Promise.resolve([]),
      recallEnabled
        ? embedTexts(config.embedding, [queryText], AbortSignal.timeout(RECALL_TIMEOUT_MS)).catch(
            (err: unknown) => {
              console.warn('[sightchat] recall failed; continuing without memories', err);
              return null;
            },
          )
        : Promise.resolve(null),
      loadImageParts(msg.assetIds),
    ]);
    if (!convBefore) {
      post(port, { t: 'error', runId, code: 'no_conversation', message: '会话不存在，请新建会话后再发送' });
      return;
    }

    const nextRound = lastRound + 1;
    // Recall runs only inside this conversation's memory set. A timed-out or
    // failed embedding degrades to no memories rather than blocking the chat.
    let memories: ScoredMemory[] = [];
    if (pool.length > 0 && embedded) {
      memories = rankMemories(pool, embedded.vectors[0], {
        model: embedded.model,
        dim: embedded.dim,
      });
    }

    let history = roundsFromMessages(messages, SHORT_TERM_ROUNDS);
    let recallList = memories;
    let contextWindow =
      config.llm.contextWindow > 0 ? config.llm.contextWindow : lookupModel(config.llm.model).contextWindow;
    let includeImages = imageParts.length > 0;

    type Assembled = ReturnType<typeof assembleContext>;
    let assembledOut: Assembled | null = null;

    /**
     * One request attempt: assemble within the current budget, send, stream.
     * Keeps assembling separate so the 400 fallbacks below can shrink the
     * prompt (drop memories, then history) or drop images and try again.
     */
    const runAttempt = async (): Promise<{ text: string; reasoning: string; finishReason: string }> => {
      const assembled = assembleContext({
        systemPrompt: config.systemPrompt,
        profile,
        memories: recallList,
        summary: convBefore.summary,
        selection: msg.selection,
        history,
        userText: msg.text,
        imageCount: includeImages ? imageParts.length : 0,
        contextWindow,
        maxTokens: config.llm.maxTokens,
      });
      assembledOut = assembled;
      post(port, { t: 'meta', runId, meta: assembled.meta });

      const wire: WireMessage[] = [{ role: 'system', content: assembled.systemText }];
      for (const r of assembled.history) {
        wire.push({ role: 'user', content: r.user });
        wire.push({ role: 'assistant', content: r.assistant });
      }
      const userText = [assembled.selectionText, assembled.userText].filter(Boolean).join('\n\n');
      if (includeImages && imageParts.length > 0) {
        wire.push({ role: 'user', content: [{ type: 'text', text: userText }, ...imageParts] });
      } else {
        wire.push({ role: 'user', content: userText });
      }

      let text = '';
      let reasoning = '';
      const result = await streamChat(config.llm, wire, controller.signal, (delta) => {
        if (delta.text) text += delta.text;
        if (delta.reasoning) reasoning += delta.reasoning;
        post(port, { t: 'delta', runId, text: delta.text, reasoning: delta.reasoning });
      });
      return { text, reasoning, finishReason: result.finishReason };
    };

    let streamedText = '';
    let streamedReasoning = '';
    let finishReason = 'stop';
    let aborted = false;
    let notice = '';
    let contextRetried = false;
    let imageRetried = false;

    for (;;) {
      try {
        const out = await runAttempt();
        streamedText = out.text;
        streamedReasoning = out.reasoning;
        finishReason = out.finishReason;
        break;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          aborted = true;
          finishReason = 'aborted';
          break;
        }
        const isHttp400 = err instanceof ApiError && err.code === 'http_400';
        const detail = err instanceof Error ? err.message : '';
        // 400 + context overflow: prune memories first, then history, shrink the budget, retry once.
        if (isHttp400 && !contextRetried && looksLikeContextOverflow(detail)) {
          contextRetried = true;
          if (recallList.length > 0) recallList = [];
          else if (history.length > MIN_KEEP_ROUNDS) history = history.slice(-MIN_KEEP_ROUNDS);
          contextWindow = Math.max(2048, Math.floor(contextWindow * 0.6));
          notice = '已自动压缩上下文并重试';
          continue;
        }
        // 400 + image parts rejected: drop the images, retry once, tell the user why.
        if (isHttp400 && !imageRetried && includeImages && looksLikeImageRejection(detail)) {
          imageRetried = true;
          includeImages = false;
          notice = '模型不支持图片，已去掉图片重试';
          continue;
        }
        throw err;
      }
    }
    if (!assembledOut) throw new ApiError('assemble_failed', '上下文组装失败');
    const meta = (assembledOut as Assembled).meta;

    let assistantMessageId = '';
    let newMessages: Message[] = [];
    let updatedConversation: Conversation | undefined;
    if (!aborted || streamedText.trim().length > 0) {
      const convNow = await getConversation(conversationId);
      if (convNow) {
        const t = now();
        const userMsg: Message = {
          id: newId('msg'),
          conversationId,
          round: nextRound,
          role: 'user',
          content: msg.text,
          assets: [...msg.assetIds],
          tokens: estimateTokens(msg.text) + meta.selectionTokens,
          createdAt: t,
          injected: meta,
        };
        assistantMessageId = newId('msg');
        const assistantMsg: Message = {
          id: assistantMessageId,
          conversationId,
          round: nextRound,
          role: 'assistant',
          content: streamedText,
          reasoning: streamedReasoning || undefined,
          assets: [],
          tokens: estimateTokens(streamedText),
          createdAt: t + 1,
          finishReason,
          truncated: finishReason === 'length',
        };
        await addMessage(userMsg);
        await addMessage(assistantMsg);
        newMessages = [userMsg, assistantMsg];

        const patch: Partial<Conversation> = {
          messageCount: (convNow.messageCount ?? 0) + 2,
          updatedAt: now(),
        };
        if (convNow.title === '新会话' && nextRound === 1) {
          patch.title = msg.text.trim().slice(0, 20) || '新会话';
        }
        updatedConversation = (await patchConversation(conversationId, patch)) ?? convNow;
      }
    }

    // Send done immediately; follow-up jobs are written asynchronously so they
    // never delay the user's completion signal.
    post(port, {
      t: 'done',
      runId,
      finishReason,
      aborted,
      truncated: finishReason === 'length',
      assistantMessageId,
      notice: notice || undefined,
      newMessages: newMessages.length > 0 ? newMessages : undefined,
      conversation: updatedConversation,
    });
    if (updatedConversation) {
      startKeepAlive();
      void scheduleFollowUps(config, conversationId, nextRound, msg, streamedText)
        .catch((err: unknown) => console.warn('[sightchat] follow-up scheduling failed', err))
        .finally(() => {
          if (runs.size === 0) stopKeepAlive();
        });
    }
  } catch (err) {
    const cfg = await loadConfig().catch(() => null);
    const info = errorInfo(await enrichFetchError(err, cfg?.llm.baseUrl ?? ''));
    post(port, { t: 'error', runId, code: info.code, message: info.message });
  } finally {
    runs.delete(runId);
    if (runs.size === 0) stopKeepAlive();
    endChat();
  }
}

/** After a completed round: enqueue incremental summary + memory extraction jobs. */
async function scheduleFollowUps(
  config: AppConfig,
  conversationId: string,
  round: number,
  msg: PortChatMessage,
  assistantText: string,
): Promise<void> {
  const conv = await getConversation(conversationId);
  if (!conv) return;

  // Incremental summary once rounds slide out of the 10-round window.
  if (config.ui.summaryEnabled && round > SHORT_TERM_ROUNDS) {
    const fromRound = conv.summaryThroughRound + 1;
    const toRound = round - SHORT_TERM_ROUNDS;
    if (toRound >= fromRound) {
      await enqueueJob({ conversationId, type: 'summary', payload: { fromRound, toRound } });
    }
  }

  // Memory extraction: every N rounds. The job row is written to IndexedDB
  // BEFORE any network call so a killed service worker can resume it later.
  const every = Math.max(1, Math.floor(config.ui.extractEveryN));
  if (embeddingReady(config) && round % every === 0 && assistantText.trim().length > 0) {
    const payload: JobPayload = {
      round,
      userText: msg.text,
      assistantText,
      selection: msg.selection,
    };
    await enqueueJob({ conversationId, type: 'extract', payload });
  }

  // Profile maintenance: every PROFILE_MERGE_EVERY_ROUNDS rounds, ask the model
  // to merge / compress the structured profile fields in one pass.
  if (assistantText.trim().length > 0 && round % PROFILE_MERGE_EVERY_ROUNDS === 0) {
    await enqueueJob({ conversationId, type: 'profile', payload: { round } });
  }

  broadcastJobs(conversationId, await countPendingJobs(conversationId));
  if (config.ui.autoExtract) kickQueue();
}

/**
 * Stream a structured page/video summary into the current conversation.
 * Long inputs are split into bounded chunks (map pass) and then reduced; short
 * inputs take a single pass. Summaries are saved as a normal round but do not
 * trigger memory extraction jobs, so page text cannot pollute long-term memory.
 */
async function handleSummarize(port: chrome.runtime.Port, msg: PortSummarizeMessage): Promise<void> {
  const { runId, conversationId } = msg;
  const controller = new AbortController();
  runs.set(runId, { conversationId, controller });
  startKeepAlive();
  beginChat();
  let text = '';
  let aborted = false;

  try {
    const config = await loadConfig();
    if (!hasLlm(config)) {
      post(port, { t: 'error', runId, code: 'not_configured', message: '尚未配置模型，请先到设置页填写。' });
      return;
    }
    const conv = await getConversation(conversationId);
    if (!conv) {
      post(port, { t: 'error', runId, code: 'no_conversation', message: '会话不存在，请新建会话后再试' });
      return;
    }
    const input: SummaryInput = {
      kind: msg.kind,
      title: msg.title,
      url: msg.url,
      content: msg.content,
      durationSec: msg.durationSec,
    };
    const onDelta = (delta: { text?: string }): void => {
      if (!delta.text) return;
      text += delta.text;
      post(port, { t: 'delta', runId, text: delta.text });
    };
    const plan = buildSummaryPlan(input, config.llm.contextWindow, config.llm.maxTokens);
    if (plan.chunks.length === 1) {
      await streamChat(config.llm, buildSummaryMessages(input, plan, 'single'), controller.signal, onDelta);
    } else {
      post(port, { t: 'status', runId, text: `正在分块整理（共 ${plan.chunks.length} 段）…` });
      const outlines: string[] = [];
      for (let i = 0; i < plan.chunks.length; i++) {
        if (controller.signal.aborted) break;
        const out = await streamChat(
          config.llm,
          buildSummaryMessages(input, plan, 'map', plan.chunks[i]),
          controller.signal,
          () => {},
        );
        if (out.text.trim()) outlines.push(out.text.trim());
        post(port, { t: 'status', runId, text: `正在分块整理（${i + 1}/${plan.chunks.length}）…` });
      }
      if (!controller.signal.aborted && outlines.length > 0) {
        const reduced: SummaryInput = { ...input, content: outlines.join('\n\n') };
        const reducePlan = buildSummaryPlan(reduced, config.llm.contextWindow, config.llm.maxTokens);
        await streamChat(
          config.llm,
          buildSummaryMessages(reduced, reducePlan, 'reduce'),
          controller.signal,
          onDelta,
        );
      }
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      aborted = true;
    } else {
      const cfg = await loadConfig().catch(() => null);
      const info = errorInfo(await enrichFetchError(err, cfg?.llm.baseUrl ?? ''));
      post(port, { t: 'error', runId, code: info.code, message: info.message });
      return;
    }
  } finally {
    runs.delete(runId);
    if (runs.size === 0) stopKeepAlive();
    endChat();
  }

  const convNow = await getConversation(conversationId);
  if (convNow && text.trim()) {
    const messages = await getMessages(conversationId);
    const nextRound = messages.reduce((max, m) => Math.max(max, m.round), 0) + 1;
    const t = now();
    const label = `${msg.kind === 'video' ? '视频总结' : '整页速读'}：${msg.title || '当前页面'}`;
    await addMessage({
      id: newId('msg'),
      conversationId,
      round: nextRound,
      role: 'user',
      content: label,
      assets: [],
      tokens: estimateTokens(label),
      createdAt: t,
    });
    await addMessage({
      id: newId('msg'),
      conversationId,
      round: nextRound,
      role: 'assistant',
      content: text,
      assets: [],
      tokens: estimateTokens(text),
      createdAt: t + 1,
      finishReason: aborted ? 'aborted' : 'stop',
    });
    const patch: Partial<Conversation> = { messageCount: (convNow.messageCount ?? 0) + 2, updatedAt: now() };
    if (convNow.title === '新会话' && nextRound === 1) patch.title = (msg.title || label).slice(0, 20);
    await patchConversation(conversationId, patch);
  }
  post(port, {
    t: 'done',
    runId,
    finishReason: aborted ? 'aborted' : 'stop',
    aborted,
    truncated: false,
    assistantMessageId: '',
  });
}

/* ---------------------------------- RPC ------------------------------------- */

async function handleRpc(req: RpcRequest): Promise<unknown> {
  switch (req.rpc) {
    case 'config.public':
      return toPublicConfig(await loadConfig());
    case 'ui.set': {
      const config = await loadConfig();
      config.ui = { ...config.ui, ...req.args.patch };
      await saveConfig(config);
      return toPublicConfig(config);
    }
    case 'ui.open': {
      // Opening options from the worker survives pages where window.open is
      // blocked by the site's popup policy.
      const route = req.args.route;
      await chrome.tabs.create({ url: chrome.runtime.getURL(`options.html#/${route}`) });
      return { opened: true };
    }
    case 'memories.reembed': {
      const conv = await getConversation(req.args.conversationId);
      if (!conv) throw new ApiError('not_found', '会话不存在');
      const config = await loadConfig();
      const expectedModel =
        config.embedding.provider === 'local' ? config.embedding.localModel : config.embedding.model;
      const mems = await listMemories(conv.id);
      const stale = mems.filter((m) => !m.vector || m.vector.length === 0 || m.model !== expectedModel);
      let updated = 0;
      for (let i = 0; i < stale.length; i += 16) {
        const batch = stale.slice(i, i + 16);
        const res = await embedTexts(
          config.embedding,
          batch.map((m) => m.text),
          AbortSignal.timeout(TEST_TIMEOUT_MS),
        );
        for (let j = 0; j < batch.length; j++) {
          const vector = res.vectors[j];
          if (!vector) continue;
          batch[j].vector = vector;
          batch[j].model = res.model;
          batch[j].dim = res.dim;
          batch[j].updatedAt = now();
          await putMemory(batch[j]);
          updated++;
        }
      }
      await refreshMemoryCount(conv.id);
      return { updated, skipped: mems.length - stale.length };
    }
    case 'sessions.list':
      return listConversations();
    case 'sessions.create':
      return createConversation(req.args);
    case 'sessions.rename':
      return renameConversation(req.args.id, req.args.title);
    case 'sessions.delete':
      return deleteSession(req.args.id);
    case 'sessions.messages':
      return getMessages(req.args.id);
    case 'sessions.detail': {
      const conv = await getConversation(req.args.id);
      if (!conv) throw new ApiError('not_found', '会话不存在');
      const [messages, profile, pending] = await Promise.all([
        getMessages(conv.id),
        getProfile(conv.id),
        countPendingJobs(conv.id),
      ]);
      const detail: SessionsDetail = {
        conversation: conv,
        messages,
        profile: profile ?? null,
        pendingJobs: pending,
      };
      return detail;
    }
    case 'assets.put': {
      const { blob, mime } = dataUrlToBlob(req.args.dataUrl);
      const id = newId('asset');
      const record: AssetRecord = {
        id,
        conversationId: req.args.conversationId,
        blob,
        mime,
        width: req.args.width,
        height: req.args.height,
        bytes: blob.size,
        createdAt: now(),
      };
      await putAsset(record);
      return { id };
    }
    case 'assets.get': {
      const assets = await Promise.all(req.args.ids.map((id) => getAsset(id)));
      const out = await Promise.all(
        assets.map(async (asset) =>
          asset ? { id: asset.id, dataUrl: await blobToDataUrl(asset.blob) } : null,
        ),
      );
      return out.filter((item): item is { id: string; dataUrl: string } => item !== null);
    }
    case 'jobs.pending':
      return { pending: await countPendingJobs(req.args.conversationId) };
    case 'jobs.run': {
      const pending = await countPendingJobs(req.args.conversationId);
      kickQueue(true);
      return { ran: pending };
    }
    case 'sessions.exportMarkdown': {
      const conv = await getConversation(req.args.id);
      if (!conv) throw new ApiError('not_found', '会话不存在');
      const config = await loadConfig();
      if (!hasLlm(config)) throw new ApiError('not_configured', '请先配置模型 API');
      const messages = await getMessages(req.args.id);
      if (!messages.some((m) => m.content.trim())) throw new ApiError('empty', '会话没有可整理的内容');
      let result: Awaited<ReturnType<typeof streamChat>>;
      startKeepAlive();
      try {
        result = await streamChat(
          config.llm,
          buildExportMessages(conv, messages),
          AbortSignal.timeout(CHAT_REQUEST_TIMEOUT_MS),
          () => {},
        );
      } catch (err) {
        throw await enrichFetchError(err, config.llm.baseUrl);
      } finally {
        stopKeepAlive();
      }
      const markdown = stripMarkdownFence(result.text);
      if (!markdown) throw new ApiError('empty', '模型没有返回内容');
      return { markdown };
    }
    case 'test.llm': {
      const config = await loadConfig();
      const started = Date.now();
      let result: Awaited<ReturnType<typeof streamChat>>;
      try {
        result = await streamChat(
          config.llm,
          [{ role: 'user', content: '请只回复：OK' }],
          AbortSignal.timeout(TEST_TIMEOUT_MS),
          () => {},
        );
      } catch (err) {
        throw await enrichFetchError(err, config.llm.baseUrl);
      }
      return { latencyMs: Date.now() - started, reply: result.text.slice(0, 60), model: config.llm.model };
    }
    case 'test.embedding': {
      const config = await loadConfig();
      const started = Date.now();
      let res: Awaited<ReturnType<typeof embedTexts>>;
      try {
        res = await embedTexts(
          config.embedding,
          ['SightChat embedding test'],
          AbortSignal.timeout(TEST_TIMEOUT_MS),
        );
      } catch (err) {
        throw await enrichFetchError(
          err,
          config.embedding.provider === 'api' ? config.embedding.baseUrl : '',
        );
      }
      return { latencyMs: Date.now() - started, dim: res.dim, model: res.model };
    }
    case 'warmup.embedding': {
      warmupEmbedding((await loadConfig()).embedding);
      return { started: true };
    }
  }
}

/* ------------------------------ event wiring -------------------------------- */

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== PORT_NAME) return;
  ports.add(port);
  port.onDisconnect.addListener(() => ports.delete(port));
  port.onMessage.addListener((message: PortClientMessage) => {
    if (!message || typeof message !== 'object') return;
    if (message.t === 'chat') void handleChat(port, message);
    else if (message.t === 'summarize') void handleSummarize(port, message);
    else if (message.t === 'abort') runs.get(message.runId)?.controller.abort();
    // 'ping' needs no handling: receiving it already resets the worker idle timer.
  });
});

chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  if (!isRpcRequest(message)) return undefined;
  handleRpc(message).then(
    (data) => sendResponse({ ok: true, data } satisfies RpcResponse),
    (err: unknown) => sendResponse({ ok: false, error: errorInfo(err) } satisfies RpcResponse),
  );
  return true;
});

chrome.action.onClicked.addListener(() => {
  void chrome.tabs.create({ url: chrome.runtime.getURL('options.html') });
});

chrome.runtime.onInstalled.addListener((details) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'sightchat-ask-selection',
      title: '用 SightChat 提问所选文本',
      contexts: ['selection'],
    });
  });
  if (details.reason === 'install') {
    void chrome.tabs.create({ url: chrome.runtime.getURL('options.html#/welcome') });
  }
});

/**
 * Deliver the "ask selection" request to a tab. Tabs that were already open
 * when the extension was installed / reloaded have no content script yet (and
 * a reloaded content script's port is dead), so fall back to injecting it on
 * demand. activeTab (granted by the context-menu click) covers the injection.
 */
async function deliverContextMenuAsk(tabId: number, text: string): Promise<void> {
  const message = { t: 'contextMenuAsk', text };
  try {
    const res = (await chrome.tabs.sendMessage(tabId, message)) as { ok?: boolean } | undefined;
    if (res?.ok) return;
  } catch {
    /* no live receiver in this tab */
  }
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    await chrome.tabs.sendMessage(tabId, message);
  } catch (err) {
    console.warn('[sightchat] cannot inject content script into this tab', err);
  }
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== 'sightchat-ask-selection') return;
  const text = (info.selectionText ?? '').slice(0, MAX_SELECTION_CHARS);
  if (tab?.id != null && text) {
    void deliverContextMenuAsk(tab.id, text);
  }
});

/**
 * Boot: runs every time the service worker wakes up.
 *  1) sweep orphan rows (crash residue from interrupted deletes)
 *  2) reset jobs left in `running` (the SW died mid-job → resume them)
 *  3) kick the serial queue when auto-extraction is enabled
 *
 * NOTE: MV3 service workers are killed after ~30s idle. Anything not persisted
 * as a `jobs` row before the network call would be lost — that is exactly why
 * enqueueJob() writes to IndexedDB first and this function re-drains on boot.
 */
async function bootstrap(): Promise<void> {
  try {
    await cleanupOrphans();
    const stuck = await listJobsByStatus('running');
    for (const job of stuck) {
      job.status = 'pending';
      job.updatedAt = now();
      await putJob(job);
    }
    const config = await loadConfig();
    warmupEmbedding(config.embedding);
    if (config.ui.autoExtract) kickQueue();
  } catch (err) {
    console.warn('[sightchat] bootstrap failed', err);
  }
}

void bootstrap();
