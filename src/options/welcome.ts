import { PROVIDER_TEMPLATES, lookupModel } from '../shared/models';
import type { AppConfig, EmbeddingProviderKind } from '../shared/types';
import { originOf } from '../shared/url';
import { loadConfig, saveConfig } from '../storage/config';
import { callRpc, esc, toast } from './dom';
import { LOCAL_MODELS, requestOrigins } from './settings';

/** Mainstream providers offered on the welcome page; anything else is "其他模型". */
const GUIDE_PROVIDERS = ['openai', 'deepseek', 'moonshot', 'ollama', 'custom'];

export async function renderWelcome(view: HTMLElement): Promise<void> {
  const config = await loadConfig();
  const savedBase = config.llm.baseUrl.trim();
  const savedTpl = savedBase
    ? PROVIDER_TEMPLATES.find((p) => p.id !== 'custom' && originOf(p.baseUrl) === originOf(savedBase))
    : undefined;
  let providerId = !savedBase
    ? 'deepseek'
    : savedTpl && GUIDE_PROVIDERS.includes(savedTpl.id)
      ? savedTpl.id
      : 'custom';

  const chips = GUIDE_PROVIDERS.map((id) => PROVIDER_TEMPLATES.find((p) => p.id === id))
    .filter((p): p is (typeof PROVIDER_TEMPLATES)[number] => Boolean(p))
    .map(
      (p) =>
        `<button type="button" class="chip${p.id === providerId ? ' active' : ''}" data-id="${esc(p.id)}">${esc(p.id === 'custom' ? '其他模型' : p.label)}</button>`,
    )
    .join('');

  const localOptions = LOCAL_MODELS.map(
    (m) =>
      `<option value="${esc(m.id)}" ${config.embedding.localModel === m.id ? 'selected' : ''}>${esc(m.label)}</option>`,
  ).join('');

  view.innerHTML = `
    <div class="hero">
      <h1>欢迎使用 SightChat</h1>
    </div>

    <div class="step">
      <h2><span class="num">1</span> 连接大模型</h2>
      <div class="chips" id="w-providers">${chips}</div>
      <label><span class="lbl">API Key</span><input id="w-key" type="password" placeholder="sk-..." value="${esc(config.llm.apiKey)}" autocomplete="off" /></label>
      <label><span class="lbl">接口地址（Base URL）</span><input id="w-base" type="text" placeholder="https://api.openai.com/v1" value="${esc(config.llm.baseUrl || 'https://api.deepseek.com/v1')}" /></label>
      <div class="row">
        <label style="flex:2 1 240px"><span class="lbl">模型名称</span><input id="w-model" type="text" value="${esc(config.llm.model || 'deepseek-chat')}" /></label>
        <label style="flex:0 0 auto;align-self:end;margin-bottom:10px"><button class="btn" id="w-test-llm" type="button">测试连接</button></label>
      </div>
      <p class="hint" id="w-llm-result"></p>
    </div>

    <div class="step">
      <h2><span class="num">2</span> 记忆向量</h2>
      <div class="row" style="margin-bottom:12px">
        <label class="radio"><input type="radio" name="w-emb" value="local" ${config.embedding.provider === 'local' ? 'checked' : ''} /> 本地模型</label>
        <label class="radio"><input type="radio" name="w-emb" value="api" ${config.embedding.provider === 'api' ? 'checked' : ''} /> Embedding API</label>
      </div>
      <div id="w-emb-local">
        <label><span class="lbl">本地模型</span><select id="w-emb-local-model">${localOptions}</select></label>
      </div>
      <div id="w-emb-api" style="display:none">
        <label><span class="lbl">接口地址</span><input id="w-emb-base" type="text" placeholder="https://api.openai.com/v1" value="${esc(config.embedding.baseUrl)}" /></label>
        <label><span class="lbl">API Key</span><input id="w-emb-key" type="password" value="${esc(config.embedding.apiKey)}" autocomplete="off" /></label>
        <label><span class="lbl">模型名称</span><input id="w-emb-model" type="text" placeholder="text-embedding-3-small" value="${esc(config.embedding.model)}" /></label>
      </div>
      <div class="row">
        <button class="btn" id="w-test-emb" type="button">测试 Embedding</button>
        <span class="hint" id="w-emb-result"></span>
      </div>
    </div>

    <div class="welcome-foot">
      <label class="check"><input type="checkbox" id="w-privacy" /> 我已知晓：API Key、对话与记忆仅保存在本机，不上传。</label>
      <div class="row">
        <button class="btn ghost" id="w-skip" type="button">稍后配置</button>
        <button class="btn primary" id="w-finish" type="button">完成</button>
      </div>
    </div>
  `;

  const $ = (id: string) => document.getElementById(id) as HTMLInputElement;

  function setActiveChip(id: string): void {
    document
      .querySelectorAll('#w-providers .chip')
      .forEach((c) => c.classList.toggle('active', (c as HTMLElement).dataset.id === id));
  }

  function applyProvider(id: string): void {
    const tpl = PROVIDER_TEMPLATES.find((p) => p.id === id);
    if (!tpl) return;
    providerId = id;
    setActiveChip(id);
    $('w-base').value = tpl.baseUrl;
    $('w-model').value = tpl.defaultModel;
    $('w-key').placeholder = tpl.needsKey ? 'sk-...' : '无需密钥，可留空';
  }

  // Typing a model name from another provider (e.g. deepseek-chat while the
  // OpenAI chip is active) should move the base URL along with it.
  $('w-model').addEventListener('change', () => {
    const typed = $('w-model').value.trim();
    const tpl = PROVIDER_TEMPLATES.find(
      (t) => t.id !== 'custom' && (t.defaultModel === typed || t.models.includes(typed)),
    );
    // Leave a manually entered endpoint alone while "其他模型" is selected.
    if (tpl && tpl.id !== providerId && !(providerId === 'custom' && $('w-base').value.trim())) {
      applyProvider(tpl.id);
      $('w-model').value = typed;
    }
  });

  function toggleEmb(): void {
    const value = (document.querySelector('input[name="w-emb"]:checked') as HTMLInputElement | null)
      ?.value as EmbeddingProviderKind;
    ($('w-emb-local') as HTMLElement).style.display = value === 'local' ? '' : 'none';
    ($('w-emb-api') as HTMLElement).style.display = value === 'api' ? '' : 'none';
  }

  function readForm(): AppConfig {
    const baseUrl = $('w-base').value.trim();
    const model = $('w-model').value.trim();
    const provider = (document.querySelector('input[name="w-emb"]:checked') as HTMLInputElement | null)
      ?.value as EmbeddingProviderKind;
    const pkg: AppConfig = {
      ...config,
      llm: {
        ...config.llm,
        baseUrl,
        apiKey: $('w-key').value.trim(),
        model,
        contextWindow: lookupModel(model).contextWindow,
      },
      embedding: {
        ...config.embedding,
        provider,
        baseUrl: $('w-emb-base').value.trim(),
        apiKey: $('w-emb-key').value.trim(),
        model: $('w-emb-model').value.trim(),
        localModel: $('w-emb-local-model').value,
      },
      ui: { ...config.ui, onboarded: true },
    };
    return pkg;
  }

  document.getElementById('w-providers')?.addEventListener('click', (e) => {
    const target = (e.target as HTMLElement).closest('.chip') as HTMLElement | null;
    if (target?.dataset.id) applyProvider(target.dataset.id);
  });

  document.querySelectorAll('input[name="w-emb"]').forEach((r) => r.addEventListener('change', toggleEmb));

  document.getElementById('w-test-llm')?.addEventListener('click', async () => {
    const out = $('w-llm-result');
    out.className = 'hint';
    out.textContent = '正在测试…';
    const next = readForm();
    const granted = await requestOrigins(next);
    await saveConfig(next);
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

  document.getElementById('w-test-emb')?.addEventListener('click', async () => {
    const out = $('w-emb-result');
    out.className = 'hint';
    out.textContent = '正在测试…';
    const next = readForm();
    await requestOrigins(next);
    await saveConfig(next);
    try {
      const res = await callRpc('test.embedding', {});
      out.className = 'hint ok';
      out.textContent = `连接成功 · ${res.latencyMs}ms · 维度 ${res.dim}`;
    } catch (err) {
      out.className = 'hint err';
      out.textContent = `失败：${err instanceof Error ? err.message : String(err)}`.slice(0, 200);
    }
  });

  document.getElementById('w-skip')?.addEventListener('click', () => {
    location.hash = '#/settings';
  });

  document.getElementById('w-finish')?.addEventListener('click', async () => {
    if (!$('w-privacy').checked) {
      toast('请先勾选「我已知晓」', 'error');
      return;
    }
    const next = readForm();
    if (!next.llm.baseUrl || !next.llm.model) {
      toast('请填写接口地址与模型名称', 'error');
      return;
    }
    const granted = await requestOrigins(next);
    await saveConfig(next);
    toast(granted ? '已保存' : '已保存，请到设置页授予接口访问权限', granted ? 'ok' : 'error');
    location.hash = '#/settings';
  });

  if (savedBase) {
    // Keep the saved values on screen and just reflect the matching chip.
    setActiveChip(providerId);
    const tpl = PROVIDER_TEMPLATES.find((p) => p.id === providerId);
    if (tpl && !tpl.needsKey) $('w-key').placeholder = '无需密钥，可留空';
  } else {
    applyProvider(providerId);
  }
  toggleEmb();
}
