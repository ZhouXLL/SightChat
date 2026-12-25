import { MAX_SELECTION_CHARS, PORT_NAME } from '../shared/constants';
import { newId } from '../shared/ids';
import { escapeHtml, renderMarkdown } from '../shared/markdown';
import type {
  PortClientMessage,
  PortServerMessage,
  RpcMethod,
  RpcRequestMap,
  RpcResponse,
  RpcResultMap,
} from '../shared/protocol';
import type { Conversation, InjectedMeta, Message, PublicConfig } from '../shared/types';
import { conversationToMarkdown, downloadText } from './export';
import { compressImageFile } from './image';
import { isSpeechSupported, SpeechInput } from './speech';
import { PANEL_CSS } from './styles';

const HOST_ID = 'sightchat-shadow-host';
const MAX_IMAGES = 4;
const BALL_SIZE = 48;
const BALL_MARGIN = 12;
/** Drop within this many px of the left/right edge to dock the orb there. */
const BALL_SNAP = 24;
const BALL_KEY = 'sightchat.ball';
const PANEL_W = 400;
const PANEL_GAP = 14;

interface PendingImage {
  dataUrl: string;
  width: number;
  height: number;
}

interface Streaming {
  runId: string;
  userText: string;
  userSelection: string;
  userImages: string[];
  text: string;
  reasoning: string;
  meta: InjectedMeta | null;
}

interface Ui {
  shadow: ShadowRoot;
  ball: HTMLButtonElement;
  panel: HTMLElement;
  convSelect: HTMLSelectElement;
  jobsBar: HTMLElement;
  jobsText: HTMLElement;
  msgs: HTMLElement;
  chips: HTMLElement;
  input: HTMLTextAreaElement;
  sendBtn: HTMLButtonElement;
  speechBtn: HTMLButtonElement;
  fileInput: HTMLInputElement;
  autoPopup: HTMLInputElement;
  modal: HTMLElement;
  toast: HTMLElement;
}

const state = {
  open: false,
  config: null as PublicConfig | null,
  conversations: [] as Conversation[],
  convId: null as string | null,
  messages: [] as Message[],
  assetUrls: new Map<string, string>(),
  selection: '',
  images: [] as PendingImage[],
  streaming: null as Streaming | null,
  streamError: null as string | null,
  streamErrorCode: null as string | null,
  pendingJobs: 0,
};

const PANEL_HTML = `
  <div class="sc-root">
    <button class="sc-ball" data-act="ball" title="打开 SightChat" aria-label="打开 SightChat">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-8.5 8.5H7l-4 3V11.5a8.5 8.5 0 0 1 8.5-8.5h1A8.38 8.38 0 0 1 21 11.5z"/></svg>
      <span class="sc-ball-dot"></span>
    </button>

    <section class="sc-panel" hidden>
      <header class="sc-head">
        <div class="sc-brand"><span class="sc-logo"></span><span>SightChat</span></div>
        <div class="sc-head-actions">
          <button type="button" data-act="memory" title="记忆管理">记忆</button>
          <button type="button" data-act="settings" title="设置">设置</button>
          <button type="button" data-act="close" title="收起" aria-label="收起">✕</button>
        </div>
      </header>

      <div class="sc-sessions">
        <select class="sc-conv" title="切换会话"></select>
        <button type="button" data-act="new-conv" title="新建">＋</button>
        <button type="button" data-act="rename-conv" title="重命名">改名</button>
        <button type="button" data-act="del-conv" title="删除">删除</button>
        <button type="button" data-act="export-md" title="导出 Markdown">导出</button>
      </div>

      <div class="sc-jobs" hidden>
        <span class="sc-jobs-text"></span>
        <button type="button" data-act="run-jobs">立即整理</button>
      </div>

      <div class="sc-msgs"></div>

      <div class="sc-compose">
        <div class="sc-chips"></div>
        <div class="sc-box">
          <textarea class="sc-input" rows="1" placeholder="输入问题…"></textarea>
          <div class="sc-tools">
            <button type="button" class="sc-ibtn" data-act="image" title="上传图片">图片</button>
            <button type="button" class="sc-ibtn" data-act="speech" title="语音输入">语音</button>
            <input type="file" class="sc-file" accept="image/*" hidden />
            <span class="sc-grow"></span>
            <button type="button" data-act="send" class="sc-send">发送</button>
          </div>
        </div>
        <div class="sc-foot">
          <label class="sc-switch" title="划词后自动弹出面板">
            <input type="checkbox" class="sc-auto-popup" checked />
            <span class="sc-switch-track"></span>
            <span>划词自动弹出</span>
          </label>
        </div>
      </div>
    </section>

    <div class="sc-modal" hidden></div>
    <div class="sc-toast" hidden></div>
  </div>
`;

