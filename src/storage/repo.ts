import { SHORT_TERM_ROUNDS } from '../shared/constants';
import { newId, now } from '../shared/ids';
import type {
  AssetRecord,
  Conversation,
  JobRecord,
  JobStatus,
  MemoryRecord,
  Message,
  ProfileRecord,
} from '../shared/types';
import {
  dbCountByIndex,
  dbDelete,
  dbGet,
  dbGetAll,
  dbGetAllByIndex,
  dbPut,
  openDb,
  txDone,
  wrapRequest,
} from './db';

/* ------------------------------ conversations ------------------------------ */

export async function listConversations(): Promise<Conversation[]> {
  const all = await dbGetAll<Conversation>('conversations');
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getConversation(id: string): Promise<Conversation | undefined> {
  return dbGet<Conversation>('conversations', id);
}

export async function createConversation(meta: { url: string; pageTitle: string }): Promise<Conversation> {
  const t = now();
  const conv: Conversation = {
    id: newId('conv'),
    title: '新会话',
    createdAt: t,
    updatedAt: t,
    url: meta.url,
    pageTitle: meta.pageTitle,
    summary: '',
    summaryThroughRound: 0,
    messageCount: 0,
    memoryCount: 0,
  };
  await dbPut('conversations', conv);
  return conv;
}

export async function saveConversation(conv: Conversation): Promise<void> {
  await dbPut('conversations', conv);
}

export async function renameConversation(id: string, title: string): Promise<Conversation | undefined> {
  const conv = await getConversation(id);
  if (!conv) return undefined;
  conv.title = title.trim().slice(0, 80) || '新会话';
  conv.updatedAt = now();
  await saveConversation(conv);
  return conv;
}

/** Read-modify-write patch; returns the updated conversation or undefined if it was deleted. */
export async function patchConversation(
  id: string,
  patch: Partial<Conversation>,
): Promise<Conversation | undefined> {
  const conv = await getConversation(id);
  if (!conv) return undefined;
  const next: Conversation = { ...conv, ...patch, id: conv.id, updatedAt: now() };
  await saveConversation(next);
  return next;
}

/**
 * CASCADE DELETE — the single source of truth for removing a session.
 * One readwrite transaction across all six stores: any leftover row in any
 * store is a bug (verified by tests / manual checks).
 */
export async function deleteConversationCascade(id: string): Promise<{ messages: number; memories: number }> {
  const db = await openDb();
  const tx = db.transaction(
    ['conversations', 'messages', 'memories', 'profile', 'assets', 'jobs'],
    'readwrite',
  );
  const done = txDone(tx);
  let messages = 0;
  let memories = 0;

  tx.objectStore('conversations').delete(id);
  tx.objectStore('profile').delete(id);
  deleteByIndex(tx.objectStore('messages').index('byConversationOnly'), id, () => messages++);
  deleteByIndex(tx.objectStore('memories').index('byConversation'), id, () => memories++);
  deleteByIndex(tx.objectStore('assets').index('byConversation'), id);
  deleteByIndex(tx.objectStore('jobs').index('byConversation'), id);

  await done;
  return { messages, memories };
}

function deleteByIndex(index: IDBIndex, query: IDBValidKey, onDeleted?: () => void): void {
  const req = index.openCursor(query);
  req.onsuccess = () => {
    const cursor = req.result;
    if (!cursor) return;
    cursor.delete();
    onDeleted?.();
    cursor.continue();
  };
}

/* -------------------------------- messages --------------------------------- */

export async function getMessages(conversationId: string): Promise<Message[]> {
  const list = await dbGetAllByIndex<Message>('messages', 'byConversationOnly', conversationId);
  return list.sort((a, b) => a.round - b.round || a.createdAt - b.createdAt);
}

async function readMessagesByRound(
  conversationId: string,
  fromRound: number,
  toRound: number,
  direction: IDBCursorDirection,
  maxRounds?: number,
): Promise<Message[]> {
  const db = await openDb();
  const index = db.transaction('messages', 'readonly').objectStore('messages').index('byConversation');
  const range = IDBKeyRange.bound([conversationId, fromRound], [conversationId, toRound]);
  return new Promise<Message[]>((resolve, reject) => {
    const out: Message[] = [];
    const req = index.openCursor(range, direction);
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) {
        resolve(out);
        return;
      }
      const msg = cursor.value as Message;
      if (maxRounds !== undefined && out.length > 0 && Math.abs(out[0].round - msg.round) >= maxRounds) {
        resolve(out);
        return;
      }
      out.push(msg);
      cursor.continue();
    };
    req.onerror = () => reject(req.error ?? new Error('IndexedDB cursor failed'));
  });
}

/** Only load the short-term window needed for the next prompt, not a whole long session. */
export async function getRecentMessages(
  conversationId: string,
  limitRounds = SHORT_TERM_ROUNDS,
): Promise<Message[]> {
  const list = await readMessagesByRound(
    conversationId,
    0,
    Number.MAX_SAFE_INTEGER,
    'prev',
    limitRounds,
  );
  return list.sort((a, b) => a.round - b.round || a.createdAt - b.createdAt);
}

export async function getLastRound(conversationId: string): Promise<number> {
  const list = await readMessagesByRound(conversationId, 0, Number.MAX_SAFE_INTEGER, 'prev', 1);
  return list[0]?.round ?? 0;
}

export async function getMessagesByRoundRange(
  conversationId: string,
  fromRound: number,
  toRound: number,
): Promise<Message[]> {
  const list = await readMessagesByRound(conversationId, fromRound, toRound, 'next');
  return list.sort((a, b) => a.round - b.round || a.createdAt - b.createdAt);
}

