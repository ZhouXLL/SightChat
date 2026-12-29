/**
 * Styles that live inside the Shadow DOM. Everything is prefixed with `sc-`
 * and scoped by the shadow root, so page CSS cannot leak in and ours cannot
 * leak out. A restrained monochrome palette keeps the panel calm and lets the
 * conversation itself carry the visual weight.
 */
export const PANEL_CSS = `
:host { all: initial; }
.sc-root, .sc-root * { box-sizing: border-box; }
.sc-root {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI Variable Text", "Segoe UI", "Helvetica Neue", Helvetica, "PingFang SC", "Noto Sans SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Microsoft YaHei", Arial, sans-serif;
  font-size: 14px; line-height: 1.65; color: #0d0d0d; text-align: left; direction: ltr;
  -webkit-font-smoothing: antialiased;
}
.sc-root button { font: inherit; cursor: pointer; }
.sc-root [hidden] { display: none !important; }
.sc-hidden { display: none !important; }

/* floating orb — draggable; hover / keyboard focus stretches it into an action capsule */
.sc-ball {
  pointer-events: auto; position: fixed; right: 12px; top: 50%; width: 48px; height: 48px; margin-top: -24px;
  border: none; border-radius: 24px; padding: 0; background: transparent; color: #fff; outline: none;
  cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none;
  transition: transform .18s ease; will-change: transform;
}
.sc-ball.sc-dock-left { border-radius: 0 24px 24px 0; }
.sc-ball.sc-dock-right { border-radius: 24px 0 0 24px; }
.sc-ball.sc-dock-left.sc-peek { transform: translateX(-24px); }
.sc-ball.sc-dock-right.sc-peek { transform: translateX(24px); }
.sc-ball.sc-dock-left.sc-peek:hover { transform: translateX(-6px); }
.sc-ball.sc-dock-right.sc-peek:hover { transform: translateX(6px); }
.sc-ball.sc-dragging { transition: none; transform: scale(1.06); cursor: grabbing; }

/* At rest only the ink S is visible; the buttons surface as white glass bubbles on hover / focus. */
.sc-ball-body { display: none; }
.sc-ball:focus-visible .sc-ball-icon { border-radius: 24px; box-shadow: 0 0 0 2px #fff, 0 0 0 4px #0d0d0d; }

.sc-ball-icon {
  position: absolute; left: 0; top: 0; width: 48px; height: 48px; z-index: 1; display: flex; align-items: center; justify-content: center;
  color: #fff; cursor: pointer; filter: drop-shadow(0 5px 11px rgba(0, 0, 0, .4));
}
.sc-ball-icon svg { display: block; }
.sc-ball.sc-off .sc-ball-icon { opacity: .6; filter: grayscale(.85) drop-shadow(0 4px 10px rgba(0, 0, 0, .28)); }
.sc-ball.sc-dragging .sc-ball-icon { cursor: grabbing; }

/* Invisible hover bridge across the 4px gaps between the orb and its action
   bubbles (and between stacked bubbles in flipped layouts), so sliding toward a
   button never drops out of the orb. Only present while expanded, below the
   buttons and icon, with zero visual footprint. */
.sc-ball.sc-expanded::before,
.sc-ball.sc-expanded::after {
  content: ''; position: absolute; left: 0; width: 48px; z-index: 0; pointer-events: auto;
}
.sc-ball.sc-expanded::before { bottom: 24px; height: 112px; }
.sc-ball.sc-expanded::after { top: 24px; height: 68px; }
.sc-ball.sc-expanded.sc-down::before { content: none; }
.sc-ball.sc-expanded.sc-down::after { height: 148px; }
.sc-ball.sc-expanded.sc-up::before { height: 148px; }
.sc-ball.sc-expanded.sc-up::after { content: none; }

.sc-ball-tools {
  position: absolute; left: 6px; width: 36px; z-index: 1; display: flex; flex-direction: column; gap: 4px;
  opacity: 0; visibility: hidden; pointer-events: none;
  transition: opacity .14s ease, transform .24s cubic-bezier(.22, 1, .36, 1), visibility 0s linear .22s;
}
.sc-ball-tools-top { bottom: 52px; transform: translateY(10px) scale(.88); transform-origin: 50% 100%; }
.sc-ball-tools-bottom { top: 52px; transform: translateY(-10px) scale(.88); transform-origin: 50% 0; }
.sc-ball.sc-expanded .sc-ball-tools { opacity: 1; visibility: visible; pointer-events: auto; transform: none; transition-delay: .06s, .06s, 0s; }
/* Near a horizontal edge the whole button stack flips to the roomier side. */
.sc-ball.sc-expanded.sc-down .sc-ball-tools-top { bottom: auto; top: 52px; transform-origin: 50% 0; }
.sc-ball.sc-expanded.sc-down .sc-ball-tools-bottom { top: 132px; }
.sc-ball.sc-expanded.sc-up .sc-ball-tools-bottom { top: auto; bottom: 52px; transform-origin: 50% 100%; }
.sc-ball.sc-expanded.sc-up .sc-ball-tools-top { bottom: 92px; }

/* White frosted glass bubbles with ink icons, matching the ink S. */
.sc-orb-btn {
  width: 36px; height: 36px; padding: 0; flex: none;
  display: inline-flex; align-items: center; justify-content: center;
  border: none; border-radius: 50%;
  background: rgba(255, 255, 255, .94); color: #18181b;
  -webkit-backdrop-filter: blur(12px) saturate(1.3); backdrop-filter: blur(12px) saturate(1.3);
  box-shadow: 0 6px 16px rgba(0, 0, 0, .2), 0 0 0 1px rgba(0, 0, 0, .06), inset 0 1px 0 rgba(255, 255, 255, .9);
  transition: background .16s ease, color .16s ease, transform .16s ease, box-shadow .16s ease, opacity .16s ease;
}
.sc-orb-btn svg { display: block; flex: none; }
.sc-orb-btn:hover { background: #111; color: #fff; transform: scale(1.08); box-shadow: 0 8px 20px rgba(0, 0, 0, .32), 0 0 0 1px rgba(0, 0, 0, .18); }
.sc-orb-btn:active { transform: scale(.94); }
.sc-orb-btn:focus-visible { outline: none; box-shadow: 0 0 0 2px #0d0d0d, 0 0 0 4px #fff, 0 6px 16px rgba(0, 0, 0, .2); }
.sc-orb-btn:disabled { opacity: .42; cursor: default; background: rgba(255, 255, 255, .82); color: #71717a; transform: none; box-shadow: 0 4px 12px rgba(0, 0, 0, .12), 0 0 0 1px rgba(0, 0, 0, .06); }

.sc-ball-dot { position: absolute; left: 4px; top: 4px; width: 10px; height: 10px; z-index: 2; border-radius: 50%; background: #f59e0b; border: 2px solid #fff; display: none; }
.sc-ball.sc-has-sel .sc-ball-dot { display: block; }

/* panel */
.sc-panel {
  pointer-events: auto; position: fixed; top: 12px; left: 12px; width: 400px; height: calc(100vh - 24px);
  max-width: calc(100vw - 24px); max-height: calc(100vh - 24px);
  background: #fff; border: 1px solid rgba(0, 0, 0, .08); border-radius: 20px; overflow: hidden;
  box-shadow: 0 24px 64px rgba(0, 0, 0, .16), 0 2px 8px rgba(0, 0, 0, .06);
  display: flex; flex-direction: column;
}
.sc-panel.sc-resizing { user-select: none; }

.sc-head { display: flex; align-items: center; justify-content: space-between; padding: 12px 12px 10px 16px; background: #fff; flex: none; }
.sc-brand { display: flex; align-items: center; gap: 9px; font-weight: 600; font-size: 14px; letter-spacing: -.15px; color: #0d0d0d; }
.sc-logo {
  width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; flex: none;
  filter: drop-shadow(0 2px 5px rgba(0, 0, 0, .2));
}
.sc-head-actions { display: flex; align-items: center; gap: 2px; }
.sc-head-actions button {
  width: 30px; height: 30px; display: inline-flex; align-items: center; justify-content: center;
  border: none; background: transparent; color: #525252; border-radius: 9px; padding: 0; font-size: 15px;
  transition: background .15s ease, color .15s ease;
}
.sc-head-actions button:hover { background: #f2f2f2; color: #0d0d0d; }

.sc-sessions { display: flex; align-items: center; gap: 2px; padding: 0 10px 10px 12px; background: #fff; border-bottom: 1px solid #f0f0f0; flex: none; }
.sc-conv-wrap { position: relative; flex: 1; min-width: 0; }
.sc-conv-btn {
  display: flex; align-items: center; gap: 4px; width: 100%; max-width: 100%; height: 32px; padding: 0 6px 0 9px;
  border: none; border-radius: 9px; background: transparent; color: #0d0d0d;
  font-family: inherit; font-size: 13px; font-weight: 500; text-align: left;
  transition: background .15s ease;
}
.sc-conv-btn:hover, .sc-conv-btn[aria-expanded="true"] { background: #f3f3f3; }
.sc-conv-btn:focus-visible { outline: none; box-shadow: 0 0 0 2px #d4d4d4; }
.sc-conv-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sc-conv-caret { flex: none; color: #8a8a8a; transition: transform .16s ease; }
.sc-conv-btn[aria-expanded="true"] .sc-conv-caret { transform: rotate(180deg); }
.sc-conv-menu {
  position: absolute; left: 0; top: calc(100% + 6px); z-index: 14; width: max-content; min-width: 220px; max-width: 300px;
  max-height: 240px; overflow-y: auto; padding: 6px; background: #fff;
  border: 1px solid rgba(15, 23, 42, .08); border-radius: 14px;
  box-shadow: 0 14px 36px rgba(0, 0, 0, .16), 0 2px 6px rgba(0, 0, 0, .06);
  animation: sc-menu-in .14s ease;
  scrollbar-width: thin; scrollbar-color: #d4d4d4 transparent;
}
.sc-conv-item {
  display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%;
  padding: 8px 10px; border: none; border-radius: 9px; background: transparent; color: #404040;
  font-family: inherit; font-size: 13px; line-height: 1.35; text-align: left;
  transition: background .12s ease, color .12s ease;
}
.sc-conv-item:hover { background: #f4f4f4; color: #0d0d0d; }
.sc-conv-item.active { background: #f0f0f0; color: #0d0d0d; font-weight: 600; }
.sc-conv-item-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sc-conv-check { flex: none; color: #0d0d0d; }
.sc-conv-empty { padding: 10px 8px; color: #8a8a8a; font-size: 12.5px; text-align: center; }
.sc-sessions > button {
  width: 28px; height: 28px; flex: none; display: inline-flex; align-items: center; justify-content: center;
  border: none; background: transparent; border-radius: 8px; padding: 0; color: #737373;
  transition: background .15s ease, color .15s ease;
}
.sc-sessions > button:hover { background: #f2f2f2; color: #0d0d0d; }
.sc-sessions > button:disabled { opacity: .45; cursor: default; background: transparent; color: #737373; }
.sc-sessions > button.sc-busy svg { animation: sc-spin 1s linear infinite; }
.sc-sessions > button[data-act="del-conv"]:hover { color: #dc2626; }
.sc-ts { border: none; background: #f2f2f2; color: #0d0d0d; border-radius: 6px; font-size: 12px; padding: 0 5px; margin: 0 2px; font-variant-numeric: tabular-nums; }
.sc-ts:hover { background: #e5e5e5; }

.sc-jobs { display: flex; align-items: center; gap: 8px; padding: 8px 16px; background: #fafafa; color: #525252; font-size: 12px; border-bottom: 1px solid #f0f0f0; flex: none; }
.sc-jobs button { margin-left: auto; border: none; background: #0d0d0d; color: #fff; border-radius: 999px; padding: 4px 11px; font-size: 11px; }
.sc-jobs button:hover { background: #333; }

/* messages */
.sc-msgs {
  flex: 1; min-height: 0; overflow-y: auto; padding: 20px 18px 24px; margin-right: 6px; background: #fff;
  display: flex; flex-direction: column; gap: 18px; scrollbar-width: thin; scrollbar-color: #e5e5e5 transparent;
}
.sc-msgs::-webkit-scrollbar { width: 5px; }
.sc-msgs::-webkit-scrollbar-thumb { background: #e5e5e5; border-radius: 3px; }
.sc-msgs::-webkit-scrollbar-thumb:hover { background: #d4d4d4; }
.sc-msg { max-width: 100%; font-size: 14px; line-height: 1.7; word-break: break-word; }
.sc-msg.sc-user {
  align-self: flex-end; max-width: 84%; background: #f4f4f4; color: #0d0d0d;
  border-radius: 18px 18px 4px 18px; padding: 10px 15px;
}
.sc-msg.sc-assistant { align-self: stretch; padding: 0 2px; color: #0d0d0d; }
.sc-user .sc-msg-txt { white-space: pre-wrap; }
.sc-attn { font-size: 12px; color: #737373; margin-bottom: 6px; border-left: 2px solid #d4d4d4; padding-left: 8px; }
.sc-imgs { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.sc-img { max-width: 120px; max-height: 120px; border-radius: 10px; display: block; cursor: zoom-in; transition: opacity .15s ease; }
.sc-img:hover { opacity: .88; }
.sc-empty { color: #8f8f8f; text-align: center; font-size: 14px; padding: 36px 8px; }

.sc-md { overflow-wrap: anywhere; font-size: 14px; line-height: 1.7; }
.sc-md > :first-child { margin-top: 0; }
.sc-md > :last-child { margin-bottom: 0; }
.sc-md p { margin: 0 0 10px; }
.sc-md h1, .sc-md h2, .sc-md h3, .sc-md h4 { font-weight: 600; color: #0d0d0d; margin: 16px 0 8px; line-height: 1.4; }
.sc-md h1 { font-size: 18px; }
.sc-md h2 { font-size: 16px; }
.sc-md h3 { font-size: 15px; }
.sc-md h4 { font-size: 14px; }
.sc-md ul, .sc-md ol { margin: 6px 0 10px; padding-left: 22px; }
.sc-md li { margin: 2px 0; }
.sc-md pre { background: #0d0d0d; color: #f5f5f5; padding: 12px 14px; border-radius: 12px; overflow-x: auto; font-size: 12.5px; line-height: 1.6; margin: 10px 0; }
.sc-md code { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace; font-size: 12.5px; }
.sc-md :not(pre) > code { background: #f2f2f2; border-radius: 5px; padding: 1px 5px; }
.sc-md pre code { background: transparent; padding: 0; color: inherit; }
.sc-md blockquote { margin: 10px 0; padding: 2px 12px; border-left: 3px solid #e5e5e5; color: #525252; }
.sc-md table { border-collapse: collapse; margin: 10px 0; font-size: 13px; display: block; overflow-x: auto; }
.sc-md th, .sc-md td { border: 1px solid #e5e5e5; padding: 6px 10px; text-align: left; }
.sc-md th { background: #fafafa; font-weight: 600; }
.sc-md a { color: #0d0d0d; text-decoration: underline; text-decoration-color: #c4c4c4; text-underline-offset: 2px; }
.sc-md a:hover { text-decoration-color: #0d0d0d; }
.sc-md img { max-width: 100%; border-radius: 10px; }
.sc-md hr { border: none; border-top: 1px solid #ececec; margin: 14px 0; }

/* thinking placeholder */
.sc-thinking { display: flex; align-items: center; gap: 9px; color: #737373; font-size: 13px; padding: 2px 0; }
.sc-thinking-dots { display: inline-flex; align-items: center; gap: 3px; }
.sc-thinking-dots i { width: 4px; height: 4px; border-radius: 50%; background: #a3a3a3; animation: sc-bounce 1.2s infinite ease-in-out; }
.sc-thinking-dots i:nth-child(2) { animation-delay: .15s; }
.sc-thinking-dots i:nth-child(3) { animation-delay: .3s; }
.sc-thinking-text { animation: sc-fade .3s ease; }

/* warnings / errors / guide */
.sc-warn { margin-top: 8px; font-size: 12px; color: #92400e; background: #fffbeb; border: 1px solid #fde68a; border-radius: 10px; padding: 5px 8px 5px 10px; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sc-warn button { flex: none; border: 1px solid #fde68a; background: #fff; color: #92400e; border-radius: 7px; padding: 2px 9px; font-size: 11px; }
.sc-warn button:hover { background: #fef3c7; }
.sc-error { background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c; border-radius: 12px; padding: 9px 10px 9px 12px; font-size: 12.5px; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sc-error button { flex: none; border: 1px solid #fecaca; background: #fff; color: #b91c1c; border-radius: 8px; padding: 3px 10px; font-size: 12px; }
.sc-error button:hover { background: #fee2e2; }
.sc-error-actions { display: inline-flex; gap: 6px; flex: none; }
.sc-guide { background: #fafafa; border: 1px solid #eeeeee; border-radius: 16px; padding: 20px 16px; text-align: center; font-size: 13px; color: #525252; }
.sc-guide button { margin-top: 10px; border: none; background: #0d0d0d; color: #fff; border-radius: 999px; padding: 7px 18px; font-size: 13px; }
.sc-guide button:hover { background: #333; }

/* composer */
.sc-compose { flex: none; border-top: 1px solid #f0f0f0; padding: 10px 12px 8px; background: #fff; }
.sc-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.sc-chips:not(:empty) { margin-bottom: 8px; }
.sc-chip { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; background: #f4f4f4; color: #404040; font-size: 11.5px; border-radius: 999px; padding: 4px 6px 4px 10px; }
.sc-chip span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 220px; }
.sc-chip button { border: none; background: transparent; color: #8a8a8a; padding: 0 3px; font-size: 14px; line-height: 1; border-radius: 50%; }
.sc-chip button:hover { color: #0d0d0d; }
.sc-chip.sc-img-chip { background: transparent; padding: 0; position: relative; }
.sc-chip.sc-img-chip img { width: 46px; height: 46px; object-fit: cover; border-radius: 10px; display: block; border: 1px solid #e5e5e5; cursor: zoom-in; transition: border-color .15s ease, transform .15s ease; }
.sc-chip.sc-img-chip img:hover { border-color: #a3a3a3; transform: scale(1.04); }
.sc-chip.sc-img-chip button { position: absolute; top: -6px; right: -6px; width: 17px; height: 17px; border-radius: 50%; background: #0d0d0d; color: #fff; font-size: 10px; display: flex; align-items: center; justify-content: center; padding: 0; }
.sc-box { border: 1px solid #e5e5e5; border-radius: 22px; padding: 10px 10px 8px 14px; background: #fff; box-shadow: 0 1px 2px rgba(0, 0, 0, .03); transition: border-color .15s ease, box-shadow .15s ease; }
.sc-box:focus-within { border-color: #d4d4d4; box-shadow: 0 2px 12px rgba(0, 0, 0, .06); }
.sc-input { display: block; width: 100%; border: none; border-radius: 0; padding: 0 4px 0 0; font: inherit; font-size: 14px; line-height: 1.6; resize: none; outline: none; max-height: 160px; background: transparent; color: #0d0d0d; }
.sc-input::placeholder { color: #9ca3af; }
.sc-tools { display: flex; align-items: center; gap: 2px; margin-top: 6px; }
.sc-tools button.sc-ibtn { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; border: none; background: transparent; color: #525252; border-radius: 999px; padding: 0; transition: background .15s ease, color .15s ease; }
.sc-tools button.sc-ibtn svg { display: block; }
.sc-tools button.sc-ibtn:hover { background: #f2f2f2; color: #0d0d0d; }
.sc-tools button.sc-active { background: #fee2e2; color: #dc2626; }
.sc-grow { flex: 1; }
.sc-send { width: 32px; height: 32px; flex: none; display: inline-flex; align-items: center; justify-content: center; border: none; border-radius: 999px; background: #0d0d0d; color: #fff; padding: 0; transition: background .15s ease, transform .1s ease; }
.sc-send:hover { background: #333; }
.sc-send:active { transform: scale(.96); }
.sc-send:disabled { opacity: .35; cursor: default; }
.sc-foot { margin-top: 7px; display: flex; align-items: center; justify-content: center; gap: 8px; padding: 0 26px; }
.sc-switch { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; color: #8a8a8a; cursor: pointer; user-select: none; white-space: nowrap; flex: none; }
.sc-switch input { position: absolute; opacity: 0; width: 0; height: 0; }
.sc-switch-track { position: relative; width: 24px; height: 14px; border-radius: 999px; background: #d4d4d4; transition: background .16s ease; display: inline-block; }
.sc-switch-track::after { content: ""; position: absolute; top: 2px; left: 2px; width: 10px; height: 10px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0, 0, 0, .22); transition: transform .16s ease; }
.sc-switch input:checked + .sc-switch-track { background: #0d0d0d; }
.sc-switch input:checked + .sc-switch-track::after { transform: translateX(10px); }
.sc-switch input:focus-visible + .sc-switch-track { outline: 2px solid #a3a3a3; outline-offset: 1px; }

/* resize hot zones — every edge and corner of the panel is draggable */
.sc-rz { position: absolute; z-index: 6; touch-action: none; background: transparent; transition: background .12s ease; }
.sc-rz-n, .sc-rz-s { left: 16px; right: 16px; height: 6px; cursor: ns-resize; }
.sc-rz-n { top: 0; }
.sc-rz-s { bottom: 0; }
.sc-rz-w, .sc-rz-e { top: 16px; bottom: 16px; width: 6px; cursor: ew-resize; }
.sc-rz-w { left: 0; }
.sc-rz-e { right: 0; }
.sc-rz-nw, .sc-rz-ne, .sc-rz-sw, .sc-rz-se { width: 16px; height: 16px; }
.sc-rz-nw { top: 0; left: 0; cursor: nwse-resize; }
.sc-rz-ne { top: 0; right: 0; cursor: nesw-resize; }
.sc-rz-sw { bottom: 0; left: 0; cursor: nesw-resize; }
.sc-rz-se { bottom: 0; right: 0; cursor: nwse-resize; }
.sc-rz:hover { background: rgba(13, 13, 13, .07); }

/* image lightbox */
.sc-lightbox {
  pointer-events: auto; position: fixed; inset: 0; z-index: 30;
  display: flex; align-items: center; justify-content: center;
  padding: 32px; background: rgba(10, 10, 12, .84);
  -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px);
  cursor: zoom-out;
}
.sc-lightbox-img {
  max-width: 100%; max-height: 100%; width: auto; height: auto; object-fit: contain;
  border-radius: 12px; background: #fff; display: block;
  box-shadow: 0 24px 70px rgba(0, 0, 0, .5);
}
.sc-lightbox-close {
  position: absolute; top: 16px; right: 16px; width: 34px; height: 34px; padding: 0;
  display: inline-flex; align-items: center; justify-content: center;
  border: none; border-radius: 50%; background: rgba(255, 255, 255, .16); color: #fff; font-size: 15px;
  transition: background .15s ease;
}
.sc-lightbox-close:hover { background: rgba(255, 255, 255, .3); }

/* toast */
.sc-toast { pointer-events: none; position: fixed; left: 50%; bottom: 26px; transform: translateX(-50%); background: rgba(13, 13, 13, .92); color: #fff; font-size: 12px; border-radius: 999px; padding: 8px 16px; z-index: 20; max-width: 80vw; box-shadow: 0 6px 20px rgba(0, 0, 0, .22); }

@keyframes sc-menu-in { from { opacity: 0; transform: translateY(-4px) scale(.98); } to { opacity: 1; transform: none; } }
@keyframes sc-bounce { 0%, 80%, 100% { transform: translateY(0); opacity: .35; } 40% { transform: translateY(-3px); opacity: 1; } }
@keyframes sc-fade { from { opacity: 0; transform: translateY(2px); } to { opacity: 1; transform: none; } }
@keyframes sc-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  .sc-root * { animation-duration: .01ms !important; transition-duration: .01ms !important; }
}
`;
