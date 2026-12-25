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
      <div>
        <h1>设置</h1>
        <p class="hint">所有配置只保存在本机 chrome.storage.local，不会上传。</p>
      </div>
    </div>

    <section class="card">
      <h2>大模型（OpenAI 兼容）</h2>
      <label><span class="lbl">服务商模板</span><select id="llm-provider">${llmProviderOptions}</select></label>
      <label><span class="lbl">接口地址（Base URL）</span><input id="llm-base" type="text" placeholder="https://api.openai.com/v1" value="${esc(config.llm.baseUrl)}" /></label>
      <label><span class="lbl">API Key</span><input id="llm-key" type="password" placeholder="sk-..." value="${esc(config.llm.apiKey)}" autocomplete="off" /></label>
      <div class="row">
        <label style="flex:2 1 240px"><span class="lbl">模型名称</span><input id="llm-model" type="text" list="llm-model-list" value="${esc(config.llm.model)}" /></label>
        <label style="flex:1 1 160px"><span class="lbl">上下文窗口 token（0 = 自动）</span><input id="llm-ctx" type="number" min="0" step="1024" value="${config.llm.contextWindow}" /></label>
      </div>
      <datalist id="llm-model-list"></datalist>
      <div class="row">
        <label style="flex:1 1 110px"><span class="lbl">temperature</span><input id="llm-temp" type="number" step="0.1" min="0" max="2" value="${config.llm.temperature}" /></label>
        <label style="flex:1 1 110px"><span class="lbl">max_tokens</span><input id="llm-max" type="number" step="256" min="64" value="${config.llm.maxTokens}" /></label>
        <label style="flex:2 1 240px"><span class="lbl">模型能力（自动识别）</span><div class="hint" id="llm-cap"></div></label>
      </div>
      <label><span class="lbl">系统提示词</span><textarea id="sys-prompt" rows="4">${esc(config.systemPrompt)}</textarea></label>
      <div class="row">
        <button class="btn" id="btn-test-llm" type="button">测试连接</button>
        <span class="hint" id="llm-result"></span>
      </div>
    </section>

    <section class="card">
      <h2>Embedding（记忆向量）</h2>
      <div class="row" style="margin-bottom:10px">
        <label class="radio"><input type="radio" name="emb-provider" value="local" ${config.embedding.provider === 'local' ? 'checked' : ''} /> 本地模型（transformers.js，零配置）</label>
        <label class="radio"><input type="radio" name="emb-provider" value="api" ${config.embedding.provider === 'api' ? 'checked' : ''} /> Embedding API</label>
      </div>
      <div id="emb-local-box">
        <label><span class="lbl">本地模型</span><select id="emb-local-model">${localModelOptions}</select></label>
        <label><span class="lbl">模型镜像（可选，国内网络可填 https://hf-mirror.com）</span><input id="emb-mirror" type="text" value="${esc(config.embedding.localMirror)}" /></label>
        <p class="hint">本地模型通过 offscreen 文档运行，首次使用会下载模型文件并缓存到浏览器。</p>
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
      <label class="check"><input type="checkbox" id="ui-auto" ${config.ui.autoExtract ? 'checked' : ''} /> 后台自动抽取长期记忆（关闭后改为手动整理）</label>
      <label style="max-width:220px"><span class="lbl">抽取频率（每 N 轮）</span><input id="ui-every" type="number" min="1" max="20" value="${config.ui.extractEveryN}" /></label>
      <label class="check"><input type="checkbox" id="ui-summary" ${config.ui.summaryEnabled ? 'checked' : ''} /> 超出窗口后自动生成增量会话摘要</label>
      <label class="check"><input type="checkbox" id="ui-autopopup" ${config.ui.autoPopup ? 'checked' : ''} /> 划词后自动弹出对话面板（关闭后仅通过右侧悬浮球打开）</label>
      <label><span class="lbl">关闭面板时</span>
        <select id="ui-close">
          <option value="ask" ${closeBehavior === 'ask' ? 'selected' : ''}>每次询问</option>
          <option value="keep" ${closeBehavior === 'keep' ? 'selected' : ''}>保留会话</option>
          <option value="clear" ${closeBehavior === 'clear' ? 'selected' : ''}>清空本次会话（删除会话与记忆）</option>
        </select>
      </label>
      <label class="check"><input type="checkbox" id="ui-speech" ${config.ui.speechEnabled ? 'checked' : ''} /> 启用语音输入（浏览器 Web Speech API）</label>
      <label style="max-width:220px"><span class="lbl">语音识别语言</span><input id="ui-speech-lang" type="text" value="${esc(config.ui.speechLang)}" /></label>
      <label class="check"><input type="checkbox" id="ui-url" ${config.ui.includePageUrl ? 'checked' : ''} /> 创建会话时记录页面 URL 与标题（会随请求发送给模型 API）</label>
    </section>

    <section class="card">
      <h2>隐私说明</h2>
      <ul class="plain">
        <li>SightChat 不会收集、上传你的 API Key、对话、记忆向量；插件没有后端服务。</li>
        <li>所有数据只保存在本机：配置在 chrome.storage.local，会话 / 记忆 / 向量 / 画像在 IndexedDB。</li>
        <li>清除浏览器扩展数据会删除全部本地记忆、会话与配置。</li>
        <li>外部请求只有三类：你配置的模型 API、本地 embedding 模型下载、浏览器内置语音识别（Chrome 的 Web Speech API 会把音频发给浏览器厂商服务器）。</li>
      </ul>
    </section>

    <section class="card">
      <h2>数据</h2>
      <div class="row" style="margin-bottom:8px">
        <button class="btn" id="btn-reembed" type="button">重建全部记忆向量</button>
        <span class="hint" id="reembed-result">切换 Embedding 模型后，旧向量不再可比，需要重建才能被召回。</span>
      </div>
      <div class="row">
        <button class="btn danger" id="btn-reset" type="button">重置全部数据</button>
        <span class="hint">会清空全部会话、记忆、向量、画像与配置，并回到引导页。</span>
      </div>
    </section>

    <div class="row" style="justify-content:flex-end;position:sticky;bottom:12px;padding:12px 0">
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
      ? `${info.label} · 上下文 ${info.contextWindow} · 图片 ${info.vision ? '支持' : '不支持'}`
      : `未识别：按 ${info.contextWindow} 上下文估算，图片能力未确认`;
  }

  function applyTemplate(id: string): void {
    const tpl = PROVIDER_TEMPLATES.find((p) => p.id === id);
    if (!tpl) return;
    input('llm-base').value = tpl.baseUrl;
    modelInput.value = tpl.defaultModel;
    const list = document.getElementById('llm-model-list') as HTMLDataListElement;
    list.innerHTML = tpl.models.map((m) => `<option value="${esc(m)}"></option>`).join('');
    if (tpl.id === 'ollama') input('llm-key').placeholder = 'Ollama 无需密钥，可留空';
    input('llm-ctx').value = String(lookupModel(tpl.defaultModel).contextWindow);
    updateCap();
  }

  function toggleEmbeddingBox(): void {
    const provider = checkedRadio('emb-provider') as EmbeddingProviderKind;
    embeddingLocalBox.style.display = provider === 'local' ? '' : 'none';
    embeddingApiBox.style.display = provider === 'api' ? '' : 'none';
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
        maxTokens: Math.max(64, Math.floor(num('llm-max', 1024))),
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

  async function persist(configNext: AppConfig): Promise<void> {
    await saveConfig(configNext);
    await chrome.storage.local.set({ 'sightchat.ui': configNext.ui });
  }

  providerSelect.addEventListener('change', () => applyTemplate(providerSelect.value));
  modelInput.addEventListener('input', updateCap);
  document
    .querySelectorAll('input[name="emb-provider"]')
    .forEach((r) => r.addEventListener('change', toggleEmbeddingBox));

  let savedEmbSig = embeddingSignature(config);

  document.getElementById('btn-save')?.addEventListener('click', async () => {
    const next = readForm();
    if (!originOf(next.llm.baseUrl) && next.llm.baseUrl) {
      toast('接口地址需要以 http:// 或 https:// 开头', 'error');
      return;
    }
    await requestOrigins(next);
    await persist(next);
    toast('设置已保存', 'ok');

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
      const ok = window.confirm(
        `Embedding 模型已变更，已有 ${total} 条记忆的向量基于旧模型，必须重建后才能被召回。\n现在开始重建吗？（选择"取消"可稍后在「数据 → 重建全部记忆向量」手动执行）`,
      );
      if (!ok) return;
      await runReembed('reembed-result');
    }
  });

  document.getElementById('btn-test-llm')?.addEventListener('click', async () => {
    const next = readForm();
    const out = document.getElementById('llm-result') as HTMLElement;
    out.className = 'hint';
    out.textContent = '正在测试…';
    await persist(next);
    const granted = await requestOrigins(next);
    if (!granted) {
      out.className = 'hint err';
      out.textContent = '未授予该域名的访问权限，测试可能失败';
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
    out.textContent = '正在测试（本地模型首次会下载，请耐心等待）…';
    await persist(next);
    await requestOrigins(next);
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
      out.textContent = '正在重建记忆向量（本地模型首次会下载，请耐心等待）…';
    }
    toast('开始重建记忆向量…', 'info');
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
    const ok = window.confirm(
      '将为所有会话中「模型不等于当前 Embedding 配置」的记忆重新计算向量。\n大量记忆时可能需要几分钟，且会消耗 Embedding API 额度。继续吗？',
    );
    if (!ok) return;
    await runReembed('reembed-result');
  });

  document.getElementById('btn-reset')?.addEventListener('click', async () => {
    if (!window.confirm('确定要重置全部数据吗？\n这会删除所有会话、记忆、向量、画像与配置，且无法恢复。'))
      return;
    if (!window.confirm('再次确认：删除后无法恢复，继续吗？')) return;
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
}