/** Minimal typed wrapper around chrome.runtime.sendMessage RPC. */
async function rpc<K extends RpcMethod>(method: K, args: RpcRequestMap[K]): Promise<RpcResultMap[K]> {
  let res: RpcResponse<RpcResultMap[K]> | undefined;
  try {
    res = (await chrome.runtime.sendMessage({ rpc: method, args })) as
      RpcResponse<RpcResultMap[K]> | undefined;
  } catch (err) {
    throw new Error(err instanceof Error ? err.message : '无法连接后台 service worker', { cause: err });
  }
  if (!res) throw new Error('后台没有响应，请重试');
  if (!res.ok) throw new Error(res.error.message || res.error.code);
  return res.data as RpcResultMap[K];
}

function boot(): void {
  // ---- host element + shadow root (style isolation) ----
  // Re-injection (context-menu fallback after an extension reload) replaces any
  // stale host left behind by a dead content-script instance.
  document.getElementById(HOST_ID)?.remove();
  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `<style>${PANEL_CSS}</style>${PANEL_HTML}`;
  document.documentElement.appendChild(host);

  // Float over fullscreen elements is a browser limitation; not handled.
  const q = <T extends HTMLElement>(sel: string): T => shadow.querySelector(sel) as T;
  const ui: Ui = {
    shadow,
    ball: q<HTMLButtonElement>('.sc-ball'),
    panel: q<HTMLElement>('.sc-panel'),
    convSelect: q<HTMLSelectElement>('.sc-conv'),
    jobsBar: q<HTMLElement>('.sc-jobs'),
    jobsText: q<HTMLElement>('.sc-jobs-text'),
    msgs: q<HTMLElement>('.sc-msgs'),
    chips: q<HTMLElement>('.sc-chips'),
    input: q<HTMLTextAreaElement>('.sc-input'),
    sendBtn: q<HTMLButtonElement>('[data-act="send"]'),
    speechBtn: q<HTMLButtonElement>('[data-act="speech"]'),
    fileInput: q<HTMLInputElement>('.sc-file'),
    autoPopup: q<HTMLInputElement>('.sc-auto-popup'),
    modal: q<HTMLElement>('.sc-modal'),
    toast: q<HTMLElement>('.sc-toast'),
  };

  const speech = new SpeechInput();
  let speechBase = '';
  let port: chrome.runtime.Port | null = null;
  let toastTimer = 0;
  let rafPending = false;
  let pingTimer = 0;

  /* ------------------------------ port keep-alive ------------------------------ */

  // MV3 workers are killed after ~30s without events. A slow model can take
  // longer than that before the first byte arrives, so while a run is active we
  // send a no-op ping over the port; every message resets the worker idle timer.
  function startPing(): void {
    if (pingTimer) return;
    pingTimer = window.setInterval(() => {
      try {
        port?.postMessage({ t: 'ping' } satisfies PortClientMessage);
      } catch {
        /* port already closed */
      }
    }, 20000);
  }

  function stopPing(): void {
    if (!pingTimer) return;
    window.clearInterval(pingTimer);
    pingTimer = 0;
  }

  /* --------------------------- orb: drag / dock / peek --------------------------- */

  const ball = {
    x: 0,
    y: 0,
    dock: null as 'left' | 'right' | null,
    hover: false,
    focus: false,
    dragging: false,
  };
  let dragStart: { id: number; px: number; py: number; bx: number; by: number; moved: boolean } | null = null;
  /** Timestamp of the last finished drag; the click right after it must not toggle the panel. */
  let dragEndedAt = 0;

  function clampNum(v: number, min: number, max: number): number {
    return Math.min(Math.max(v, min), Math.max(min, max));
  }

  function applyBallPos(x: number, y: number): void {
    ball.x = clampNum(x, 0, window.innerWidth - BALL_SIZE);
    ball.y = clampNum(y, 0, window.innerHeight - BALL_SIZE);
    ui.ball.style.left = `${ball.x}px`;
    ui.ball.style.top = `${ball.y}px`;
    ui.ball.style.right = 'auto';
    ui.ball.style.marginTop = '0';
  }

  /** A docked orb only exists when it sits flush against the left or right edge. */
  function updateDock(): void {
    const vw = window.innerWidth;
    if (ball.x <= 0.5) ball.dock = 'left';
    else if (ball.x + BALL_SIZE >= vw - 0.5) ball.dock = 'right';
    else ball.dock = null;
    ui.ball.classList.toggle('sc-dock-left', ball.dock === 'left');
    ui.ball.classList.toggle('sc-dock-right', ball.dock === 'right');
  }

  /** Half-hide a docked orb only while it is idle and the panel is closed. */
  function updatePeek(): void {
    const peek = ball.dock !== null && !state.open && !ball.hover && !ball.focus && !ball.dragging;
    ui.ball.classList.toggle('sc-peek', peek);
  }

  /** Keep the panel beside the orb instead of covering it. */
  function positionPanel(): void {
    if (!state.open) return;
    const vw = window.innerWidth;
    const width = Math.min(PANEL_W, vw - 24);
    const onRightHalf = ball.x + BALL_SIZE / 2 >= vw / 2;
    const left = onRightHalf ? ball.x - width - PANEL_GAP : ball.x + BALL_SIZE + PANEL_GAP;
    ui.panel.style.width = `${width}px`;
    ui.panel.style.left = `${clampNum(left, 12, vw - width - 12)}px`;
    ui.panel.style.right = 'auto';
  }

  function saveBall(): void {
    try {
      void chrome.storage.local.set({ [BALL_KEY]: { x: ball.x, y: ball.y, dock: ball.dock } });
    } catch {
      /* extension context may be invalidated */
    }
  }

  async function initBall(): Promise<void> {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    applyBallPos(vw - BALL_SIZE - BALL_MARGIN, Math.round((vh - BALL_SIZE) / 2));
    updateDock();
    try {
      const got = await chrome.storage.local.get(BALL_KEY);
      const saved = got[BALL_KEY] as { x?: unknown; y?: unknown; dock?: unknown } | undefined;
      if (saved && typeof saved.x === 'number' && typeof saved.y === 'number') {
        const dock = saved.dock === 'left' || saved.dock === 'right' ? saved.dock : null;
        const x = dock === 'left' ? 0 : dock === 'right' ? window.innerWidth - BALL_SIZE : saved.x;
        applyBallPos(x, saved.y);
      }
    } catch {
      /* use default position */
    }
    updateDock();
    updatePeek();
  }

  ui.ball.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // Mouse focus should not keep a docked orb expanded; only keyboard focus does.
    ball.focus = false;
    updatePeek();
    dragStart = { id: e.pointerId, px: e.clientX, py: e.clientY, bx: ball.x, by: ball.y, moved: false };
    try {
      ui.ball.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  });

  ui.ball.addEventListener('pointermove', (e) => {
    if (!dragStart || e.pointerId !== dragStart.id) return;
    const dx = e.clientX - dragStart.px;
    const dy = e.clientY - dragStart.py;
    if (!dragStart.moved) {
      if (Math.hypot(dx, dy) < 5) return;
      dragStart.moved = true;
      ball.dragging = true;
      ui.ball.classList.add('sc-dragging');
      updatePeek();
    }
    e.preventDefault();
    const vw = window.innerWidth;
    let x = dragStart.bx + dx;
    const y = dragStart.by + dy;
    // Magnetic edge: dragging near the left/right border snaps and docks there.
    if (x <= BALL_SNAP) x = 0;
    else if (x + BALL_SIZE >= vw - BALL_SNAP) x = vw - BALL_SIZE;
    applyBallPos(x, y);
    updateDock();
  });

  function endDrag(e: PointerEvent): void {
    if (!dragStart || e.pointerId !== dragStart.id) return;
    const moved = dragStart.moved;
    dragStart = null;
    try {
      ui.ball.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (!moved) return;
    ball.dragging = false;
    ui.ball.classList.remove('sc-dragging');
    updateDock();
    updatePeek();
    saveBall();
    positionPanel();
    dragEndedAt = Date.now();
  }

  ui.ball.addEventListener('pointerup', endDrag);
  ui.ball.addEventListener('pointercancel', endDrag);
  ui.ball.addEventListener('pointerenter', () => {
    ball.hover = true;
    updatePeek();
  });
  ui.ball.addEventListener('pointerleave', () => {
    ball.hover = false;
    updatePeek();
  });
  ui.ball.addEventListener('focus', () => {
    ball.focus = ui.ball.matches(':focus-visible');
    updatePeek();
  });
  ui.ball.addEventListener('blur', () => {
    ball.focus = false;
    updatePeek();
  });

  window.addEventListener('resize', () => {
    const vw = window.innerWidth;
    const x = ball.dock === 'left' ? 0 : ball.dock === 'right' ? vw - BALL_SIZE : ball.x;
    applyBallPos(x, ball.y);
    updateDock();
    updatePeek();
    positionPanel();
  });

  /* ------------------------------ helpers ------------------------------ */

  function showToast(message: string): void {
    ui.toast.textContent = message;
    ui.toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      ui.toast.hidden = true;
    }, 2600);
  }

  function autoGrow(): void {
    ui.input.style.height = 'auto';
    ui.input.style.height = `${Math.min(150, ui.input.scrollHeight)}px`;
  }

  function scrollToBottom(force = false): void {
    const el = ui.msgs;
    if (force || el.scrollHeight - el.scrollTop - el.clientHeight < 80) el.scrollTop = el.scrollHeight;
  }

  interface ModalButton {
    label: string;
    value: string | null;
    cls?: string;
  }

  function openModal(opts: {
    title: string;
    body: string;
    checkbox?: string;
    buttons: ModalButton[];
  }): Promise<{ value: string | null; checked: boolean }> {
    return new Promise((resolve) => {
      ui.modal.innerHTML = `
        <div class="sc-modal-box" role="dialog" aria-modal="true">
          <div class="sc-modal-title">${escapeHtml(opts.title)}</div>
          <div class="sc-modal-body">${escapeHtml(opts.body)}</div>
          ${opts.checkbox ? `<label class="sc-modal-check"><input type="checkbox"><span>${escapeHtml(opts.checkbox)}</span></label>` : ''}
          <div class="sc-modal-actions">
            ${opts.buttons.map((b) => `<button type="button" data-mv="${b.value === null ? '' : escapeHtml(b.value)}" class="${b.cls ?? ''}">${escapeHtml(b.label)}</button>`).join('')}
          </div>
        </div>`;
      ui.modal.hidden = false;
      const onKey = (e: KeyboardEvent): void => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          finish(null);
        }
      };
      const finish = (value: string | null): void => {
        const checked =
          (ui.modal.querySelector('.sc-modal-check input') as HTMLInputElement | null)?.checked ?? false;
        ui.modal.hidden = true;
        ui.modal.innerHTML = '';
        document.removeEventListener('keydown', onKey, true);
        resolve({ value, checked });
      };
      document.addEventListener('keydown', onKey, true);
      ui.modal.querySelectorAll('button[data-mv]').forEach((b) => {
        b.addEventListener('click', () => {
          const raw = (b as HTMLElement).dataset.mv;
          finish(raw === '' ? null : (raw ?? null));
        });
      });
    });
  }

  /* ------------------------------ port ------------------------------ */

  function ensurePort(): chrome.runtime.Port {
    if (port) return port;
    const p = chrome.runtime.connect({ name: PORT_NAME });
    port = p;
    p.onMessage.addListener((msg: PortServerMessage) => onPortMessage(msg));
    p.onDisconnect.addListener(() => {
      if (port === p) port = null;
      if (state.streaming) {
        stopPing();
        const s = state.streaming;
        state.streaming = null;
        state.streamError = '连接中断，请重试';
        state.streamErrorCode = 'disconnect';
        state.selection = s.userSelection;
        ui.input.value = s.userText;
        autoGrow();
        renderAll();
      }
    });
    return p;
  }

  function onPortMessage(msg: PortServerMessage): void {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'jobs') {
      if (msg.conversationId === state.convId) {
        state.pendingJobs = msg.pending;
        renderJobs();
      }
      return;
    }
    const s = state.streaming;
    if (!s || msg.runId !== s.runId) return;
    switch (msg.t) {
      case 'meta':
        s.meta = msg.meta;
        scheduleStreamRender();
        break;
      case 'delta':
        if (msg.text) s.text += msg.text;
        if (msg.reasoning) s.reasoning += msg.reasoning;
        scheduleStreamRender();
        break;
      case 'done':
        if (msg.notice) showToast(msg.notice);
        void finishStreaming();
        break;
      case 'error':
        onStreamError(msg.message || '请求失败', msg.code);
        break;
      default:
        break;
    }
  }

  function scheduleStreamRender(): void {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      updateStreamingBubble();
    });
  }

  /* ------------------------------ render ------------------------------ */

  function metaHtml(meta: InjectedMeta): string {
    const parts = [`记忆 ${meta.memoryCount} 条`, `~${meta.promptTokensEst} tokens`];
    if (meta.droppedMemories > 0) parts.push(`丢 ${meta.droppedMemories} 条记忆`);
    if (meta.droppedRounds > 0) parts.push(`丢 ${meta.droppedRounds} 轮历史`);
    if (meta.selectionTruncated) parts.push('选区已截断');
    return `<div class="sc-meta" title="${escapeHtml(meta.memoryIds.join(', '))}">${escapeHtml(parts.join(' · '))}</div>`;
  }

  function userMessageHtml(text: string, selection: string, imageUrls: string[]): string {
    const sel = selection
      ? `<div class="sc-attn">选区 ${selection.length} 字：${escapeHtml(selection.replace(/\s+/g, ' ').slice(0, 80))}${selection.length > 80 ? '…' : ''}</div>`
      : '';
    const imgs = imageUrls.length
      ? `<div class="sc-imgs">${imageUrls.map((u) => `<img class="sc-img" src="${escapeHtml(u)}" alt="图片" />`).join('')}</div>`
      : '';
    return `<div class="sc-msg sc-user">${sel}<div class="sc-msg-txt">${escapeHtml(text)}</div>${imgs}</div>`;
  }

  function messageHtml(m: Message): string {
    if (m.role === 'user') {
      const imgs = (m.assets ?? [])
        .map((id) => state.assetUrls.get(id))
        .filter((u): u is string => Boolean(u));
      return userMessageHtml(m.content, '', imgs);
    }
    const reasoning = m.reasoning
      ? `<details class="sc-reason"><summary>思考过程</summary><div class="sc-think">${escapeHtml(m.reasoning)}</div></details>`
      : '';
    const trunc = m.truncated
      ? '<div class="sc-warn"><span>达到输出上限，回答可能被截断</span><button type="button" data-act="settings">调大 max_tokens</button></div>'
      : '';
    const meta = m.injected ? metaHtml(m.injected) : '';
    return `<div class="sc-msg sc-assistant">${reasoning}<div class="sc-md">${renderMarkdown(m.content)}</div>${trunc}${meta}</div>`;
  }

  function streamingInner(s: Streaming): string {
    const reasoning = s.reasoning
      ? `<details class="sc-reason" open><summary>思考中…</summary><div class="sc-think">${escapeHtml(s.reasoning)}</div></details>`
      : '';
    const body = s.text ? renderMarkdown(s.text) : '<span class="sc-typing">…</span>';
    const meta = s.meta ? metaHtml(s.meta) : '';
    return `${reasoning}<div class="sc-md">${body}</div>${meta}`;
  }

  function updateStreamingBubble(): void {
    const s = state.streaming;
    if (!s) return;
    const el = shadow.getElementById('sc-stream');
    if (!el) {
      renderMessages();
      return;
    }
    el.innerHTML = streamingInner(s);
    scrollToBottom();
  }

  const SETTINGS_HINT_CODES = new Set([
    'network',
    'perm_denied',
    'bad_url',
    'bad_model',
    'not_configured',
    'http_401',
    'http_403',
  ]);

  function errorHtml(message: string, code: string | null): string {
    const btns: string[] = [];
    if (!state.streaming) btns.push('<button type="button" data-act="retry">重试</button>');
    if (code && SETTINGS_HINT_CODES.has(code)) {
      btns.push('<button type="button" data-act="settings">设置</button>');
    }
    const actions = btns.length ? `<span class="sc-error-actions">${btns.join('')}</span>` : '';
    return `<div class="sc-error"><span>${escapeHtml(message)}</span>${actions}</div>`;
  }

  function renderMessages(): void {
    const parts: string[] = [];
    const cfg = state.config;
    if (cfg && !cfg.configured) {
      parts.push(
        '<div class="sc-guide">尚未配置模型 API<br /><button type="button" data-act="settings">去配置</button></div>',
      );
    } else if (cfg && cfg.configured && !cfg.embeddingReady) {
      parts.push('<div class="sc-attn">长期记忆未启用（未配置 Embedding）</div>');
    }
    if (state.messages.length === 0 && !state.streaming && cfg?.configured) {
      parts.push('<div class="sc-empty">选中文字即可提问</div>');
    }
    for (const m of state.messages) parts.push(messageHtml(m));
    const s = state.streaming;
    if (s) {
      parts.push(userMessageHtml(s.userText, s.userSelection, s.userImages));
      parts.push(`<div class="sc-msg sc-assistant" id="sc-stream">${streamingInner(s)}</div>`);
    }
    if (state.streamError) parts.push(errorHtml(state.streamError, state.streamErrorCode));
    ui.msgs.innerHTML = parts.join('');
    scrollToBottom(true);
  }

  function renderJobs(): void {
    ui.jobsBar.hidden = state.pendingJobs <= 0;
    ui.jobsText.textContent = state.pendingJobs > 0 ? `待整理 ${state.pendingJobs} 条` : '';
  }

  function renderSessions(): void {
    if (state.conversations.length === 0) {
      ui.convSelect.innerHTML = '<option value="">新会话</option>';
      return;
    }
    ui.convSelect.innerHTML = state.conversations
      .map(
        (c) =>
          `<option value="${escapeHtml(c.id)}">${escapeHtml(c.title)}${c.memoryCount ? ` · ${c.memoryCount} 条记忆` : ''}</option>`,
      )
      .join('');
    if (state.convId) ui.convSelect.value = state.convId;
  }

  function renderChips(): void {
    const parts: string[] = [];
    if (state.selection) {
      const preview = state.selection.replace(/\s+/g, ' ').slice(0, 40);
      parts.push(
        `<span class="sc-chip" title="${escapeHtml(state.selection.slice(0, 300))}"><span>选区：${escapeHtml(preview)}${state.selection.length > 40 ? '…' : ''}</span><button type="button" data-act="clear-selection" title="移除选区">×</button></span>`,
      );
    }
    state.images.forEach((img, i) => {
      parts.push(
        `<span class="sc-chip sc-img-chip"><img src="${escapeHtml(img.dataUrl)}" alt="待发送图片" /><button type="button" data-act="remove-image" data-index="${i}" title="移除图片">×</button></span>`,
      );
    });
    ui.chips.innerHTML = parts.join('');
  }

  function renderTools(): void {
    ui.sendBtn.textContent = state.streaming ? '停止' : '发送';
    ui.speechBtn.classList.toggle('sc-active', speech.active);
    ui.speechBtn.textContent = speech.active ? '停止' : '语音';
    ui.ball.classList.toggle('sc-has-sel', Boolean(state.selection) && !state.open && !state.images.length);
    const auto = state.config?.autoPopup ?? true;
    ui.ball.classList.toggle('sc-off', !auto);
    ui.ball.title = state.open ? '收起' : auto ? 'SightChat' : 'SightChat（划词弹窗已关）';
    ui.autoPopup.checked = auto;
    updatePeek();
  }

  function renderAll(): void {
    renderSessions();
    renderJobs();
    renderChips();
    renderMessages();
    renderTools();
  }

  /* ------------------------------ data flow ------------------------------ */

  async function refreshConfig(): Promise<void> {
    try {
      state.config = await rpc('config.public', {});
    } catch {
      /* keep previous */
    }
  }

  async function refreshConversations(): Promise<void> {
    try {
      state.conversations = await rpc('sessions.list', {});
    } catch {
      state.conversations = [];
    }
    if (state.convId && !state.conversations.some((c) => c.id === state.convId)) {
      state.convId = state.conversations[0]?.id ?? null;
    }
    if (!state.convId && state.conversations.length > 0) state.convId = state.conversations[0].id;
    renderSessions();
  }

  async function refreshDetail(): Promise<void> {
    if (!state.convId) {
      state.messages = [];
      state.assetUrls.clear();
      state.pendingJobs = 0;
      renderMessages();
      renderJobs();
      return;
    }
    try {
      const detail = await rpc('sessions.detail', { id: state.convId });
      state.messages = detail.messages;
      state.pendingJobs = detail.pendingJobs;
      const ids = new Set<string>();
      for (const m of detail.messages) for (const a of m.assets ?? []) ids.add(a);
      const missing = [...ids].filter((id) => !state.assetUrls.has(id));
      if (missing.length > 0) {
        const got = await rpc('assets.get', { ids: missing });
        for (const a of got) state.assetUrls.set(a.id, a.dataUrl);
      }
    } catch {
      state.messages = [];
      state.convId = null;
    }
    renderMessages();
    renderJobs();
    renderSessions();
  }

  async function openPanel(): Promise<void> {
    state.open = true;
    ui.panel.hidden = false;
    positionPanel();
    updatePeek();
    renderChips();
    renderTools();
    await refreshConfig();
    await refreshConversations();
    await refreshDetail();
    renderAll();
    try {
      ui.input.focus({ preventScroll: true });
    } catch {
      /* ignore */
    }
  }

  function closePanel(): void {
    if (state.streaming) abortStream();
    state.open = false;
    ui.panel.hidden = true;
    renderTools();
    renderChips();
    updatePeek();
  }

  async function createNewConversation(): Promise<void> {
    if (state.streaming) abortStream();
    try {
      const withUrl = state.config?.includePageUrl ?? true;
      const conv = await rpc('sessions.create', {
        url: withUrl ? location.href : '',
        pageTitle: withUrl ? document.title : '',
      });
      state.conversations = await rpc('sessions.list', {});
      state.convId = conv.id;
      state.messages = [];
      state.assetUrls.clear();
      state.streamError = null;
      state.pendingJobs = 0;
      renderAll();
    } catch (err) {
      showToast(`创建会话失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function renameCurrent(): Promise<void> {
    const conv = state.conversations.find((c) => c.id === state.convId);
    if (!conv) return;
    const next = window.prompt('会话名称', conv.title);
    if (next === null) return;
    const title = next.trim();
    if (!title) return;
    try {
      await rpc('sessions.rename', { id: conv.id, title });
      await refreshConversations();
    } catch (err) {
      showToast(`重命名失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** Cascade delete (messages + memories + profile + assets + jobs) happens in the background. */
  async function deleteCurrentConversation(): Promise<void> {
    const id = state.convId;
    if (!id) return;
    if (state.streaming) abortStream();
    try {
      await rpc('sessions.delete', { id });
    } catch (err) {
      showToast(`删除失败：${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    state.convId = null;
    state.messages = [];
    state.assetUrls.clear();
    state.streaming = null;
    stopPing();
    state.streamError = null;
    state.pendingJobs = 0;
    await refreshConversations();
    await refreshDetail();
    renderAll();
  }

  async function runJobs(): Promise<void> {
    if (!state.convId) return;
    try {
      const res = await rpc('jobs.run', { conversationId: state.convId });
      showToast(res.ran > 0 ? `开始整理 ${res.ran} 条` : '没有待整理任务');
    } catch (err) {
      showToast(`整理失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  function exportMarkdown(): void {
    const conv = state.conversations.find((c) => c.id === state.convId);
    if (!conv || state.messages.length === 0) {
      showToast('暂无可导出的内容');
      return;
    }
    const md = conversationToMarkdown(conv, state.messages);
    const safeTitle = (conv.title || 'sightchat').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);
    const date = new Date().toISOString().slice(0, 10);
    downloadText(`sightchat-${safeTitle}-${date}.md`, md, 'text/markdown');
    showToast('已导出 Markdown');
  }

  /* ------------------------------ chat ------------------------------ */

  async function openOptions(route: 'settings' | 'memory' | 'welcome'): Promise<void> {
    // Let the worker open the tab: window.open from a content script is subject
    // to the page's popup policy and can be silently blocked.
    try {
      await rpc('ui.open', { route });
      return;
    } catch {
      /* fall through to window.open */
    }
    const url = `${chrome.runtime.getURL('options.html')}#/${route}`;
    window.open(url, '_blank');
  }

  function abortStream(): void {
    if (!state.streaming) return;
    try {
      port?.postMessage({ t: 'abort', runId: state.streaming.runId } satisfies PortClientMessage);
    } catch {
      /* port already closed */
    }
  }

  async function finishStreaming(): Promise<void> {
    stopPing();
    if (!state.streaming) return;
    state.streaming = null;
    state.streamError = null;
    await refreshConversations();
    await refreshDetail();
    renderAll();
  }

  function onStreamError(message: string, code?: string): void {
    stopPing();
    const s = state.streaming;
    state.streaming = null;
    state.streamError = message;
    state.streamErrorCode = code ?? null;
    if (s) {
      // Give the user their input back so nothing is lost on failure.
      state.selection = s.userSelection;
      ui.input.value = s.userText;
      autoGrow();
    }
    renderAll();
  }

  async function addImageFile(file: File | null | undefined): Promise<void> {
    if (!file) return;
    if (state.images.length >= MAX_IMAGES) {
      showToast(`一次最多附带 ${MAX_IMAGES} 张图片`);
      return;
    }
    try {
      const img = await compressImageFile(file);
      state.images.push(img);
      renderChips();
      renderTools();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '图片处理失败');
    }
  }

  async function sendMessage(): Promise<void> {
    if (state.streaming) return;
    const text = ui.input.value.trim();
    if (!text && state.images.length === 0) return;

    if (!state.config) await refreshConfig();
    if (!state.config?.configured) {
      showToast('请先配置模型 API');
      renderMessages();
      return;
    }
    if (!state.convId) {
      await createNewConversation();
      if (!state.convId) return;
    }

    // Persist images as assets first: the port message never carries base64.
    const assetIds: string[] = [];
    const dataUrls: string[] = [];
    for (const img of state.images) {
      try {
        const res = await rpc('assets.put', {
          conversationId: state.convId,
          dataUrl: img.dataUrl,
          width: img.width,
          height: img.height,
        });
        assetIds.push(res.id);
        dataUrls.push(img.dataUrl);
      } catch {
        showToast('图片保存失败，已忽略该图片');
      }
    }

    const runId = newId('run');
    state.streaming = {
      runId,
      userText: text,
      userSelection: state.selection,
      userImages: dataUrls,
      text: '',
      reasoning: '',
      meta: null,
    };
    state.streamError = null;

    ui.input.value = '';
    autoGrow();
    state.selection = '';
    state.images = [];
    renderChips();
    renderMessages();
    renderTools();

    try {
      const p = ensurePort();
      p.postMessage({
        t: 'chat',
        runId,
        conversationId: state.convId,
        text,
        selection: state.streaming.userSelection,
        assetIds,
      } satisfies PortClientMessage);
      startPing();
    } catch {
      onStreamError('无法连接后台，请刷新页面重试');
    }
  }

  async function onSendClick(): Promise<void> {
    if (state.streaming) {
      abortStream();
      return;
    }
    await sendMessage();
  }

  async function requestClose(): Promise<void> {
    const conv = state.conversations.find((c) => c.id === state.convId);
    const behavior = state.config?.closeBehavior ?? 'ask';
    if (!conv || state.messages.length === 0) {
      closePanel();
      return;
    }
    if (behavior === 'keep') {
      closePanel();
      return;
    }
    if (behavior === 'clear') {
      await deleteCurrentConversation();
      closePanel();
      return;
    }
    const res = await openModal({
      title: '清空本次会话？',
      body: `会话「${conv.title}」的消息和记忆将被删除，无法恢复。`,
      checkbox: '记住选择',
      buttons: [
        { label: '取消', value: null },
        { label: '保留', value: 'keep', cls: 'sc-primary' },
        { label: '清空', value: 'clear', cls: 'sc-danger' },
      ],
    });
    if (res.value === null) return;
    if (res.checked) {
      try {
        state.config = await rpc('ui.set', {
          patch: { closeBehavior: res.value === 'keep' ? 'keep' : 'clear' },
        });
      } catch {
        /* preference is best-effort */
      }
    }
    if (res.value === 'clear') await deleteCurrentConversation();
    closePanel();
  }

  /* ------------------------------ speech ------------------------------ */

  function toggleSpeech(): void {
    if (!state.config?.speechEnabled) {
      showToast('语音输入已关闭');
      return;
    }
    if (!isSpeechSupported()) {
      showToast('当前浏览器不支持语音识别');
      return;
    }
    if (speech.active) {
      speech.stop();
      renderTools();
      return;
    }
    speechBase = ui.input.value;
    const started = speech.start(state.config.speechLang || 'zh-CN', {
      onText: (text) => {
        ui.input.value = `${speechBase}${text}`.slice(0, 4000);
        autoGrow();
      },
      onEnd: () => {
        renderTools();
      },
      onError: (msg) => {
        showToast(msg);
        renderTools();
      },
    });
    if (!started) showToast('无法启动语音识别');
    renderTools();
  }

  shadow.addEventListener('change', (e) => {
    const target = e.target as HTMLElement | null;
    if (!target || !target.classList.contains('sc-auto-popup')) return;
    const checked = (target as HTMLInputElement).checked;
    void (async () => {
      try {
        state.config = await rpc('ui.set', { patch: { autoPopup: checked } });
      } catch (err) {
        showToast(`保存失败：${err instanceof Error ? err.message : String(err)}`);
      }
      renderTools();
      showToast(checked ? '划词弹窗已开启' : '划词弹窗已关闭');
    })();
  });

  /* ------------------------------ events ------------------------------ */

  shadow.addEventListener('click', (e) => {
    const target = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
    if (!target) return;
    const act = target.dataset.act;
    switch (act) {
      case 'ball':
        if (Date.now() - dragEndedAt < 350) break;
        // Click toggles the panel; press-and-drag moves the orb.
        if (state.open) void requestClose();
        else void openPanel();
        break;
      case 'close':
        void requestClose();
        break;
      case 'new-conv':
        void createNewConversation();
        break;
      case 'rename-conv':
        void renameCurrent();
        break;
      case 'del-conv': {
        const conv = state.conversations.find((c) => c.id === state.convId);
        if (!conv) break;
        void (async () => {
          const ok = window.confirm(
            `删除会话「${conv.title}」？\n将同时删除 ${conv.messageCount ?? 0} 条消息、${conv.memoryCount ?? 0} 条记忆和画像，无法恢复。`,
          );
          if (ok) await deleteCurrentConversation();
        })();
        break;
      }
      case 'export-md':
        exportMarkdown();
        break;
      case 'memory':
        void openOptions('memory');
        break;
      case 'settings':
        void openOptions('settings');
        break;
      case 'retry':
        // The failed attempt restored the question and selection, so this simply sends it again.
        if (state.streaming) break;
        state.streamError = null;
        state.streamErrorCode = null;
        renderMessages();
        void sendMessage();
        break;
      case 'run-jobs':
        void runJobs();
        break;
      case 'image':
        ui.fileInput.click();
        break;
      case 'speech':
        toggleSpeech();
        break;
      case 'send':
        void onSendClick();
        break;
      case 'clear-selection':
        state.selection = '';
        renderChips();
        renderTools();
        break;
      case 'remove-image': {
        const idx = Number(target.dataset.index);
        if (Number.isFinite(idx)) {
          state.images.splice(idx, 1);
          renderChips();
          renderTools();
        }
        break;
      }
      default:
        break;
    }
  });

  ui.convSelect.addEventListener('change', () => {
    void (async () => {
      const id = ui.convSelect.value;
      if (!id || id === state.convId) return;
      if (state.streaming) abortStream();
      state.convId = id;
      state.messages = [];
      state.assetUrls.clear();
      state.streamError = null;
      renderMessages();
      await refreshDetail();
      renderAll();
    })();
  });

  ui.input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void onSendClick();
    }
  });

  ui.input.addEventListener('input', autoGrow);

  ui.input.addEventListener('paste', (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const list = Array.from(items);
    for (const item of list) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        e.preventDefault();
        void addImageFile(item.getAsFile());
        break;
      }
    }
  });

  ui.fileInput.addEventListener('change', () => {
    const file = ui.fileInput.files?.[0];
    void addImageFile(file).finally(() => {
      ui.fileInput.value = '';
    });
  });

  /* ------------------------------ selection ------------------------------ */

  function captureSelection(target: EventTarget | null): void {
    const el = target instanceof HTMLElement ? target : null;
    // Clicks inside our own shadow UI are retargeted to the host element.
    if (el === host) return;
    // input/textarea/contenteditable manage their own selection model
    // (window.getSelection() does not return it) — never auto-capture there.
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
    if (el?.closest?.('input, textarea, [contenteditable=""], [contenteditable="true"]')) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    let text = sel.toString().trim();
    if (text.length < 2) return;
    if (text.length > MAX_SELECTION_CHARS) {
      text = text.slice(0, MAX_SELECTION_CHARS);
      showToast(`选区过长，已截断至 ${MAX_SELECTION_CHARS} 字符`);
    }
    state.selection = text;
    if (state.open) renderChips();
    renderTools();

    // Auto-open the panel on text selection (toggleable from the panel footer / settings).
    const autoPopup = state.config?.autoPopup ?? true;
    if (autoPopup && !state.open) {
      void openPanel();
    }
  }

  document.addEventListener(
    'mouseup',
    (e) => {
      const target = e.target;
      window.setTimeout(() => captureSelection(target), 10);
    },
    true,
  );
  document.addEventListener(
    'keyup',
    (e) => {
      if (
        e.shiftKey ||
        e.key === 'Shift' ||
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown'
      ) {
        const target = e.target;
        window.setTimeout(() => captureSelection(target), 10);
      }
    },
    true,
  );

  /* ------------------------------ context menu bridge ------------------------------ */

  chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    const m = message as { t?: string; text?: string } | undefined;
    if (m?.t === 'contextMenuAsk' && typeof m.text === 'string') {
      state.selection = m.text.slice(0, MAX_SELECTION_CHARS);
      renderChips();
      renderTools();
      void openPanel();
      sendResponse({ ok: true });
    }
    return undefined;
  });

  // Initial placement + config prefetch (lets the orb reflect the unconfigured state).
  void initBall();
  void refreshConfig().then(() => renderTools());
}

// Manifest content scripts are injected once per page load. If this script is
// injected again (context-menu fallback), boot() replaces the stale host element,
// so there is no global "already loaded" flag to get stuck on after an extension reload.
boot();
