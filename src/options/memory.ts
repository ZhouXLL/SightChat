import {
  PROFILE_FIELD_PATTERN,
  PROFILE_MAX_FIELDS,
  PROFILE_MAX_VALUE_CHARS,
  emptyProfile,
} from '../memory/profile';
import type { Conversation, MemoryRecord, ProfileRecord } from '../shared/types';
import {
  clearMemories,
  countMemories,
  deleteMemory,
  getProfile,
  listMemories,
  putProfile,
} from '../storage/repo';
import { buildBackup, importBackup, validateBackup } from './backup';
import { callRpc, downloadFile, esc, fmtTime, toast } from './dom';

const PAGE_SIZE = 20;

interface MemState {
  conversations: Conversation[];
  currentId: string;
  memories: MemoryRecord[];
  profile: ProfileRecord | null;
  pendingJobs: number;
  messageCount: number;
  query: string;
  tag: string;
  page: number;
  editingProfile: boolean;
}

export async function renderMemory(view: HTMLElement): Promise<void> {
  const state: MemState = {
    conversations: [],
    currentId: '',
    memories: [],
    profile: null,
    pendingJobs: 0,
    messageCount: 0,
    query: '',
    tag: '',
    page: 0,
    editingProfile: false,
  };

  view.innerHTML = `
    <div class="page-head">
      <div>
        <h1>记忆管理</h1>
        <p class="hint">每个会话的记忆与画像相互独立；删除会话会一并删除它的记忆。</p>
      </div>
      <div class="row">
        <select id="mem-conv"></select>
        <button class="btn ghost" id="mem-reload" type="button">刷新</button>
      </div>
    </div>

    <div class="grid-2">
      <section class="card">
        <h2>用户画像（当前会话） <span class="badge" id="mem-prof-count">0 字段</span></h2>
        <div id="mem-profile"></div>
        <div class="row" style="margin-top:10px">
          <button class="btn small" id="mem-profile-edit" type="button">编辑画像</button>
          <button class="btn ghost small" id="mem-profile-reset" type="button">重置该会话画像</button>
        </div>
      </section>
      <section class="card">
        <h2>会话信息</h2>
        <div id="mem-conv-info"></div>
        <div class="row" style="margin-top:10px">
          <button class="btn danger small" id="mem-delete-conv" type="button">删除该会话（含记忆）</button>
        </div>
      </section>
    </div>

    <section class="card">
      <h2>长期记忆 <span class="badge" id="mem-count">0 条</span></h2>
      <div class="row" style="margin-bottom:6px">
        <button class="btn" id="mem-run-jobs" type="button">整理待处理记忆 <span id="mem-pending"></span></button>
        <button class="btn danger" id="mem-clear" type="button">清空该会话全部记忆</button>
      </div>
      <div class="row" style="margin-bottom:8px">
        <input id="mem-search" type="search" placeholder="搜索记忆文本或标签…" style="flex:1 1 220px" />
        <select id="mem-tag" style="flex:0 1 180px"><option value="">全部标签</option></select>
      </div>
      <p class="hint" id="mem-notice"></p>
      <ul class="mem-list" id="mem-list"></ul>
      <div class="row" id="mem-pager" style="margin-top:8px;justify-content:center"></div>
    </section>

    <section class="card">
      <h2>备份（JSON）</h2>
      <div class="row">
        <button class="btn" id="bak-export-conv" type="button">导出当前会话</button>
        <button class="btn" id="bak-export-all" type="button">导出全部会话</button>
        <label class="btn file-btn">导入 JSON<input type="file" id="bak-import" accept="application/json,.json" hidden /></label>
        <label class="check" style="margin:0 0 0 6px"><input type="checkbox" id="bak-target-current" /> 导入到当前会话（默认新建会话）</label>
      </div>
      <p class="hint" id="bak-result"></p>
    </section>
  `;

  const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

  async function reload(): Promise<void> {
    state.conversations = await callRpc('sessions.list', {});
    const select = $<HTMLSelectElement>('mem-conv');
    if (state.conversations.length === 0) {
      select.innerHTML = '<option value="">（无会话）</option>';
      state.currentId = '';
      state.memories = [];
      state.profile = null;
      state.pendingJobs = 0;
      state.messageCount = 0;
      renderAll();
      return;
    }
    if (!state.conversations.some((c) => c.id === state.currentId)) {
      state.currentId = state.conversations[0].id;
    }
    select.innerHTML = state.conversations
      .map(
        (c) =>
          `<option value="${esc(c.id)}" ${c.id === state.currentId ? 'selected' : ''}>${esc(c.title)}（${c.memoryCount ?? 0} 条记忆）</option>`,
      )
      .join('');
    await loadCurrent();
  }

  async function loadCurrent(): Promise<void> {
    if (!state.currentId) {
      renderAll();
      return;
    }
    try {
      const detail = await callRpc('sessions.detail', { id: state.currentId });
      state.memories = await listMemories(state.currentId);
      state.profile = (await getProfile(state.currentId)) ?? detail.profile ?? null;
      state.pendingJobs = detail.pendingJobs;
      state.messageCount = detail.messages.length;
    } catch {
      state.currentId = '';
      await reload();
      return;
    }
    renderAll();
  }

  function renderProfile(): void {
    const conv = state.conversations.find((c) => c.id === state.currentId);
    const host = $('mem-profile');
    const editBtn = $<HTMLButtonElement>('mem-profile-edit');
    if (!conv) {
      host.innerHTML = '<div class="empty">暂无会话</div>';
      $('mem-prof-count').textContent = '0 字段';
      editBtn.disabled = true;
      return;
    }
    const fields = state.profile ? Object.entries(state.profile.fields).filter(([, v]) => v.trim()) : [];
    $('mem-prof-count').textContent = `${fields.length} 字段`;
    editBtn.disabled = false;
    if (state.editingProfile) {
      const lines = fields.map(([k, v]) => `${k}: ${v}`).join('\n');
      host.innerHTML = `
        <p class="hint">每行一个字段，格式为 <code>字段名: 值</code>；删除整行即移除该字段。</p>
        <textarea id="mem-profile-editor" rows="7" style="width:100%">${esc(lines)}</textarea>
        <div class="row" style="margin-top:8px">
          <button class="btn primary small" id="mem-profile-save" type="button">保存画像</button>
          <button class="btn ghost small" id="mem-profile-cancel" type="button">取消</button>
        </div>`;
      return;
    }
    host.innerHTML = fields.length
      ? `<dl class="kv">${fields.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>${
          state.profile?.summary
            ? `<p class="hint" style="margin-top:8px">${esc(state.profile.summary)}</p>`
            : ''
        }`
      : '<div class="empty">该会话还没有提炼出用户画像</div>';
  }

  function renderConvInfo(): void {
    const conv = state.conversations.find((c) => c.id === state.currentId);
    const host = $('mem-conv-info');
    if (!conv) {
      host.innerHTML =
        '<div class="empty">还没有任何会话。在网页里划词打开 SightChat 发送第一条消息后，这里就会出现它的记忆。</div>';
      return;
    }
    host.innerHTML = `
      <dl class="kv">
        <dt>标题</dt><dd>${esc(conv.title)}</dd>
        <dt>创建时间</dt><dd>${esc(fmtTime(conv.createdAt))}</dd>
        <dt>最后更新</dt><dd>${esc(fmtTime(conv.updatedAt))}</dd>
        <dt>消息数</dt><dd>${esc(state.messageCount)}</dd>
        <dt>记忆数</dt><dd>${esc(state.memories.length)}</dd>
        <dt>待整理</dt><dd>${esc(state.pendingJobs)}</dd>
        ${conv.pageTitle ? `<dt>来源页面</dt><dd>${esc(conv.pageTitle)}</dd>` : ''}
      </dl>`;
  }

  function renderMemories(): void {
    const count = $('mem-count');
    const pending = $('mem-pending');
    const notice = $('mem-notice');
    const list = $('mem-list');
    const pager = $('mem-pager');
    const tagSelect = $<HTMLSelectElement>('mem-tag');
    const conv = state.conversations.find((c) => c.id === state.currentId);

    if (!conv) {
      count.textContent = '0 条';
      pending.textContent = '';
      notice.textContent = '';
      list.innerHTML = '';
      pager.innerHTML = '';
      tagSelect.innerHTML = '<option value="">全部标签</option>';
      return;
    }

    const all = state.memories;
    const tags = [...new Set(all.flatMap((m) => m.tags ?? []))].sort();
    if (state.tag && !tags.includes(state.tag)) state.tag = '';
    tagSelect.innerHTML = [
      '<option value="">全部标签</option>',
      ...tags.map((t) => `<option value="${esc(t)}" ${t === state.tag ? 'selected' : ''}>${esc(t)}</option>`),
    ].join('');
    tagSelect.value = state.tag;

    count.textContent = `${all.length} 条`;
    pending.textContent = state.pendingJobs > 0 ? `(${state.pendingJobs})` : '';
    notice.textContent =
      state.pendingJobs > 0 ? `有 ${state.pendingJobs} 条记忆任务待整理，点击"整理待处理记忆"立即处理。` : '';

    if (all.length === 0) {
      list.innerHTML =
        '<li class="empty">该会话还没有长期记忆。完成 2 轮对话后会自动抽取（可在设置里调整）。</li>';
      pager.innerHTML = '';
      return;
    }

    const q = state.query.trim().toLowerCase();
    const filtered = all.filter((m) => {
      if (state.tag && !(m.tags ?? []).includes(state.tag)) return false;
      if (!q) return true;
      return m.text.toLowerCase().includes(q) || (m.tags ?? []).some((t) => t.toLowerCase().includes(q));
    });
    if (filtered.length === 0) {
      list.innerHTML = '<li class="empty">没有匹配的记忆。</li>';
      pager.innerHTML = '';
      return;
    }

    const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    state.page = Math.min(Math.max(0, state.page), pageCount - 1);
    const items = filtered.slice(state.page * PAGE_SIZE, (state.page + 1) * PAGE_SIZE);
    list.innerHTML = items
      .map(
        (m) => `
        <li class="mem-item" data-id="${esc(m.id)}">
          <div class="top">
            <div class="txt">${esc(m.text)}</div>
            <button class="btn danger small" data-act="del" type="button">删除</button>
          </div>
          <div class="meta">
            ${(m.tags ?? []).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}
            <span>重要度 ${esc((m.importance ?? 0.5).toFixed(2))}</span>
            <span>创建 ${esc(fmtTime(m.createdAt))}</span>
            <span>更新 ${esc(fmtTime(m.updatedAt))}</span>
            <span>召回 ${esc(m.recallCount ?? 0)} 次</span>
            ${m.dim ? `<span>向量 ${esc(m.dim)} 维</span>` : '<span>无向量</span>'}
          </div>
        </li>`,
      )
      .join('');
    pager.innerHTML =
      pageCount > 1
        ? `<button class="btn ghost small" data-page="prev" type="button" ${state.page === 0 ? 'disabled' : ''}>上一页</button>
           <span class="hint" style="align-self:center">第 ${state.page + 1} / ${pageCount} 页（共 ${filtered.length} 条）</span>
           <button class="btn ghost small" data-page="next" type="button" ${state.page >= pageCount - 1 ? 'disabled' : ''}>下一页</button>`
        : `<span class="hint">共 ${filtered.length} 条</span>`;
  }

  function renderAll(): void {
    renderProfile();
    renderConvInfo();
    renderMemories();
  }

  $('mem-conv').addEventListener('change', async () => {
    state.currentId = ($('mem-conv') as HTMLSelectElement).value;
    state.query = '';
    state.tag = '';
    state.page = 0;
    state.editingProfile = false;
    $<HTMLInputElement>('mem-search').value = '';
    await loadCurrent();
  });

  $('mem-search').addEventListener('input', () => {
    state.query = $<HTMLInputElement>('mem-search').value;
    state.page = 0;
    // Only the list region changes; the input itself is never re-rendered so focus is preserved.
    renderMemories();
  });

  $('mem-tag').addEventListener('change', () => {
    state.tag = $<HTMLSelectElement>('mem-tag').value;
    state.page = 0;
    renderMemories();
  });

  $('mem-pager').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-page]') as HTMLButtonElement | null;
    if (!btn || btn.disabled) return;
    state.page += btn.dataset.page === 'next' ? 1 : -1;
    renderMemories();
  });

  $('mem-profile-edit').addEventListener('click', () => {
    if (!state.currentId) return;
    state.editingProfile = true;
    renderProfile();
  });

  $('mem-profile').addEventListener('click', async (e) => {
    const target = e.target as HTMLElement;
    if (target.closest('#mem-profile-cancel')) {
      state.editingProfile = false;
      renderProfile();
      return;
    }
    if (!target.closest('#mem-profile-save')) return;
    if (!state.currentId) return;
    const editor = document.getElementById('mem-profile-editor') as HTMLTextAreaElement | null;
    if (!editor) return;
    const fields: Record<string, string> = {};
    const ignored: string[] = [];
    for (const rawLine of editor.value.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const idx = line.search(/[:：]/);
      if (idx <= 0) {
        ignored.push(line.slice(0, 16));
        continue;
      }
      const key = line.slice(0, idx).trim();
      const value = line
        .slice(idx + 1)
        .trim()
        .slice(0, PROFILE_MAX_VALUE_CHARS);
      if (!PROFILE_FIELD_PATTERN.test(key) || !value) {
        ignored.push(key.slice(0, 16));
        continue;
      }
      if (Object.keys(fields).length >= PROFILE_MAX_FIELDS && !(key in fields)) {
        ignored.push(key.slice(0, 16));
        continue;
      }
      fields[key] = value;
    }
    const base = state.profile ?? emptyProfile(state.currentId);
    const next: ProfileRecord = { ...base, fields, updatedAt: Date.now() };
    await putProfile(next);
    state.profile = next;
    state.editingProfile = false;
    renderProfile();
    toast(
      ignored.length > 0 ? `画像已保存（${ignored.length} 行被忽略：${ignored.join('、')}）` : '画像已保存',
      'ok',
    );
  });

  $('mem-reload').addEventListener('click', async () => {
    await reload();
    toast('已刷新', 'ok');
  });

  $('mem-list').addEventListener('click', async (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-act="del"]') as HTMLButtonElement | null;
    if (!btn) return;
    const item = btn.closest('.mem-item') as HTMLElement | null;
    const id = item?.dataset.id;
    if (!id) return;
    if (!window.confirm('确定删除这条记忆吗？')) return;
    await deleteMemory(id);
    toast('已删除', 'ok');
    await loadCurrent();
  });

  $('mem-profile-reset').addEventListener('click', async () => {
    if (!state.currentId) return;
    if (!window.confirm('确定重置该会话的用户画像吗？')) return;
    const reset = emptyProfile(state.currentId);
    await putProfile(reset);
    toast('画像已重置', 'ok');
    await loadCurrent();
  });

  $('mem-delete-conv').addEventListener('click', async () => {
    if (!state.currentId) return;
    const conv = state.conversations.find((c) => c.id === state.currentId);
    if (!conv) return;
    const msg = `确定删除会话「${conv.title}」吗？\n将同时删除它的 ${state.messageCount} 条消息、${state.memories.length} 条长期记忆、用户画像和附件，且无法恢复。`;
    if (!window.confirm(msg)) return;
    await callRpc('sessions.delete', { id: state.currentId });
    toast('会话及其记忆已删除', 'ok');
    state.currentId = '';
    await reload();
  });

  $('mem-run-jobs').addEventListener('click', async () => {
    if (!state.currentId) return;
    const res = await callRpc('jobs.run', { conversationId: state.currentId });
    toast(
      res.ran > 0 ? `已开始整理 ${res.ran} 条待处理记忆` : '没有待处理的记忆任务',
      res.ran > 0 ? 'ok' : 'info',
    );
    window.setTimeout(() => void loadCurrent(), 1500);
  });

  $('mem-clear').addEventListener('click', async () => {
    if (!state.currentId) return;
    const n = await countMemories(state.currentId);
    if (n === 0) {
      toast('该会话没有记忆', 'info');
      return;
    }
    if (
      !window.confirm(`确定清空该会话的全部 ${n} 条记忆吗？\n仅清空该会话，不影响其他会话；此操作无法恢复。`)
    )
      return;
    await clearMemories(state.currentId);
    toast('已清空该会话记忆', 'ok');
    await loadCurrent();
  });

  $('bak-export-conv').addEventListener('click', async () => {
    if (!state.currentId) return;
    const conv = state.conversations.find((c) => c.id === state.currentId);
    const backup = await buildBackup({ conversationId: state.currentId }, true);
    downloadFile(
      `sightchat-memories-${(conv?.title || 'session').replace(/[^\w\u4e00-\u9fa5-]+/g, '_').slice(0, 30)}.json`,
      JSON.stringify(backup, null, 2),
    );
    toast('已导出当前会话备份', 'ok');
  });

  $('bak-export-all').addEventListener('click', async () => {
    const backup = await buildBackup('all', true);
    downloadFile(
      `sightchat-memories-all-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(backup, null, 2),
    );
    toast(`已导出 ${backup.conversations.length} 个会话的备份`, 'ok');
  });

  $('bak-import').addEventListener('change', async (e) => {
    const fileInput = e.target as HTMLInputElement;
    const file = fileInput.files?.[0];
    if (!file) return;
    const out = $('bak-result');
    out.textContent = '正在导入…';
    try {
      const parsed: unknown = JSON.parse(await file.text());
      const backup = validateBackup(parsed);
      const toCurrent = ($('bak-target-current') as HTMLInputElement).checked && state.currentId;
      const summary = await importBackup(
        backup,
        toCurrent ? { mode: 'existing', conversationId: state.currentId } : { mode: 'new' },
      );
      for (const cid of summary.conversationIds) {
        try {
          await callRpc('memories.reembed', { conversationId: cid });
        } catch {
          /* re-embedding is best-effort; text is still imported */
        }
      }
      out.textContent = `导入完成：${summary.conversationIds.length} 个会话，新增 ${summary.memories} 条记忆，跳过重复 ${summary.skipped} 条。`;
      toast('导入完成', 'ok');
      await reload();
    } catch (err) {
      out.textContent = `导入失败：${err instanceof Error ? err.message : String(err)}`;
      toast('导入失败', 'error');
    } finally {
      fileInput.value = '';
    }
  });

  await reload();
}
