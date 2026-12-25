import { newId, now } from '../shared/ids';
import type { MemoryRecord } from '../shared/types';
import { emptyProfile } from '../memory/profile';
import { loadConfig } from '../storage/config';
import {
  createConversation,
  getConversation,
  getProfile,
  listConversations,
  listMemories,
  patchConversation,
  putMemory,
  putProfile,
  refreshMemoryCount,
} from '../storage/repo';

export interface BackupMemory {
  text: string;
  tags?: string[];
  importance?: number;
  createdAt?: number;
  updatedAt?: number;
  vector?: number[];
}

export interface BackupConversation {
  title: string;
  url?: string;
  pageTitle?: string;
  createdAt?: number;
  updatedAt?: number;
  summary?: string;
  profile?: { summary?: string; fields?: Record<string, string> } | null;
  memories: BackupMemory[];
}

export interface BackupFile {
  schemaVersion: number;
  exportedAt: string;
  embedding: { provider: string; model: string; dim: number | null };
  conversations: BackupConversation[];
}

export async function buildBackup(
  scope: 'all' | { conversationId: string },
  includeVectors = true,
): Promise<BackupFile> {
  const config = await loadConfig();
  const conversations =
    scope === 'all'
      ? await listConversations()
      : ([await getConversation(scope.conversationId)].filter(Boolean) as Awaited<
          ReturnType<typeof listConversations>
        >);

  const out: BackupConversation[] = [];
  let dim: number | null = null;
  for (const conv of conversations) {
    const memories = await listMemories(conv.id);
    const profile = await getProfile(conv.id);
    if (memories.length > 0 && memories[0].dim) dim = memories[0].dim;
    out.push({
      title: conv.title,
      url: conv.url,
      pageTitle: conv.pageTitle,
      createdAt: conv.createdAt,
      updatedAt: conv.updatedAt,
      summary: conv.summary,
      profile: profile ? { summary: profile.summary, fields: profile.fields } : null,
      memories: memories.map((m) => ({
        text: m.text,
        tags: m.tags,
        importance: m.importance,
        createdAt: m.createdAt,
        updatedAt: m.updatedAt,
        ...(includeVectors ? { vector: Array.from(m.vector) } : {}),
      })),
    });
  }
  return {
    schemaVersion: 3,
    exportedAt: new Date().toISOString(),
    embedding: {
      provider: config.embedding.provider,
      model: config.embedding.provider === 'local' ? config.embedding.localModel : config.embedding.model,
      dim,
    },
    conversations: out,
  };
}

export function validateBackup(input: unknown): BackupFile {
  if (!input || typeof input !== 'object') throw new Error('不是有效的备份文件');
  const obj = input as Partial<BackupFile>;
  if (obj.schemaVersion !== 3) throw new Error(`不支持的备份版本：${String(obj.schemaVersion)}（需要 3）`);
  if (!Array.isArray(obj.conversations)) throw new Error('备份缺少 conversations 数组');
  for (const conv of obj.conversations) {
    if (!conv || typeof conv !== 'object' || !Array.isArray(conv.memories))
      throw new Error('备份会话结构无效');
  }
  return obj as BackupFile;
}

export interface ImportTarget {
  mode: 'new' | 'existing';
  conversationId?: string;
}

export interface ImportSummary {
  conversationIds: string[];
  memories: number;
  skipped: number;
}

export async function importBackup(file: BackupFile, target: ImportTarget): Promise<ImportSummary> {
  const summary: ImportSummary = { conversationIds: [], memories: 0, skipped: 0 };
  const useExisting = target.mode === 'existing' && target.conversationId && file.conversations.length === 1;

  for (const bc of file.conversations) {
    let conversationId: string;
    if (useExisting && target.conversationId) {
      conversationId = target.conversationId;
    } else {
      const conv = await createConversation({ url: bc.url ?? '', pageTitle: bc.pageTitle ?? '' });
      await patchConversation(conv.id, {
        title: (bc.title || '导入的会话').slice(0, 80),
        summary: bc.summary ?? '',
      });
      conversationId = conv.id;
    }
    if (!summary.conversationIds.includes(conversationId)) summary.conversationIds.push(conversationId);

    const existing = await listMemories(conversationId);
    const seen = new Set(existing.map((m) => m.text));
    for (const bm of bc.memories) {
      const text = (bm.text ?? '').trim();
      if (!text || seen.has(text)) {
        summary.skipped++;
        continue;
      }
      seen.add(text);
      const vector =
        Array.isArray(bm.vector) && bm.vector.length > 0
          ? Float32Array.from(bm.vector.filter((n): n is number => typeof n === 'number'))
          : new Float32Array(0);
      const record: MemoryRecord = {
        id: newId('mem'),
        conversationId,
        text,
        vector,
        model: vector.length > 0 ? (file.embedding?.model ?? '') : '',
        dim: vector.length,
        tags: Array.isArray(bm.tags) ? bm.tags.map(String).slice(0, 6) : [],
        importance: typeof bm.importance === 'number' ? Math.min(1, Math.max(0, bm.importance)) : 0.5,
        createdAt: bm.createdAt ?? now(),
        updatedAt: bm.updatedAt ?? now(),
        lastUsedAt: 0,
        recallCount: 0,
      };
      await putMemory(record);
      summary.memories++;
    }

    if (bc.profile && bc.profile.fields && typeof bc.profile.fields === 'object') {
      const cur = (await getProfile(conversationId)) ?? emptyProfile(conversationId);
      for (const [key, value] of Object.entries(bc.profile.fields)) {
        if (typeof value === 'string' && value.trim() && Object.keys(cur.fields).length < 20) {
          cur.fields[key] = value.trim().slice(0, 160);
        }
      }
      if (bc.profile.summary) cur.summary = String(bc.profile.summary).slice(0, 500);
      cur.updatedAt = now();
      await putProfile(cur);
    }
    await refreshMemoryCount(conversationId);
  }
  return summary;
}
