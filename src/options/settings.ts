import { PROVIDER_TEMPLATES, lookupModel } from '../shared/models';
import type { AppConfig, EmbeddingProviderKind } from '../shared/types';
import { originOf, originPattern } from '../shared/url';
import { loadConfig, saveConfig } from '../storage/config';
import { deleteDatabase } from '../storage/db';
import { callRpc, esc, toast } from './dom';

export const LOCAL_MODELS = [
  { id: 'Xenova/all-MiniLM-L6-v2', label: 'all-MiniLM-L6-v2（约 23MB · 轻量，默认）' },
  { id: 'Xenova/bge-small-zh-v1.5', label: 'bge-small-zh-v1.5（约 90MB · 中文更准）' },
  {
    id: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
    label: 'paraphrase-multilingual-MiniLM-L12-v2（多语言）',
  },
];

/** Request host permissions for every API origin the config touches (must run from a user gesture). */
export async function requestOrigins(config: AppConfig): Promise<boolean> {
  const origins = new Set<string>();
  const chat = originPattern(config.llm.baseUrl);
  if (chat) origins.add(chat);
  if (config.embedding.provider === 'api') {
    const emb = originPattern(config.embedding.baseUrl);
    if (emb) origins.add(emb);
  }
  const list = [...origins];
  if (list.length === 0) return true;
  try {
    const already = await chrome.permissions.contains({ origins: list });
    if (already) return true;
    return await chrome.permissions.request({ origins: list });
  } catch {
    return false;
  }
}

/** Identifies the embedding model space: vectors are only comparable inside one signature. */
function embeddingSignature(c: AppConfig): string {
  const e = c.embedding;
  return e.provider === 'local' ? `local:${e.localModel}` : `api:${e.baseUrl}|${e.model}`;
}

/** Re-embed every conversation that has memories (used after switching embedding model). */
async function rebuildAllVectors(): Promise<{ updated: number; skipped: number; failed: number }> {
  const convs = await callRpc('sessions.list', {});
  let updated = 0;
  let skipped = 0;
  let failed = 0;
  for (const conv of convs) {
    if ((conv.memoryCount ?? 0) <= 0) continue;
    try {
      const res = await callRpc('memories.reembed', { conversationId: conv.id });
      updated += res.updated;
      skipped += res.skipped;
    } catch {
      failed += 1;
    }
  }
  return { updated, skipped, failed };
}

function input(id: string): HTMLInputElement {
  return document.getElementById(id) as HTMLInputElement;
}

function checkedRadio(name: string): string {
  const el = document.querySelector(`input[name="${name}"]:checked`) as HTMLInputElement | null;
  return el ? el.value : '';
}

