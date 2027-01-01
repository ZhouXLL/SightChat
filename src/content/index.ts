import { MAX_SELECTION_CHARS, PORT_NAME } from '../shared/constants';
import { newId } from '../shared/ids';
import { decorateTimestamps, escapeHtml, renderMarkdown } from '../shared/markdown';
import { formatTimestamp } from '../shared/time';
import type {
  PortClientMessage,
  PortDone,
  PortServerMessage,
  RpcMethod,
  RpcRequestMap,
  RpcResponse,
  RpcResultMap,
} from '../shared/protocol';
import type { Conversation, Message, PublicConfig } from '../shared/types';
import { downloadText } from './export';
import { compressImageFile } from './image';
import { extractPageContent } from './page-read';
import { isSpeechSupported, SpeechInput } from './speech';
import { extractVideoCaptions, formatTranscript, seekVideo } from './video-captions';
import { PANEL_CSS } from './styles';

const HOST_ID = 'sightchat-shadow-host';
const MAX_IMAGES = 4;
const BALL_SIZE = 48;
/** Vertical room the expanded orb capsule needs above / below the ball box. */
const ORB_TOP_SPACE = 126;
const ORB_BOTTOM_SPACE = 126;
const BALL_MARGIN = 12;
/** Drop within this many px of the left/right edge to dock the orb there. */
const BALL_SNAP = 24;
const BALL_KEY = 'sightchat.ball';
const PANEL_KEY = 'sightchat.panel';
const PANEL_GAP = 14;
const MIN_PANEL_W = 340;
const MIN_PANEL_H = 360;
const THINKING_PHRASES = [
  '模型正在放风筝…',
  '模型正在冲一杯咖啡…',
  '模型正在翻书找答案…',
  '模型正在赶来的路上…',
  '模型正在整理灵感…',
];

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
  /** How many characters of `text` are currently on screen (smooth reveal). */
  shown: number;
  kind?: 'chat' | 'page' | 'video';
  status?: string;
  videoIndex?: number;
  /** Summary is collecting its source (transcript / page text) before any port message is sent. */
  preparing?: boolean;
  /** `done` payload waiting for the smooth reveal to catch up before finishing. */
  finishing?: PortDone;
}

interface Ui {
  shadow: ShadowRoot;
  ball: HTMLElement;
  panel: HTMLElement;
  convBtn: HTMLButtonElement;
  convLabel: HTMLElement;
  convMenu: HTMLElement;
  jobsBar: HTMLElement;
  jobsText: HTMLElement;
  msgs: HTMLElement;
  chips: HTMLElement;
  input: HTMLTextAreaElement;
  sendBtn: HTMLButtonElement;
  speechBtn: HTMLButtonElement;
  fileInput: HTMLInputElement;
  autoPopup: HTMLInputElement;
  resizeZones: HTMLElement[];
  toast: HTMLElement;
  lightbox: HTMLElement;
  lightboxImg: HTMLImageElement;
}

const state = {
  open: false,
  config: null as PublicConfig | null,
  conversations: [] as Conversation[],
  convId: null as string | null,
  messages: [] as Message[],
  assetUrls: new Map<string, string>(),
  selection: '',
  videoIndex: 0,
  images: [] as PendingImage[],
  streaming: null as Streaming | null,
  streamError: null as string | null,
  streamErrorCode: null as string | null,
  pendingJobs: 0,
};

const ICON_MIC =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/><path d="M8 21h8"/></svg>';
const ICON_STOP =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" stroke="none" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>';
const ICON_SEND =
  '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"/><path d="M5 12l7-7 7 7"/></svg>';

// Floating button mark: a bold italic "S" with a thin white outline over a dark
// ink gradient, so the letter stays legible on both light and dark pages.
const BALL_S_PATH =
  'M16.3 7.2 C15.0 4.8 10.7 4.2 8.2 6.2 C5.7 8.2 6.3 11.5 9.3 12.7 L14.3 14.7 C17.3 15.9 17.9 19.3 15.4 21.2 C12.9 23.1 8.6 22.6 7.3 20.2';
function sMarkSvg(size: number, gradId: string): string {
  return (
    `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" aria-hidden="true">` +
    `<defs><linearGradient id="${gradId}" x1="5" y1="3" x2="19" y2="21" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#34343a"/><stop offset="1" stop-color="#070709"/></linearGradient></defs>` +
    '<g transform="translate(12 12) rotate(-4) skewX(-12) translate(-12 -12) translate(0.35 -1.35)">' +
    `<path d="${BALL_S_PATH}" stroke="#ffffff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path d="${BALL_S_PATH}" stroke="url(#${gradId})" stroke-width="3.7" stroke-linecap="round" stroke-linejoin="round"/>` +
    '</g></svg>'
  );
}
const BALL_S_MARK = sMarkSvg(42, 'sc-s-ink');
const PANEL_S_MARK = sMarkSvg(23, 'sc-s-ink-panel');

