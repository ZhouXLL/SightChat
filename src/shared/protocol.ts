import type { Conversation, InjectedMeta, Message, PublicConfig, SessionsDetail, UiPrefs } from './types';

export interface PortChatMessage {
  t: 'chat';
  runId: string;
  conversationId: string;
  text: string;
  selection: string;
  assetIds: string[];
}

export interface PortSummarizeMessage {
  t: 'summarize';
  runId: string;
  conversationId: string;
  kind: 'page' | 'video';
  title: string;
  url: string;
  content: string;
  durationSec?: number;
  videoIndex?: number;
}

export interface PortAbortMessage {
  t: 'abort';
  runId: string;
}

/** Periodic keep-alive sent while a run is streaming (resets the SW idle timer). */
export interface PortPingMessage {
  t: 'ping';
}

export type PortClientMessage = PortChatMessage | PortSummarizeMessage | PortAbortMessage | PortPingMessage;

export interface PortDelta {
  t: 'delta';
  runId: string;
  text?: string;
  reasoning?: string;
}

export interface PortMeta {
  t: 'meta';
  runId: string;
  meta: InjectedMeta;
}

export interface PortDone {
  t: 'done';
  runId: string;
  finishReason: string;
  aborted: boolean;
  truncated: boolean;
  assistantMessageId: string;
  /** Optional one-off notice for the UI, e.g. "images were dropped and the request was retried". */
  notice?: string;
  /** Newly persisted messages, letting the UI append incrementally instead of refetching everything. */
  newMessages?: Message[];
  /** Updated conversation row after a chat round (title / messageCount / updatedAt). */
  conversation?: Conversation;
}

export interface PortError {
  t: 'error';
  runId: string;
  code: string;
  message: string;
}

export interface PortJobs {
  t: 'jobs';
  conversationId: string;
  pending: number;
}

/** Progress notice for multi-chunk summarization, shown in the thinking slot. */
export interface PortStatus {
  t: 'status';
  runId: string;
  text: string;
}

export type PortServerMessage = PortDelta | PortMeta | PortDone | PortError | PortJobs | PortStatus;

export interface RpcRequestMap {
  'sessions.list': Record<string, never>;
  'sessions.create': { url: string; pageTitle: string };
  'sessions.rename': { id: string; title: string };
  'sessions.delete': { id: string };
  'sessions.messages': { id: string };
  'sessions.detail': { id: string };
  'sessions.exportMarkdown': { id: string };
  'assets.put': { conversationId: string; dataUrl: string; width: number; height: number };
  'assets.get': { ids: string[] };
  'jobs.pending': { conversationId: string };
  'jobs.run': { conversationId: string };
  'config.public': Record<string, never>;
  'ui.set': { patch: Partial<UiPrefs> };
  'ui.open': { route: 'settings' | 'welcome' };
  'memories.reembed': { conversationId: string };
  'test.llm': Record<string, never>;
  'test.embedding': Record<string, never>;
  'warmup.embedding': Record<string, never>;
}

export type RpcMethod = keyof RpcRequestMap;

export type RpcRequest = {
  [K in RpcMethod]: { rpc: K; args: RpcRequestMap[K] };
}[RpcMethod];

export interface RpcError {
  code: string;
  message: string;
}

export type RpcResponse<T = unknown> = { ok: true; data: T } | { ok: false; error: RpcError };

export interface RpcResultMap {
  'sessions.list': Conversation[];
  'sessions.create': Conversation;
  'sessions.rename': Conversation;
  'sessions.delete': { deleted: boolean };
  'sessions.messages': Message[];
  'sessions.detail': SessionsDetail;
  'sessions.exportMarkdown': { markdown: string };
  'assets.put': { id: string };
  'assets.get': Array<{ id: string; dataUrl: string }>;
  'jobs.pending': { pending: number };
  'jobs.run': { ran: number };
  'config.public': PublicConfig;
  'ui.set': PublicConfig;
  'ui.open': { opened: boolean };
  'memories.reembed': { updated: number; skipped: number };
  'test.llm': { latencyMs: number; reply: string; model: string };
  'test.embedding': { latencyMs: number; dim: number; model: string };
  'warmup.embedding': { started: boolean };
}

export function isRpcRequest(value: unknown): value is RpcRequest {
  return typeof value === 'object' && value !== null && 'rpc' in value;
}
