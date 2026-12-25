import { PROVIDER_TEMPLATES, lookupModel } from '../shared/models';
import type { AppConfig, EmbeddingProviderKind } from '../shared/types';
import { loadConfig, saveConfig } from '../storage/config';
import { callRpc, esc, toast } from './dom';
import { LOCAL_MODELS, requestOrigins } from './settings';

export async function renderWelcome(view: HTMLElement): Promise<void> {
  const config = await loadConfig();
  let providerId = 'openai';

  const chips = PROVIDER_TEMPLATES.filter((p) => p.id !== 'custom')
    .map(
      (p) =>
        `<button type="button" class="chip${p.id === providerId ? ' active' : ''}" data-id="${esc(p.id)}">${esc(p.label)}</button>`,
    )
    .join('');

  const localOptions = LOCAL_MODELS.map(
    (m) =>
      `<option value="${esc(m.id)}" ${config.embedding.localModel === m.id ? 'selected' : ''}>${esc(m.label)}</option>`,
  ).join('');

  view.innerHTML = `
    <div class="hero">
      <h1>欢迎使用 SightChat</h1>
      <p class="hint">3 步完成配置。所有数据只存在你的浏览器里，不经过任何服务器。</p>
    </div>

    <div class="step">
      <h2><span class="num">1</span> 连接你的大模型</h2>
      <p class="hint">选一个服务商模板，粘贴你的 API Key，点一下"测试连接"。</p>
      <div class="chips" id="w-providers">${chips}</div>
      <label><span class="lbl">接口地址（Base URL）</span><input id="w-base" type="text" value="${esc(config.llm.baseUrl || 'https://api.openai.com/v1')}" /></label>
      <label><span class="lbl">API Key</span><input id="w-key" type="password" placeholder="sk-..." value="${esc(config.llm.apiKey)}" autocomplete="off" /></label>
      <div class="row">
        <label style="flex:2 1 240px"><span class="lbl">模型名称</span><input id="w-model" type="text" value="${esc(config.llm.model || 'gpt-4o-mini')}" /></label>
        <label style="flex:0 0 auto;align-self:end;margin-bottom:10px"><button class="btn" id="w-test-llm" type="button">测试连接</button></label>
      </div>
      <p class="hint" id="w-llm-result"></p>
    </div>

    <div class="step">
      <h2><span class="num">2</span> 选择记忆向量方式</h2>
      <div class="row" style="margin-bottom:10px">
        <label class="radio"><input type="radio" name="w-emb" value="local" ${config.embedding.provider === 'local' ? 'checked' : ''} /> 本地模型（推荐，无需 Key）</label>
        <label class="radio"><input type="radio" name="w-emb" value="api" ${config.embedding.provider === 'api' ? 'checked' : ''} /> Embedding API</label>
      </div>
      <div id="w-emb-local">
        <label><span class="lbl">本地模型</span><select id="w-emb-local-model">${localOptions}</select></label>
        <p class="hint">首次使用会自动下载模型文件（约 23MB 起），只需一次。国内网络可稍后在设置里填写镜像地址。</p>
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

    <div class="step">
      <h2><span class="num">3</span> 隐私说明</h2>
      <ul class="plain">
        <li>你的 API Key、对话、记忆向量都只保存在这台电脑的浏览器里；SightChat 没有后端，不上传任何数据。</li>
        <li>外部请求只有三类：你配置的模型 API、本地 embedding 模型下载、浏览器内置语音识别（Chrome 的 Web Speech API 会把音频发给浏览器厂商服务器）。</li>
        <li>清除浏览器扩展数据会删除全部本地记忆。每个会话的记忆互相独立，删除会话会连带删除它的记忆。</li>
      </ul>
      <label class="check" style="margin-top:10px"><input type="checkbox" id="w-privacy" /> 我已阅读并理解以上说明</label>
    </div>

    <div class="row" style="justify-content:flex-end">
      <button class="btn ghost" id="w-skip" type="button">稍后配置</button>
      <button class="btn primary" id="w-finish" type="button">完成并开始使用</button>
    </div>
  `;

  const $ = (id: string) => document.getElementById(id) as HTMLInputElement;

  function applyProvider(id: string): void {
    const tpl = PROVIDER_TEMPLATES.find((p) => p.id === id);
    if (!tpl) return;
    providerId = id;
    document
      .querySelectorAll('#w-providers .chip')
      .forEach((c) => c.classList.toggle('active', (c as HTMLElement).dataset.id === id));
    $('w-base').value = tpl.baseUrl;
    $('w-model').value = tpl.defaultModel;
    if (!tpl.needsKey) $('w-key').placeholder = '无需密钥，可留空';
  }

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
    await saveConfig(next);
    await requestOrigins(next);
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
    await saveConfig(next);
    await requestOrigins(next);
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
      toast('请先勾选"我已阅读并理解以上说明"', 'error');
      return;
    }
    const next = readForm();
    if (!next.llm.baseUrl || !next.llm.model) {
      toast('请先填写接口地址与模型名称', 'error');
      return;
    }
    await requestOrigins(next);
    await saveConfig(next);
    toast('配置完成，开始使用吧', 'ok');
    location.hash = '#/settings';
  });

  applyProvider(providerId);
  toggleEmb();
}