const PANEL_HTML = `
  <div class="sc-root">
    <div class="sc-ball" data-act="ball" role="button" tabindex="0" title="SightChat：点击打开对话，悬停展开工具，按住拖动可移动位置" aria-label="SightChat 悬浮按钮：点击打开或收起对话，悬停或聚焦展开工具，按住拖动可移动位置">
      <span class="sc-ball-body"></span>
      <span class="sc-ball-icon">${BALL_S_MARK}</span>
      <div class="sc-ball-tools sc-ball-tools-top">
        <button type="button" class="sc-orb-btn" data-act="read-page" title="整页速读：概括总结当前网页正文" aria-label="整页速读"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/><path d="M9 12h7M9 16h5"/></svg></button>
        <button type="button" class="sc-orb-btn" data-act="summarize-video" title="视频总结：分析当前页面带字幕的视频" aria-label="视频总结"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9l5 3-5 3z"/></svg></button>
      </div>
      <div class="sc-ball-tools sc-ball-tools-bottom">
        <button type="button" class="sc-orb-btn" data-act="settings" title="设置" aria-label="设置"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h9"/><circle cx="16.5" cy="7" r="2.2"/><path d="M20 17h-9"/><circle cx="7.5" cy="17" r="2.2"/></svg></button>
      </div>
      <span class="sc-ball-dot"></span>
    </div>

    <section class="sc-panel" hidden>
      <header class="sc-head">
        <div class="sc-brand">
          <span class="sc-logo">${PANEL_S_MARK}</span>
          <span>SightChat</span>
        </div>
        <div class="sc-head-actions">
          <button type="button" data-act="settings" title="设置" aria-label="设置"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h9"/><circle cx="16.5" cy="7" r="2.2"/><path d="M20 17h-9"/><circle cx="7.5" cy="17" r="2.2"/></svg></button>
          <button type="button" data-act="close" title="收起" aria-label="收起">✕</button>
        </div>
      </header>

      <div class="sc-sessions">
        <div class="sc-conv-wrap">
          <button type="button" class="sc-conv-btn" data-act="conv-menu" title="切换会话" aria-haspopup="listbox" aria-expanded="false">
            <span class="sc-conv-label">新会话</span>
            <svg class="sc-conv-caret" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
          </button>
          <div class="sc-conv-menu" role="listbox" hidden></div>
        </div>
        <button type="button" data-act="new-conv" title="新建会话" aria-label="新建会话"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>
        <button type="button" data-act="rename-conv" title="重命名" aria-label="重命名"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M13.5 7.5l3 3"/></svg></button>
        <button type="button" data-act="del-conv" title="删除会话" aria-label="删除会话"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"/><path d="M9 7V5h6v2"/><path d="M6.5 7l.8 12.1A1 1 0 0 0 8.3 20h7.4a1 1 0 0 0 1-.9L17.5 7"/></svg></button>
        <button type="button" data-act="export-md" title="整理为 Markdown 文档并下载" aria-label="导出 Markdown 文档"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="M8 11l4 4 4-4"/><path d="M5 19h14"/></svg></button>
      </div>

      <div class="sc-jobs" hidden>
        <span class="sc-jobs-text"></span>
        <button type="button" data-act="run-jobs">立即整理</button>
      </div>

      <div class="sc-msgs"></div>

      <div class="sc-compose">
        <div class="sc-chips"></div>
        <div class="sc-box">
          <textarea class="sc-input" rows="1" placeholder="给 SightChat 发送消息…"></textarea>
          <div class="sc-tools">
            <button type="button" class="sc-ibtn" data-act="image" title="上传图片" aria-label="上传图片"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="M21 16l-5-5-8 8"/></svg></button>
            <button type="button" class="sc-ibtn" data-act="speech" title="语音输入" aria-label="语音输入"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/><path d="M8 21h8"/></svg></button>
            <input type="file" class="sc-file" accept="image/*" hidden />
            <span class="sc-grow"></span>
            <button type="button" data-act="send" class="sc-send" title="发送" aria-label="发送">${ICON_SEND}</button>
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

      <div class="sc-rz sc-rz-n" data-rz="n"></div>
      <div class="sc-rz sc-rz-s" data-rz="s"></div>
      <div class="sc-rz sc-rz-w" data-rz="w"></div>
      <div class="sc-rz sc-rz-e" data-rz="e"></div>
      <div class="sc-rz sc-rz-nw" data-rz="nw"></div>
      <div class="sc-rz sc-rz-ne" data-rz="ne"></div>
      <div class="sc-rz sc-rz-sw" data-rz="sw"></div>
      <div class="sc-rz sc-rz-se" data-rz="se"></div>
    </section>

    <div class="sc-lightbox" data-act="close-lightbox" hidden>
      <img class="sc-lightbox-img" alt="图片预览" />
      <button type="button" class="sc-lightbox-close" data-act="close-lightbox" title="关闭预览" aria-label="关闭预览">✕</button>
    </div>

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
    ball: q<HTMLElement>('.sc-ball'),
    panel: q<HTMLElement>('.sc-panel'),
    convBtn: q<HTMLButtonElement>('.sc-conv-btn'),
    convLabel: q<HTMLElement>('.sc-conv-label'),
    convMenu: q<HTMLElement>('.sc-conv-menu'),
    jobsBar: q<HTMLElement>('.sc-jobs'),
    jobsText: q<HTMLElement>('.sc-jobs-text'),
    msgs: q<HTMLElement>('.sc-msgs'),
    chips: q<HTMLElement>('.sc-chips'),
    input: q<HTMLTextAreaElement>('.sc-input'),
    sendBtn: q<HTMLButtonElement>('[data-act="send"]'),
    speechBtn: q<HTMLButtonElement>('[data-act="speech"]'),
    fileInput: q<HTMLInputElement>('.sc-file'),
    autoPopup: q<HTMLInputElement>('.sc-auto-popup'),
    resizeZones: Array.from(shadow.querySelectorAll<HTMLElement>('.sc-rz')),
    toast: q<HTMLElement>('.sc-toast'),
    lightbox: q<HTMLElement>('.sc-lightbox'),
    lightboxImg: q<HTMLImageElement>('.sc-lightbox-img'),
  };

  /** Layout viewport size that excludes classic scrollbars (window.innerWidth includes them). */
  function viewWidth(): number {
    return document.documentElement.clientWidth || window.innerWidth;
  }

  function viewHeight(): number {
    return document.documentElement.clientHeight || window.innerHeight;
  }

  function setConvMenu(open: boolean): void {
    ui.convMenu.hidden = !open;
    ui.convBtn.setAttribute('aria-expanded', String(open));
  }

  function closeLightbox(): void {
    if (ui.lightbox.hidden) return;
    ui.lightbox.hidden = true;
    ui.lightboxImg.removeAttribute('src');
  }

  function openLightbox(src: string): void {
    if (!src) return;
    ui.lightboxImg.src = src;
    ui.lightbox.hidden = false;
  }

  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape') return;
      if (!ui.lightbox.hidden) {
        e.preventDefault();
        e.stopPropagation();
        closeLightbox();
        return;
      }
      if (!ui.convMenu.hidden) {
        e.preventDefault();
        e.stopPropagation();
        setConvMenu(false);
      }
    },
    true,
  );

  const speech = new SpeechInput();
  let speechBase = '';
  let port: chrome.runtime.Port | null = null;
  let toastTimer = 0;
  let rafPending = false;
  let pingTimer = 0;
  let thinkingIdx = 0;
  let thinkingTimer = 0;

  function stopThinking(): void {
    if (!thinkingTimer) return;
    window.clearInterval(thinkingTimer);
    thinkingTimer = 0;
  }

  function startThinking(): void {
    stopThinking();
    thinkingTimer = window.setInterval(() => {
      thinkingIdx = (thinkingIdx + 1) % THINKING_PHRASES.length;
      // An explicit status ("正在读取视频字幕…") is more useful than a playful phrase.
      if (state.streaming?.status) return;
      const el = shadow.querySelector('.sc-thinking-text');
      if (el) el.textContent = THINKING_PHRASES[thinkingIdx];
    }, 2400);
  }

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
  let dragEndedAt = 0;
  let hoverLeaveTimer = 0;

  function clearHoverLeave(): void {
    if (hoverLeaveTimer) {
      window.clearTimeout(hoverLeaveTimer);
      hoverLeaveTimer = 0;
    }
  }

  function clampNum(v: number, min: number, max: number): number {
    return Math.min(Math.max(v, min), Math.max(min, max));
  }

  function applyBallPos(x: number, y: number): void {
    ball.x = clampNum(x, 0, viewWidth() - BALL_SIZE);
    ball.y = clampNum(y, 0, viewHeight() - BALL_SIZE);
    ui.ball.style.left = `${ball.x}px`;
    ui.ball.style.top = `${ball.y}px`;
    ui.ball.style.right = 'auto';
    ui.ball.style.marginTop = '0';
  }

  /** A docked orb only exists when it sits flush against the left or right edge. */
  function updateDock(): void {
    const vw = viewWidth();
    if (ball.x <= 0.5) ball.dock = 'left';
    else if (ball.x + BALL_SIZE >= vw - 0.5) ball.dock = 'right';
    else ball.dock = null;
    ui.ball.classList.toggle('sc-dock-left', ball.dock === 'left');
    ui.ball.classList.toggle('sc-dock-right', ball.dock === 'right');
  }

  /** Half-hide a docked orb only while it is idle and the panel is closed. */
  function updatePeek(): void {
    const expanded = !ball.dragging && (ball.hover || ball.focus);
    const peek = ball.dock !== null && !state.open && !expanded && !ball.dragging;
    ui.ball.classList.toggle('sc-peek', peek);
    ui.ball.classList.toggle('sc-expanded', expanded);
    // Flip the action tray to the roomier side when the orb hugs a horizontal edge.
    const spaceBelow = viewHeight() - (ball.y + BALL_SIZE);
    const flipDown = expanded && ball.y < ORB_TOP_SPACE && spaceBelow >= ORB_BOTTOM_SPACE;
    const flipUp = expanded && !flipDown && spaceBelow < ORB_BOTTOM_SPACE && ball.y >= ORB_TOP_SPACE;
    ui.ball.classList.toggle('sc-down', flipDown);
    ui.ball.classList.toggle('sc-up', flipUp);
  }

  /* ------------------------- panel: size / position ------------------------- */

  type ResizeDir = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

  let panelW = 400;
  let panelH = 0; // 0 = fill the viewport between the 12px margins
  let panelX: number | null = null; // explicit left after an edge resize; null = auto beside the orb
  let panelY = 12;
  let panelLoaded = false;
  let panelResizeStart: {
    id: number;
    dir: ResizeDir;
    handle: HTMLElement;
    px: number;
    py: number;
    left: number;
    top: number;
    w: number;
    h: number;
  } | null = null;

  function clampPanelSize(w: number, h: number): { w: number; h: number } {
    const maxW = Math.max(MIN_PANEL_W, viewWidth() - 24);
    const maxH = Math.max(MIN_PANEL_H, viewHeight() - 24);
    return {
      w: clampNum(Math.round(w), Math.min(MIN_PANEL_W, maxW), maxW),
      h: clampNum(Math.round(h), Math.min(MIN_PANEL_H, maxH), maxH),
    };
  }

  async function ensurePanelSize(): Promise<void> {
    if (panelLoaded) return;
    panelLoaded = true;
    try {
      const got = await chrome.storage.local.get(PANEL_KEY);
      const saved = got[PANEL_KEY] as { w?: unknown; h?: unknown; y?: unknown } | undefined;
      if (saved && typeof saved.w === 'number' && typeof saved.h === 'number') {
        panelW = saved.w;
        panelH = saved.h;
        if (typeof saved.y === 'number') panelY = saved.y;
      }
    } catch {
      /* use default size */
    }
  }

  function savePanelSize(): void {
    try {
      void chrome.storage.local.set({ [PANEL_KEY]: { w: panelW, h: panelH, y: panelY } });
    } catch {
      /* extension context may be invalidated */
    }
  }

  function applyPanelRect(left: number, top: number, w: number, h: number): void {
    ui.panel.style.width = `${w}px`;
    ui.panel.style.height = `${h}px`;
    ui.panel.style.left = `${left}px`;
    ui.panel.style.top = `${top}px`;
    ui.panel.style.right = 'auto';
  }

  /** Keep the panel beside the orb instead of covering it. */
  function positionPanel(): void {
    if (!state.open) return;
    const vw = viewWidth();
    const vh = viewHeight();
    const fullH = Math.max(MIN_PANEL_H, vh - 24);
    const { w, h } = clampPanelSize(panelW, panelH > 0 ? panelH : fullH);
    panelW = w;
    panelH = h;
    const onRightHalf = ball.x + BALL_SIZE / 2 >= vw / 2;
    const autoLeft = onRightHalf ? ball.x - w - PANEL_GAP : ball.x + BALL_SIZE + PANEL_GAP;
    applyPanelRect(
      clampNum(panelX ?? autoLeft, 12, Math.max(12, vw - w - 12)),
      clampNum(panelY, 12, Math.max(12, vh - h - 12)),
      w,
      h,
    );
  }

  function panelResizeMove(e: PointerEvent): void {
    if (!panelResizeStart || e.pointerId !== panelResizeStart.id) return;
    e.preventDefault();
    const start = panelResizeStart;
    const dx = e.clientX - start.px;
    const dy = e.clientY - start.py;
    const vw = viewWidth();
    const vh = viewHeight();
    const maxW = Math.max(MIN_PANEL_W, vw - 24);
    const maxH = Math.max(MIN_PANEL_H, vh - 24);
    const minW = Math.min(MIN_PANEL_W, maxW);
    const minH = Math.min(MIN_PANEL_H, maxH);
    let left = start.left;
    let top = start.top;
    let w = start.w;
    let h = start.h;
    if (start.dir.includes('e')) {
      // The left edge stays put; the panel cannot run past the right viewport margin.
      w = clampNum(start.w + dx, minW, Math.min(maxW, vw - 12 - start.left));
    } else if (start.dir.includes('w')) {
      // The right edge stays put; the left edge follows the cursor.
      const right = start.left + start.w;
      w = clampNum(start.w - dx, minW, Math.min(maxW, right - 12));
      left = right - w;
    }
    if (start.dir.includes('s')) {
      // The top edge stays put.
      h = clampNum(start.h + dy, minH, Math.min(maxH, vh - 12 - start.top));
    } else if (start.dir.includes('n')) {
      // The bottom edge stays put; the top edge follows the cursor.
      const bottom = start.top + start.h;
      h = clampNum(start.h - dy, minH, Math.min(maxH, bottom - 12));
      top = bottom - h;
    }
    panelW = Math.round(w);
    panelH = Math.round(h);
    panelX = Math.round(left);
    panelY = Math.round(top);
    applyPanelRect(panelX, panelY, panelW, panelH);
  }

  function endPanelResize(e: PointerEvent): void {
    if (!panelResizeStart || e.pointerId !== panelResizeStart.id) return;
    const start = panelResizeStart;
    panelResizeStart = null;
    document.removeEventListener('pointermove', panelResizeMove, true);
    document.removeEventListener('pointerup', endPanelResize, true);
    document.removeEventListener('pointercancel', endPanelResize, true);
    ui.panel.classList.remove('sc-resizing');
    try {
      start.handle.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    savePanelSize();
  }

  function startPanelResize(e: PointerEvent, dir: ResizeDir, handle: HTMLElement): void {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = ui.panel.getBoundingClientRect();
    panelResizeStart = {
      id: e.pointerId,
      dir,
      handle,
      px: e.clientX,
      py: e.clientY,
      left: rect.left,
      top: rect.top,
      w: rect.width,
      h: rect.height,
    };
    ui.panel.classList.add('sc-resizing');
    // Document-level listeners keep the drag alive even if pointer capture is
    // unavailable or the cursor leaves the thin edge zone.
    document.addEventListener('pointermove', panelResizeMove, true);
    document.addEventListener('pointerup', endPanelResize, true);
    document.addEventListener('pointercancel', endPanelResize, true);
    try {
      handle.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  }

  for (const zone of ui.resizeZones) {
    const dir = zone.dataset.rz as ResizeDir;
    zone.addEventListener('pointerdown', (e) => startPanelResize(e, dir, zone));
  }

  function saveBall(): void {
    try {
      void chrome.storage.local.set({ [BALL_KEY]: { x: ball.x, y: ball.y, dock: ball.dock } });
    } catch {
      /* extension context may be invalidated */
    }
  }

  async function initBall(): Promise<void> {
    const vw = viewWidth();
    const vh = viewHeight();
    applyBallPos(vw - BALL_SIZE - BALL_MARGIN, Math.round((vh - BALL_SIZE) / 2));
    updateDock();
    try {
      const got = await chrome.storage.local.get(BALL_KEY);
      const saved = got[BALL_KEY] as { x?: unknown; y?: unknown; dock?: unknown } | undefined;
      if (saved && typeof saved.x === 'number' && typeof saved.y === 'number') {
        const dock = saved.dock === 'left' || saved.dock === 'right' ? saved.dock : null;
        const x = dock === 'left' ? 0 : dock === 'right' ? viewWidth() - BALL_SIZE : saved.x;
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
    // Presses on the quick-action buttons belong to those buttons, not a drag.
    const actEl = e.target instanceof Element ? e.target.closest('[data-act]') : null;
    if (actEl && actEl !== ui.ball) return;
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
      clearHoverLeave();
      ball.hover = false;
      ball.dragging = true;
      ui.ball.classList.add('sc-dragging');
      updatePeek();
    }
    e.preventDefault();
    const vw = viewWidth();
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
    dragEndedAt = Date.now();
    ball.dragging = false;
    ui.ball.classList.remove('sc-dragging');
    updateDock();
    updatePeek();
    saveBall();
    panelX = null; // re-anchor the panel beside the orb's new position
    positionPanel();
  }

  ui.ball.addEventListener('pointerup', endDrag);
  ui.ball.addEventListener('pointercancel', endDrag);
  ui.ball.addEventListener('keydown', (e) => {
    if (e.target !== ui.ball) return;
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    if (state.open) requestClose();
    else void openPanel();
  });
  ui.ball.addEventListener('pointerenter', () => {
    clearHoverLeave();
    ball.hover = true;
    updatePeek();
  });
  // Brief grace period so a momentary hit-test gap (e.g. while the pointer
  // crosses the action tray or the tray animates) does not collapse the orb.
  ui.ball.addEventListener('pointerleave', () => {
    clearHoverLeave();
    hoverLeaveTimer = window.setTimeout(() => {
      hoverLeaveTimer = 0;
      ball.hover = false;
      updatePeek();
    }, 180);
  });
  // focusin/focusout bubble (unlike focus/blur), so they cover the orb and its
  // quick-action buttons. Keyboard focus keeps the capsule open; mouse focus does not.
  ui.ball.addEventListener('focusin', (e) => {
    ball.focus = e.target instanceof HTMLElement && e.target.matches(':focus-visible');
    updatePeek();
  });
  ui.ball.addEventListener('focusout', () => {
    ball.focus = false;
    updatePeek();
  });
  window.addEventListener('resize', () => {
    const vw = viewWidth();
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
        stopThinking();
        const s = state.streaming;
        state.streaming = null;
        state.streamError = '连接中断，请重试';
        state.streamErrorCode = 'disconnect';
        if (s.kind === 'chat' || !s.kind) {
          state.selection = s.userSelection;
          ui.input.value = s.userText;
          autoGrow();
        }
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
        break;
      case 'status':
        s.status = msg.text;
        stopThinking();
        updateStreamingBubble();
        break;
      case 'delta':
        if (msg.text) s.text += msg.text;
        scheduleStreamRender();
        break;
      case 'done':
        if (msg.notice) showToast(msg.notice);
        void finishStreaming(msg);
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
    // Coalesce to one render per animation frame: smooth without timer jitter.
    requestAnimationFrame(() => {
      rafPending = false;
      updateStreamingBubble();
    });
  }

  /* ------------------------------ render ------------------------------ */

  function thinkingHtml(status?: string): string {
    const phrase = status || THINKING_PHRASES[thinkingIdx];
    return `<div class="sc-thinking"><span class="sc-thinking-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="sc-thinking-text">${escapeHtml(phrase)}</span></div>`;
  }

  function userMessageHtml(text: string, selection: string, imageUrls: string[], id = ''): string {
    const sel = selection
      ? `<div class="sc-attn">引用选区：${escapeHtml(selection.replace(/\s+/g, ' ').slice(0, 80))}${selection.length > 80 ? '…' : ''}</div>`
      : '';
    const imgs = imageUrls.length
      ? `<div class="sc-imgs">${imageUrls.map((u) => `<img class="sc-img" src="${escapeHtml(u)}" alt="图片" title="点击放大" data-act="preview-image" />`).join('')}</div>`
      : '';
    const idAttr = id ? ` id="${id}"` : '';
    return `<div${idAttr} class="sc-msg sc-user">${sel}<div class="sc-msg-txt">${escapeHtml(text)}</div>${imgs}</div>`;
  }

  function messageHtml(m: Message): string {
    if (m.role === 'user') {
      const imgs = (m.assets ?? [])
        .map((id) => state.assetUrls.get(id))
        .filter((u): u is string => Boolean(u));
      return userMessageHtml(m.content, '', imgs);
    }
    const trunc = m.truncated
      ? '<div class="sc-warn"><span>达到输出上限，回答可能被截断</span><button type="button" data-act="settings">调大 max_tokens</button></div>'
      : '';
    return `<div class="sc-msg sc-assistant"><div class="sc-md">${decorateTimestamps(renderMarkdown(m.content), state.videoIndex)}</div>${trunc}</div>`;
  }

  /**
   * Split Markdown into top-level blocks (blank-line separated, fenced code
   * blocks kept whole) so completed blocks can be cached while streaming.
   */
  function splitStreamBlocks(text: string): string[] {
    const blocks: string[] = [];
    let start = 0;
    let inFence = false;
    let i = 0;
    while (i < text.length) {
      const nl = text.indexOf('\n', i);
      const lineEnd = nl < 0 ? text.length : nl;
      const line = text.slice(i, lineEnd).trim();
      if (line.startsWith('```') || line.startsWith('~~~')) inFence = !inFence;
      if (!inFence && line === '' && nl >= 0) {
        if (nl > start) blocks.push(text.slice(start, nl));
        start = nl + 1;
      }
      if (nl < 0) break;
      i = nl + 1;
    }
    if (start < text.length) blocks.push(text.slice(start));
    return blocks;
  }

  // Completed blocks keep their sanitized HTML; only the tail block is
  // re-parsed each frame, so long answers don't get heavier as they grow.
  const streamBlockCache = new Map<string, string>();

  function renderStreamMarkdown(text: string, videoIndex: number): string {
    const blocks = splitStreamBlocks(text);
    if (blocks.length <= 1) return decorateTimestamps(renderMarkdown(text), videoIndex);
    const last = blocks.length - 1;
    let out = '';
    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i];
      let html = i === last ? undefined : streamBlockCache.get(block);
      if (html === undefined) {
        html = decorateTimestamps(renderMarkdown(block), videoIndex);
        if (i !== last) streamBlockCache.set(block, html);
      }
      out += html;
    }
    return out;
  }

  function streamingInner(s: Streaming): string {
    const text = s.text.slice(0, s.shown);
    const body = text
      ? renderStreamMarkdown(text, s.videoIndex ?? state.videoIndex)
      : thinkingHtml(s.status);
    return `<div class="sc-md">${body}</div>`;
  }

  function updateStreamingBubble(): void {
    const s = state.streaming;
    if (!s) return;
    if (s.text) stopThinking();
    const total = s.text.length;
    if (s.shown < total) {
      // Smooth reveal: emit a slice of the backlog each frame so bursty arrivals
      // from the model or a buffering proxy still roll out continuously, while
      // catching up within ~12 frames so the display never lags far behind.
      const pending = total - s.shown;
      let next = Math.min(total, s.shown + Math.max(1, Math.ceil(pending / 12)));
      // Never split a surrogate pair.
      const code = s.text.charCodeAt(next - 1);
      if (next < total && code >= 0xd800 && code <= 0xdbff) next = Math.min(total, next + 1);
      s.shown = next;
    }
    const el = shadow.getElementById('sc-stream');
    if (!el) {
      renderMessages();
      if (s.shown < total || s.finishing) scheduleStreamRender();
      return;
    }
    el.innerHTML = streamingInner(s);
    scrollToBottom();
    if (s.shown < total) {
      scheduleStreamRender();
    } else if (s.finishing) {
      const done = s.finishing;
      s.finishing = undefined;
      void finishStreaming(done);
    }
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
    }
    if (state.messages.length === 0 && !state.streaming && cfg?.configured) {
      parts.push('<div class="sc-empty">有什么可以帮你？</div>');
    }
    for (const m of state.messages) parts.push(messageHtml(m));
    const s = state.streaming;
    if (s) {
      parts.push(userMessageHtml(s.userText, s.userSelection, s.userImages, 'sc-stream-user'));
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
    const current = state.conversations.find((c) => c.id === state.convId);
    ui.convLabel.textContent = current ? current.title : '新会话';
    if (state.conversations.length === 0) {
      ui.convMenu.innerHTML = '<div class="sc-conv-empty">暂无历史会话</div>';
      return;
    }
    const check =
      '<svg class="sc-conv-check" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
    ui.convMenu.innerHTML = state.conversations
      .map((c) => {
        const active = c.id === state.convId;
        return `<button type="button" class="sc-conv-item${active ? ' active' : ''}" role="option" aria-selected="${active}" data-act="pick-conv" data-id="${escapeHtml(c.id)}" title="${escapeHtml(c.title)}"><span class="sc-conv-item-title">${escapeHtml(c.title)}</span>${active ? check : ''}</button>`;
      })
      .join('');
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
        `<span class="sc-chip sc-img-chip"><img src="${escapeHtml(img.dataUrl)}" alt="待发送图片" title="点击放大" data-act="preview-image" /><button type="button" data-act="remove-image" data-index="${i}" title="移除图片">×</button></span>`,
      );
    });
    ui.chips.innerHTML = parts.join('');
  }

  function renderTools(): void {
    const sendMode = state.streaming ? 'stop' : 'send';
    if (ui.sendBtn.dataset.mode !== sendMode) {
      ui.sendBtn.dataset.mode = sendMode;
      ui.sendBtn.innerHTML = state.streaming ? ICON_STOP : ICON_SEND;
      const label = state.streaming ? '停止生成' : '发送';
      ui.sendBtn.title = label;
      ui.sendBtn.setAttribute('aria-label', label);
    }
    ui.shadow
      .querySelectorAll<HTMLButtonElement>('[data-act="read-page"], [data-act="summarize-video"]')
      .forEach((btn) => {
        btn.disabled = Boolean(state.streaming);
      });
    ui.speechBtn.classList.toggle('sc-active', speech.active);
    const speechMode = speech.active ? 'on' : 'off';
    if (ui.speechBtn.dataset.mode !== speechMode) {
      ui.speechBtn.dataset.mode = speechMode;
      ui.speechBtn.innerHTML = speech.active ? ICON_STOP : ICON_MIC;
      const label = speech.active ? '停止语音输入' : '语音输入';
      ui.speechBtn.title = label;
      ui.speechBtn.setAttribute('aria-label', label);
    }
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

  let warmupSent = false;

  /** Fire-and-forget local embedding model warmup so it is ready before send. */
  function warmupEmbedding(): void {
    if (warmupSent || !state.config?.embeddingReady) return;
    warmupSent = true;
    void rpc('warmup.embedding', {}).catch(() => {
      warmupSent = false;
    });
  }

  async function refreshConfig(): Promise<void> {
    try {
      state.config = await rpc('config.public', {});
      warmupEmbedding();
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

  /** Synchronously reveal the panel (no awaits) so clicks get instant feedback. */
  function revealPanel(): void {
    state.open = true;
    ui.panel.hidden = false;
    setConvMenu(false);
    panelX = null; // freshly opened panels sit beside the orb again
    positionPanel();
    updatePeek();
    renderChips();
    renderTools();
    try {
      ui.input.focus({ preventScroll: true });
    } catch {
      /* ignore */
    }
  }

  async function openPanel(): Promise<void> {
    await ensurePanelSize();
    revealPanel();
    await Promise.all([refreshConfig(), refreshConversations()]);
    await refreshDetail();
    renderAll();
  }

  function closePanel(): void {
    if (state.streaming) abortStream();
    stopThinking();
    state.open = false;
    ui.panel.hidden = true;
    setConvMenu(false);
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
    stopThinking();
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

  let exporting = false;

  async function exportMarkdown(): Promise<void> {
    if (exporting) return;
    const conv = state.conversations.find((c) => c.id === state.convId);
    if (!conv || state.messages.length === 0) {
      showToast('暂无可整理的内容');
      return;
    }
    exporting = true;
    const btn = ui.shadow.querySelector('[data-act="export-md"]') as HTMLButtonElement | null;
    if (btn) {
      btn.disabled = true;
      btn.classList.add('sc-busy');
      btn.title = '正在整理 Markdown 文档…';
    }
    try {
      const res = await rpc('sessions.exportMarkdown', { id: conv.id });
      const safeTitle = (conv.title || 'sightchat').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);
      const date = new Date().toISOString().slice(0, 10);
      const body = res.markdown.endsWith('\n') ? res.markdown : `${res.markdown}\n`;
      downloadText(`sightchat-${safeTitle}-${date}.md`, body, 'text/markdown');
      showToast('已生成 Markdown 文档');
    } catch (err) {
      showToast(`导出失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      exporting = false;
      if (btn) {
        btn.disabled = false;
        btn.classList.remove('sc-busy');
        btn.title = '整理为 Markdown 文档并下载';
      }
    }
  }

  /* ------------------------------ chat ------------------------------ */

  async function openOptions(route: 'settings' | 'welcome'): Promise<void> {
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
    // Nothing has been sent to the worker yet: cancel the preparation locally.
    if (state.streaming.preparing) {
      stopThinking();
      stopPing();
      state.streaming = null;
      state.streamError = null;
      renderMessages();
      renderTools();
      return;
    }
    try {
      port?.postMessage({ t: 'abort', runId: state.streaming.runId } satisfies PortClientMessage);
    } catch {
      /* port already closed */
    }
  }

  async function finishStreaming(done?: PortDone): Promise<void> {
    stopPing();
    stopThinking();
    const s = state.streaming;
    if (!s) return;
    if (s.shown < s.text.length) {
      // The model finished while characters are still being revealed; wait for
      // the smooth reveal to catch up so the tail doesn't flash in at once.
      s.finishing = done;
      scheduleStreamRender();
      return;
    }
    state.streaming = null;
    state.streamError = null;
    streamBlockCache.clear();
    const fresh = done?.newMessages;
    // Incremental append: avoids two RPC round-trips and re-rendering the whole
    // history when a chat round completes.
    if (fresh && fresh.length > 0 && done?.conversation && state.convId === done.conversation.id) {
      const userMsg = fresh.find((m) => m.role === 'user');
      userMsg?.assets.forEach((id, i) => {
        const url = s.userImages[i];
        if (url) state.assetUrls.set(id, url);
      });
      for (const m of fresh) {
        if (!state.messages.some((x) => x.id === m.id)) state.messages.push(m);
      }
      const conv = done.conversation;
      const idx = state.conversations.findIndex((c) => c.id === conv.id);
      if (idx >= 0) state.conversations[idx] = conv;
      else state.conversations.unshift(conv);

      // Replace both temporary bubbles rendered during streaming with the
      // persisted user/assistant messages (otherwise the question appears twice).
      shadow.getElementById('sc-stream-user')?.remove();
      shadow.getElementById('sc-stream')?.remove();
      const holder = document.createElement('div');
      holder.innerHTML = fresh.map(messageHtml).join('');
      while (holder.firstChild) ui.msgs.appendChild(holder.firstChild);
      scrollToBottom(true);
      renderSessions();
      renderJobs();
      renderTools();
      return;
    }
    await refreshConversations();
    await refreshDetail();
    renderAll();
  }

  function onStreamError(message: string, code?: string): void {
    stopPing();
    stopThinking();
    const s = state.streaming;
    state.streaming = null;
    streamBlockCache.clear();
    state.streamError = message;
    state.streamErrorCode = code ?? null;
    if (s && (s.kind === 'chat' || !s.kind)) {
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
    const convId = state.convId;
    const stored = await Promise.all(
      state.images.map(async (img) => {
        try {
          const res = await rpc('assets.put', {
            conversationId: convId,
            dataUrl: img.dataUrl,
            width: img.width,
            height: img.height,
          });
          return { id: res.id, dataUrl: img.dataUrl };
        } catch {
          showToast('图片保存失败，已忽略该图片');
          return null;
        }
      }),
    );
    const assetIds = stored.filter((s): s is { id: string; dataUrl: string } => s !== null).map((s) => s.id);
    const dataUrls = stored.filter((s): s is { id: string; dataUrl: string } => s !== null).map((s) => s.dataUrl);

    const runId = newId('run');
    thinkingIdx = 0;
    state.streaming = {
      runId,
      userText: text,
      userSelection: state.selection,
      userImages: dataUrls,
      text: '',
      shown: 0,
    };
    streamBlockCache.clear();
    state.streamError = null;
    startThinking();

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

  /** Drop a summary placeholder that never got sent to the worker. */
  function cancelPreparing(runId: string): void {
    if (state.streaming?.runId !== runId) return;
    stopThinking();
    stopPing();
    state.streaming = null;
    state.streamError = null;
    renderMessages();
    renderTools();
  }

  /** Start a streaming page or video-caption summary in the active conversation. */
  async function startSummary(kind: 'page' | 'video'): Promise<void> {
    if (state.streaming) return;
    // Open the panel on the spot: fetching a transcript or page text can take
    // seconds, and the user needs immediate feedback that the click registered.
    revealPanel();
    void ensurePanelSize().then(() => positionPanel());
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));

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
    // Refresh session list + history in the background so the freshly opened
    // panel shows the real conversation while the summary is being prepared.
    void refreshConversations().then(() => refreshDetail());

    const runId = newId('run');
    const label = kind === 'video' ? '视频总结' : '整页速读';
    const fallbackTitle = (document.title || '当前页面').trim().slice(0, 40) || '当前页面';
    thinkingIdx = 0;
    state.videoIndex = 0;
    state.streamError = null;
    state.streaming = {
      runId,
      userText: `${label}：${fallbackTitle}`,
      userSelection: '',
      userImages: [],
      text: '',
      shown: 0,
      kind,
      videoIndex: 0,
      status: kind === 'video' ? '正在读取视频字幕…' : '正在读取页面正文…',
      preparing: true,
    };
    streamBlockCache.clear();
    startThinking();
    renderMessages();
    renderTools();
    // Yield a frame so the preparing state paints before heavier work begins.
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    const stillPreparing = (): boolean => state.streaming?.runId === runId;

    let title: string;
    let content: string;
    let durationSec: number | undefined;
    let videoIndex = 0;
    if (kind === 'page') {
      const page = extractPageContent(document, location);
      if (page.text.length < 120) {
        cancelPreparing(runId);
        showToast('当前页面没有可读取的正文');
        return;
      }
      title = page.title;
      content = page.text;
    } else {
      const video = await extractVideoCaptions(document, location);
      if (!stillPreparing()) return;
      if (video.cues.length === 0) {
        cancelPreparing(runId);
        showToast(video.error || '当前视频没有可用字幕');
        return;
      }
      const transcript = formatTranscript(video.cues);
      title = video.title;
      content = transcript.text;
      durationSec = video.durationSec;
      videoIndex = video.videoIndex;
    }
    if (!stillPreparing()) return;
    const s = state.streaming;
    if (!s) return;

    s.preparing = false;
    s.status = undefined;
    s.videoIndex = videoIndex;
    s.userText = `${label}：${title}`;
    state.videoIndex = videoIndex;
    renderMessages();
    renderTools();
    try {
      const p = ensurePort();
      p.postMessage({
        t: 'summarize',
        runId,
        conversationId: state.convId,
        kind,
        title,
        url: location.href,
        content,
        durationSec,
        videoIndex,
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

  /** Closing the panel keeps the session saved; only the 删除 button deletes it. */
  function requestClose(): void {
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
    if (!ui.convMenu.hidden && !(e.target instanceof Element && e.target.closest('.sc-conv-wrap'))) {
      setConvMenu(false);
    }
    if (!target) return;
    const act = target.dataset.act;
    switch (act) {
      case 'ball':
        // A drag that just ended also emits a click; ignore that one.
        if (Date.now() - dragEndedAt < 350) break;
        // Click toggles the panel; press-and-drag moves the orb.
        if (state.open) requestClose();
        else void openPanel();
        break;
      case 'preview-image': {
        const img = target as HTMLImageElement;
        openLightbox(img.currentSrc || img.src);
        break;
      }
      case 'close-lightbox':
        closeLightbox();
        break;
      case 'close':
        requestClose();
        break;
      case 'conv-menu':
        setConvMenu(ui.convMenu.hidden === true);
        break;
      case 'pick-conv': {
        const id = target.dataset.id ?? '';
        setConvMenu(false);
        void switchConversation(id);
        break;
      }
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
        void exportMarkdown();
        break;
      case 'read-page':
        void startSummary('page');
        break;
      case 'summarize-video':
        void startSummary('video');
        break;
      case 'seek': {
        const sec = Number(target.dataset.time);
        const vindex = Number(target.dataset.vindex ?? 0);
        if (Number.isFinite(sec) && seekVideo(document, vindex, sec)) {
          showToast(`已跳转到 ${formatTimestamp(sec)}`);
        } else {
          showToast('当前页面没有可跳转的视频');
        }
        break;
      }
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

  async function switchConversation(id: string): Promise<void> {
    if (!id || id === state.convId) return;
    if (state.streaming) abortStream();
    state.convId = id;
    state.messages = [];
    state.assetUrls.clear();
    state.streamError = null;
    renderMessages();
    await refreshDetail();
    renderAll();
  }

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