export async function addMessage(message: Message): Promise<void> {
  await dbPut('messages', message);
}

export async function getMessage(id: string): Promise<Message | undefined> {
  return dbGet<Message>('messages', id);
}

/* -------------------------------- memories --------------------------------- */

export async function listMemories(conversationId: string): Promise<MemoryRecord[]> {
  const list = await dbGetAllByIndex<MemoryRecord>('memories', 'byConversation', conversationId);
  return list.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getMemory(id: string): Promise<MemoryRecord | undefined> {
  return dbGet<MemoryRecord>('memories', id);
}

export async function putMemory(memory: MemoryRecord): Promise<void> {
  await dbPut('memories', memory);
}

export async function deleteMemory(id: string): Promise<void> {
  const mem = await getMemory(id);
  if (!mem) return;
  await dbDelete('memories', id);
  await refreshMemoryCount(mem.conversationId);
}

export async function countMemories(conversationId: string): Promise<number> {
  return dbCountByIndex('memories', 'byConversation', conversationId);
}

export async function clearMemories(conversationId: string): Promise<number> {
  const db = await openDb();
  const tx = db.transaction(['memories', 'conversations'], 'readwrite');
  const done = txDone(tx);
  let removed = 0;
  deleteByIndex(tx.objectStore('memories').index('byConversation'), conversationId, () => removed++);
  const convStore = tx.objectStore('conversations');
  const req = convStore.get(conversationId);
  req.onsuccess = () => {
    const conv = req.result as Conversation | undefined;
    if (conv) {
      conv.memoryCount = 0;
      conv.updatedAt = Date.now();
      convStore.put(conv);
    }
  };
  await done;
  return removed;
}

export async function refreshMemoryCount(conversationId: string): Promise<void> {
  const count = await countMemories(conversationId);
  const conv = await getConversation(conversationId);
  if (!conv) return;
  await patchConversation(conversationId, { memoryCount: count });
}

/* --------------------------------- profile --------------------------------- */

export async function getProfile(conversationId: string): Promise<ProfileRecord | undefined> {
  return dbGet<ProfileRecord>('profile', conversationId);
}

export async function putProfile(profile: ProfileRecord): Promise<void> {
  await dbPut('profile', profile);
}

/* --------------------------------- assets ---------------------------------- */

export async function putAsset(asset: AssetRecord): Promise<void> {
  await dbPut('assets', asset);
}

export async function getAsset(id: string): Promise<AssetRecord | undefined> {
  return dbGet<AssetRecord>('assets', id);
}

/* ---------------------------------- jobs ----------------------------------- */

export async function putJob(job: JobRecord): Promise<void> {
  await dbPut('jobs', job);
}

export async function getJob(id: string): Promise<JobRecord | undefined> {
  return dbGet<JobRecord>('jobs', id);
}

export async function listJobsByStatus(status: JobStatus): Promise<JobRecord[]> {
  return dbGetAllByIndex<JobRecord>('jobs', 'byStatus', status);
}

export async function listJobsForConversation(conversationId: string): Promise<JobRecord[]> {
  return dbGetAllByIndex<JobRecord>('jobs', 'byConversation', conversationId);
}

export async function countPendingJobs(conversationId: string): Promise<number> {
  const jobs = await listJobsForConversation(conversationId);
  return jobs.filter((j) => j.status === 'pending' || j.status === 'running').length;
}

/** Mark pending/running jobs of a conversation as cancelled (before deleting the session). */
export async function cancelJobsForConversation(conversationId: string): Promise<number> {
  const jobs = await listJobsForConversation(conversationId);
  let n = 0;
  for (const job of jobs) {
    if (job.status === 'pending' || job.status === 'running') {
      job.status = 'cancelled';
      job.updatedAt = now();
      await putJob(job);
      n++;
    }
  }
  return n;
}

/* ----------------------------- orphan cleanup ------------------------------ */

/**
 * Sweep rows whose conversation no longer exists (crash residue). Runs on every
 * service worker start — cheap because tables are small, and guarantees the
 * cascade invariant even if a previous delete was interrupted.
 */
export async function cleanupOrphans(): Promise<number> {
  const convs = await dbGetAll<Conversation>('conversations');
  const alive = new Set(convs.map((c) => c.id));
  const db = await openDb();
  const stores = ['messages', 'memories', 'profile', 'assets', 'jobs'] as const;
  const tx = db.transaction([...stores], 'readwrite');
  const done = txDone(tx);
  let removed = 0;

  for (const name of stores) {
    const store = tx.objectStore(name);
    const req = store.openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      const record = cursor.value as { conversationId?: string };
      if (typeof record.conversationId === 'string' && !alive.has(record.conversationId)) {
        cursor.delete();
        removed++;
      }
      cursor.continue();
    };
  }
  await done;
  return removed;
}

/** Read every memory row (used by backup export). */
export async function getAllMemories(): Promise<MemoryRecord[]> {
  return dbGetAll<MemoryRecord>('memories');
}

/** Read every profile row (used by backup export). */
export async function getAllProfiles(): Promise<ProfileRecord[]> {
  return dbGetAll<ProfileRecord>('profile');
}

export async function deleteAllConversations(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(
    ['conversations', 'messages', 'memories', 'profile', 'assets', 'jobs'],
    'readwrite',
  );
  const done = txDone(tx);
  for (const name of ['conversations', 'messages', 'memories', 'profile', 'assets', 'jobs']) {
    tx.objectStore(name).clear();
  }
  await done;
}

export { wrapRequest };