export async function renderSettings(view: HTMLElement): Promise<void> {
  const config = await loadConfig();

  const llmProviderOptions = [
    '<option value="">— 选择模板自动填充 —</option>',
    ...PROVIDER_TEMPLATES.filter((p) => p.id !== 'custom').map(
      (p) => `<option value="${esc(p.id)}">${esc(p.label)}</option>`,
    ),
  ].join('');

  const localModelOptions = LOCAL_MODELS.map(
    (m) =>
      `<option value="${esc(m.id)}" ${config.embedding.localModel === m.id ? 'selected' : ''}>${esc(m.label)}</option>`,
  ).join('');

  const closeBehavior = config.ui.closeBehavior;

  view.innerHTML = `
    <div class="page-head">
      <h1>设置</h1>
    </div>

    <div class="grant-bar" id="grant-bar" hidden>
      <span id="grant-text"></span>
      <button class="btn small" id="btn-grant" type="button">授予访问权限</button>
    </div>

    <section class="card">
      <h2>大模型（OpenAI 兼容）</h2>
      <label><span class="lbl">服务商模板</span><select id="llm-provider">${llmProviderOptions}</select></label>
      <label><span class="lbl">接口地址（Base URL）</span><input id="llm-base" type="text" placeholder="https://api.openai.com/v1" value="${esc(config.llm.baseUrl)}" /></label>
      <label><span class="lbl">API Key</span><input id="llm-key" type="password" placeholder="sk-..." value="${esc(config.llm.apiKey)}" autocomplete="off" /></label>
      <div class="row">
        <label style="flex:2 1 240px"><span class="lbl">模型名称</span><input id="llm-model" type="text" list="llm-model-list" value="${esc(config.llm.model)}" /></label>
        <label style="flex:1 1 160px"><span class="lbl">上下文窗口（0 自动）</span><input id="llm-ctx" type="number" min="0" step="1024" value="${config.llm.contextWindow}" /></label>
      </div>
      <datalist id="llm-model-list"></datalist>
      <div class="mismatch" id="llm-mismatch" hidden></div>
      <div class="row">
        <label style="flex:1 1 110px"><span class="lbl">temperature</span><input id="llm-temp" type="number" step="0.1" min="0" max="2" value="${config.llm.temperature}" /></label>
        <label style="flex:1 1 110px"><span class="lbl">max_tokens（0 不传）</span><input id="llm-max" type="number" step="256" min="0" value="${config.llm.maxTokens}" /></label>
        <label style="flex:2 1 240px;align-self:flex-end"><span class="lbl">模型能力</span><div class="hint" id="llm-cap" style="padding-bottom:9px"></div></label>
      </div>
      <label><span class="lbl">系统提示词</span><textarea id="sys-prompt" rows="4">${esc(config.systemPrompt)}</textarea></label>
      <div class="row">
        <button class="btn" id="btn-test-llm" type="button">测试连接</button>
        <span class="hint" id="llm-result"></span>
      </div>
    </section>

    <section class="card">
      <h2>Embedding（记忆向量）</h2>
      <div class="row" style="margin-bottom:12px">
        <label class="radio"><input type="radio" name="emb-provider" value="local" ${config.embedding.provider === 'local' ? 'checked' : ''} /> 本地模型</label>
        <label class="radio"><input type="radio" name="emb-provider" value="api" ${config.embedding.provider === 'api' ? 'checked' : ''} /> Embedding API</label>
      </div>
      <div id="emb-local-box">
        <label><span class="lbl">本地模型</span><select id="emb-local-model">${localModelOptions}</select></label>
        <label><span class="lbl">模型镜像（可选）</span><input id="emb-mirror" type="text" placeholder="https://hf-mirror.com" value="${esc(config.embedding.localMirror)}" /></label>
      </div>
      <div id="emb-api-box">
        <label><span class="lbl">接口地址</span><input id="emb-base" type="text" placeholder="https://api.openai.com/v1" value="${esc(config.embedding.baseUrl)}" /></label>
        <label><span class="lbl">API Key</span><input id="emb-key" type="password" value="${esc(config.embedding.apiKey)}" autocomplete="off" /></label>
        <label><span class="lbl">模型名称</span><input id="emb-model" type="text" placeholder="text-embedding-3-small" value="${esc(config.embedding.model)}" /></label>
      </div>
      <div class="row">
        <button class="btn" id="btn-test-emb" type="button">测试 Embedding</button>
        <span class="hint" id="emb-result"></span>
      </div>
    </section>

    <section class="card">
      <h2>记忆与交互</h2>
      <div class="grid-2" style="gap:0 24px">
        <div>
          <label class="check"><input type="checkbox" id="ui-auto" ${config.ui.autoExtract ? 'checked' : ''} /> 自动抽取长期记忆</label>
          <label class="check"><input type="checkbox" id="ui-summary" ${config.ui.summaryEnabled ? 'checked' : ''} /> 自动生成会话摘要</label>
          <label class="check"><input type="checkbox" id="ui-autopopup" ${config.ui.autoPopup ? 'checked' : ''} /> 划词后自动弹出面板</label>
          <label class="check"><input type="checkbox" id="ui-speech" ${config.ui.speechEnabled ? 'checked' : ''} /> 启用语音输入</label>
          <label class="check"><input type="checkbox" id="ui-url" ${config.ui.includePageUrl ? 'checked' : ''} /> 记录页面 URL 与标题</label>
        </div>
        <div>
          <label><span class="lbl">抽取频率（每 N 轮）</span><input id="ui-every" type="number" min="1" max="20" value="${config.ui.extractEveryN}" /></label>
          <label><span class="lbl">语音识别语言</span><input id="ui-speech-lang" type="text" value="${esc(config.ui.speechLang)}" /></label>
          <label><span class="lbl">关闭面板时</span>
            <select id="ui-close">
              <option value="ask" ${closeBehavior === 'ask' ? 'selected' : ''}>每次询问</option>
              <option value="keep" ${closeBehavior === 'keep' ? 'selected' : ''}>保留会话</option>
              <option value="clear" ${closeBehavior === 'clear' ? 'selected' : ''}>清空本次会话</option>
            </select>
          </label>
        </div>
      </div>
    </section>

    <section class="card">
      <h2>数据</h2>
      <div class="row" style="margin-bottom:10px">
        <button class="btn" id="btn-reembed" type="button">重建记忆向量</button>
        <span class="hint" id="reembed-result"></span>
      </div>
      <div class="row">
        <button class="btn danger" id="btn-reset" type="button">重置全部数据</button>
      </div>
    </section>

    <div class="savebar">
      <button class="btn primary" id="btn-save" type="button">保存设置</button>
    </div>
  `;

  const providerSelect = input('llm-provider');
  const modelInput = input('llm-model');
  const embeddingLocalBox = document.getElementById('emb-local-box') as HTMLElement;
  const embeddingApiBox = document.getElementById('emb-api-box') as HTMLElement;

  function updateCap(): void {
    const info = lookupModel(modelInput.value);
    const cap = document.getElementById('llm-cap');
    if (!cap) return;
    cap.textContent = info.matched
      ? `${info.label} · ${info.contextWindow} · 图片 ${info.vision ? '支持' : '不支持'}`
      : `未识别 · ${info.contextWindow} 上下文`;
  }

  type Tpl = (typeof PROVIDER_TEMPLATES)[number];

  /** The provider template whose API origin matches this base URL, if any. */
  function templateByBase(base: string): Tpl | null {
    const origin = originOf(base);
    if (!origin) return null;
    return PROVIDER_TEMPLATES.find((t) => t.id !== 'custom' && originOf(t.baseUrl) === origin) ?? null;
  }

  /** The provider template that ships this model name, if any. */
  function templateByModel(model: string): Tpl | null {
    const m = model.trim();
    if (!m) return null;
    return (
      PROVIDER_TEMPLATES.find((t) => t.id !== 'custom' && (t.defaultModel === m || t.models.includes(m))) ??
      null
    );
  }

  function switchProvider(tpl: Tpl): void {
    input('llm-base').value = tpl.baseUrl;
    providerSelect.value = tpl.id;
    const list = document.getElementById('llm-model-list') as HTMLDataListElement | null;
    if (list) list.innerHTML = tpl.models.map((m) => `<option value="${esc(m)}"></option>`).join('');
    if (!tpl.needsKey) input('llm-key').placeholder = '无需密钥，可留空';
    updateCap();
    checkModelMismatch();
    void refreshGrant();
  }

  /**
   * Catch the classic mistake of picking a model name (e.g. deepseek-chat) while
   * the base URL is still the OpenAI default, so requests never hit the right API.
   */
  function checkModelMismatch(): void {
    const box = document.getElementById('llm-mismatch') as HTMLElement | null;
    if (!box) return;
    const base = input('llm-base').value.trim();
    const model = modelInput.value.trim();
    box.hidden = true;
    box.innerHTML = '';
    box.dataset.fix = '';
    box.dataset.tpl = '';
    if (!model) return;
    const current = templateByBase(base);
    const owner = templateByModel(model);
    if (!owner || owner.id === current?.id) return;
    if (!base || current?.id === 'openai') {
      box.hidden = false;
      box.dataset.fix = 'base';
      box.dataset.tpl = owner.id;
      box.innerHTML = `<span>${esc(model)} 属于 ${esc(owner.label)}，接口地址应改为 ${esc(owner.baseUrl)}</span><button class="btn small" id="btn-fix-llm" type="button">切换</button>`;
      return;
    }
    if (current) {
      box.hidden = false;
      box.dataset.fix = 'model';
      box.dataset.tpl = current.id;
      box.innerHTML = `<span>接口是 ${esc(current.label)}，${esc(model)} 属于 ${esc(owner.label)}</span><button class="btn small" id="btn-fix-llm" type="button">改用 ${esc(current.defaultModel)}</button>`;
    }
  }

  function applyTemplate(id: string): void {
    const tpl = PROVIDER_TEMPLATES.find((p) => p.id === id);
    if (!tpl) return;
    input('llm-base').value = tpl.baseUrl;
    modelInput.value = tpl.defaultModel;
    const list = document.getElementById('llm-model-list') as HTMLDataListElement;
    list.innerHTML = tpl.models.map((m) => `<option value="${esc(m)}"></option>`).join('');
    if (!tpl.needsKey) input('llm-key').placeholder = '无需密钥，可留空';
    input('llm-ctx').value = String(lookupModel(tpl.defaultModel).contextWindow);
    updateCap();
    checkModelMismatch();
    void refreshGrant();
  }

  function toggleEmbeddingBox(): void {
    const provider = checkedRadio('emb-provider') as EmbeddingProviderKind;
    embeddingLocalBox.style.display = provider === 'local' ? '' : 'none';
    embeddingApiBox.style.display = provider === 'api' ? '' : 'none';
    void refreshGrant();
  }

  function readForm(): AppConfig {
    const num = (id: string, fallback: number): number => {
      const n = Number(input(id).value);
      return Number.isFinite(n) ? n : fallback;
    };
    return {
      ...config,
      llm: {
        baseUrl: input('llm-base').value.trim(),
        apiKey: input('llm-key').value.trim(),
        model: modelInput.value.trim(),
        temperature: Math.min(2, Math.max(0, num('llm-temp', 0.7))),
        maxTokens: Math.max(0, Math.floor(num('llm-max', 4096))),
        contextWindow: Math.max(0, Math.floor(num('llm-ctx', 0))),
      },
      embedding: {
        provider: (checkedRadio('emb-provider') as EmbeddingProviderKind) || 'local',
        baseUrl: input('emb-base').value.trim(),
        apiKey: input('emb-key').value.trim(),
        model: input('emb-model').value.trim(),
        localModel: (document.getElementById('emb-local-model') as HTMLSelectElement).value,
        localMirror: input('emb-mirror').value.trim(),
      },
      systemPrompt:
        (document.getElementById('sys-prompt') as HTMLTextAreaElement).value.trim() || config.systemPrompt,
      ui: {
        ...config.ui,
        autoExtract: input('ui-auto').checked,
        extractEveryN: Math.max(1, Math.min(20, Math.floor(num('ui-every', 2)))),
        summaryEnabled: input('ui-summary').checked,
        autoPopup: input('ui-autopopup').checked,
        closeBehavior: (document.getElementById('ui-close') as HTMLSelectElement)
          .value as AppConfig['ui']['closeBehavior'],
        speechEnabled: input('ui-speech').checked,
        speechLang: input('ui-speech-lang').value.trim() || 'zh-CN',
        includePageUrl: input('ui-url').checked,
      },
    };
  }

  /** Show a banner while any configured API origin lacks host permission. */
  async function refreshGrant(): Promise<void> {
    const next = readForm();
    const patterns: string[] = [];
    const chat = originPattern(next.llm.baseUrl);
    if (chat) patterns.push(chat);
    if (next.embedding.provider === 'api') {
      const emb = originPattern(next.embedding.baseUrl);
      if (emb && !patterns.includes(emb)) patterns.push(emb);
    }
    const missing: string[] = [];
    for (const p of patterns) {
      let has: boolean;
      try {
        has = await chrome.permissions.contains({ origins: [p] });
      } catch {
        has = true;
      }
      if (!has) missing.push(p.replace(/\/\*$/, ''));
    }
    const bar = document.getElementById('grant-bar') as HTMLElement | null;
    if (!bar) return;
    bar.hidden = missing.length === 0;
    const text = document.getElementById('grant-text');
    if (text) text.textContent = missing.length ? `未授权访问 ${missing.join('、')}` : '';
  }

  async function persist(configNext: AppConfig): Promise<void> {
    await saveConfig(configNext);
    await chrome.storage.local.set({ 'sightchat.ui': configNext.ui });
  }

  providerSelect.addEventListener('change', () => applyTemplate(providerSelect.value));
  modelInput.addEventListener('input', () => {
    updateCap();
    checkModelMismatch();
  });
  input('llm-base').addEventListener('input', checkModelMismatch);
  input('llm-base').addEventListener('change', () => void refreshGrant());
  input('emb-base').addEventListener('change', () => void refreshGrant());
  document
    .querySelectorAll('input[name="emb-provider"]')
    .forEach((r) => r.addEventListener('change', toggleEmbeddingBox));

  document.getElementById('llm-mismatch')?.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('#btn-fix-llm');
    if (!btn) return;
    const box = document.getElementById('llm-mismatch') as HTMLElement;
    const tpl = PROVIDER_TEMPLATES.find((p) => p.id === box.dataset.tpl);
    if (!tpl) return;
    if (box.dataset.fix === 'model') {
      modelInput.value = tpl.defaultModel;
      input('llm-ctx').value = String(lookupModel(tpl.defaultModel).contextWindow);
      updateCap();
      checkModelMismatch();
      toast(`已改用 ${tpl.defaultModel}`, 'ok');
    } else {
      switchProvider(tpl);
      toast(`已切换到 ${tpl.label}`, 'ok');
    }
  });

  document.getElementById('btn-grant')?.addEventListener('click', async () => {
    const granted = await requestOrigins(readForm());
    await refreshGrant();
    toast(granted ? '已授权' : '未授权', granted ? 'ok' : 'error');
  });

  let savedEmbSig = embeddingSignature(config);

  document.getElementById('btn-save')?.addEventListener('click', async () => {
    const next = readForm();
    if (!originOf(next.llm.baseUrl) && next.llm.baseUrl) {
      toast('接口地址需要以 http:// 或 https:// 开头', 'error');
      return;
    }
    const mismatchBox = document.getElementById('llm-mismatch') as HTMLElement | null;
    if (mismatchBox && !mismatchBox.hidden) {
      toast('接口地址与模型不匹配，请先点击提示里的按钮', 'error');
      mismatchBox.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    // Request host origins first, while the click still counts as a user gesture.
    const granted = await requestOrigins(next);
    await persist(next);
    await refreshGrant();
    toast(granted ? '设置已保存' : '已保存，接口域名未授权', granted ? 'ok' : 'error');

    const embChanged = embeddingSignature(next) !== savedEmbSig;
    savedEmbSig = embeddingSignature(next);
    if (embChanged) {
      let total = 0;
      try {
        const convs = await callRpc('sessions.list', {});
        total = convs.reduce((sum, c) => sum + (c.memoryCount ?? 0), 0);
      } catch {
        /* listing failed: skip the rebuild prompt */
      }
      if (total === 0) return;
      const ok = window.confirm(`Embedding 模型已变更，${total} 条旧记忆需重建向量。\n现在重建？`);
      if (!ok) return;
      await runReembed('reembed-result');
    }
  });

  document.getElementById('btn-test-llm')?.addEventListener('click', async () => {
    const next = readForm();
    const out = document.getElementById('llm-result') as HTMLElement;
    out.className = 'hint';
    out.textContent = '正在测试…';
    const granted = await requestOrigins(next);
    await persist(next);
    if (!granted) {
      out.className = 'hint err';
      out.textContent = '未授权访问接口域名';
    }
    try {
      const res = await callRpc('test.llm', {});
      out.className = 'hint ok';
      out.textContent = `连接成功 · ${res.latencyMs}ms · 回复「${res.reply.slice(0, 30)}」`;
    } catch (err) {
      out.className = 'hint err';
      out.textContent = `连接失败：${err instanceof Error ? err.message : String(err)}`.slice(0, 200);
    }
  });

  document.getElementById('btn-test-emb')?.addEventListener('click', async () => {
    const next = readForm();
    const out = document.getElementById('emb-result') as HTMLElement;
    out.className = 'hint';
    out.textContent = '正在测试…';
    await requestOrigins(next);
    await persist(next);
    try {
      const res = await callRpc('test.embedding', {});
      out.className = 'hint ok';
      out.textContent = `连接成功 · ${res.latencyMs}ms · 维度 ${res.dim} · ${res.model}`;
    } catch (err) {
      out.className = 'hint err';
      out.textContent = `失败：${err instanceof Error ? err.message : String(err)}`.slice(0, 200);
    }
  });

  async function runReembed(outId: string): Promise<void> {
    const out = document.getElementById(outId) as HTMLElement | null;
    if (out) {
      out.className = 'hint';
      out.textContent = '正在重建…';
    }
    toast('开始重建…', 'info');
    try {
      const res = await rebuildAllVectors();
      const text = `已更新 ${res.updated} 条，无需更新 ${res.skipped} 条${res.failed ? `，${res.failed} 个会话失败` : ''}`;
      if (out) {
        out.className = res.failed ? 'hint err' : 'hint ok';
        out.textContent = text;
      }
      toast(text, res.failed ? 'error' : 'ok');
    } catch (err) {
      const text = `重建失败：${err instanceof Error ? err.message : String(err)}`.slice(0, 200);
      if (out) {
        out.className = 'hint err';
        out.textContent = text;
      }
      toast(text, 'error');
    }
  }

  document.getElementById('btn-reembed')?.addEventListener('click', async () => {
    if (!window.confirm('重新计算所有旧记忆的向量，可能耗时并消耗 Embedding 额度。继续？')) return;
    await runReembed('reembed-result');
  });

  document.getElementById('btn-reset')?.addEventListener('click', async () => {
    if (!window.confirm('重置全部数据？此操作无法恢复。')) return;
    if (!window.confirm('再次确认：删除后无法恢复。')) return;
    await deleteDatabase().catch(() => {});
    await chrome.storage.local.clear();
    toast('已重置，即将重新加载', 'ok');
    window.setTimeout(() => {
      location.hash = '#/welcome';
      location.reload();
    }, 600);
  });

  toggleEmbeddingBox();
  updateCap();
  checkModelMismatch();
  void refreshGrant();
}
