/**
 * Styles that live inside the Shadow DOM. Everything is prefixed with `sc-`
 * and scoped by the shadow root, so page CSS cannot leak in and ours cannot
 * leak out. Inherited properties (font/color) are reset on `.sc-root`.
 */
export const PANEL_CSS = `
:host { all: initial; }
.sc-root, .sc-root * { box-sizing: border-box; }
.sc-root {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 14px; line-height: 1.55; color: #1f2330; text-align: left; direction: ltr;
}
.sc-root button { font: inherit; cursor: pointer; }
.sc-root [hidden] { display: none !important; }
.sc-hidden { display: none !important; }

/* floating orb — draggable; docks and half-hides only at the left/right edge */
.sc-ball {
  pointer-events: auto; position: fixed; right: 12px; top: 50%; width: 48px; height: 48px; margin-top: -24px;
  border: none; border-radius: 50%; padding: 0;
  background: linear-gradient(135deg, #6366f1, #8b5cf6); color: #fff;
  display: flex; align-items: center; justify-content: center;
  box-shadow: 0 4px 16px rgba(79, 70, 229, .38), 0 0 0 3px rgba(255, 255, 255, .85);
  transition: transform .18s ease, box-shadow .16s ease, background .2s ease, border-radius .18s ease;
  cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none; will-change: transform;
}
.sc-ball:hover { box-shadow: 0 6px 20px rgba(79, 70, 229, .5), 0 0 0 3px rgba(255, 255, 255, .95); }
.sc-ball:active { cursor: grabbing; }
.sc-ball.sc-dock-left { border-radius: 0 24px 24px 0; }
.sc-ball.sc-dock-right { border-radius: 24px 0 0 24px; }
.sc-ball.sc-dock-left.sc-peek { transform: translateX(-36px); }
.sc-ball.sc-dock-right.sc-peek { transform: translateX(36px); }
.sc-ball.sc-dragging { transition: none; transform: scale(1.06); cursor: grabbing; }
.sc-ball.sc-off { background: linear-gradient(135deg, #9ca3af, #6b7280); box-shadow: 0 4px 14px rgba(55, 65, 81, .32), 0 0 0 3px rgba(255, 255, 255, .85); }
.sc-ball-dot { position: absolute; left: 4px; top: 4px; width: 10px; height: 10px; border-radius: 50%; background: #fbbf24; border: 2px solid #fff; display: none; }
.sc-ball.sc-has-sel .sc-ball-dot { display: block; }

/* panel */
.sc-panel {
  pointer-events: auto; position: fixed; top: 12px; right: 12px; bottom: 12px; width: 400px; max-width: calc(100vw - 24px);
  background: #fff; border: 1px solid #e5e7eb; border-radius: 16px; overflow: hidden;
  box-shadow: 0 12px 48px rgba(15, 23, 42, .22); display: flex; flex-direction: column;
}
.sc-head { display: flex; align-items: center; justify-content: space-between; padding: 10px 12px; border-bottom: 1px solid #eef0f4; background: #fff; }
.sc-brand { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 14px; color: #1f2330; }
.sc-logo { width: 20px; height: 20px; border-radius: 6px; background: linear-gradient(135deg, #6366f1, #8b5cf6); display: inline-block; }
.sc-head-actions { display: flex; gap: 4px; }
.sc-head-actions button { border: none; background: transparent; color: #6b7280; padding: 4px 8px; border-radius: 6px; font-size: 12px; }
.sc-head-actions button:hover { background: #f3f4f6; color: #1f2330; }

.sc-sessions { display: flex; gap: 4px; padding: 8px 12px; border-bottom: 1px solid #eef0f4; background: #fafbfc; align-items: center; }
.sc-conv { flex: 1; min-width: 0; height: 28px; border: 1px solid #e5e7eb; border-radius: 6px; background: #fff; font-size: 12px; padding: 0 6px; color: #1f2330; }
.sc-sessions button { border: 1px solid #e5e7eb; background: #fff; border-radius: 6px; padding: 3px 8px; font-size: 12px; color: #374151; white-space: nowrap; }
.sc-sessions button:hover { border-color: #6366f1; color: #4f46e5; }

.sc-jobs { display: flex; align-items: center; gap: 8px; padding: 6px 12px; background: #eef2ff; color: #3730a3; font-size: 12px; border-bottom: 1px solid #e0e7ff; }
.sc-jobs button { margin-left: auto; border: 1px solid #c7d2fe; background: #fff; color: #4338ca; border-radius: 6px; padding: 2px 8px; font-size: 12px; }

/* messages */
.sc-msgs { flex: 1; overflow-y: auto; padding: 12px; background: #f7f8fb; display: flex; flex-direction: column; gap: 10px; }
.sc-msg { max-width: 92%; border-radius: 12px; padding: 8px 12px; font-size: 13px; word-break: break-word; }
.sc-msg.sc-user { align-self: flex-end; background: #6366f1; color: #fff; border-bottom-right-radius: 4px; }
.sc-msg.sc-assistant { align-self: flex-start; background: #fff; border: 1px solid #e5e7eb; border-bottom-left-radius: 4px; width: 100%; }
.sc-user .sc-msg-txt { white-space: pre-wrap; }
.sc-msg-time { font-size: 11px; opacity: .65; margin-top: 2px; }
.sc-imgs { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
.sc-img { max-width: 96px; max-height: 96px; border-radius: 6px; display: block; }
.sc-md { overflow-wrap: anywhere; }
.sc-md p { margin: 0 0 6px; }
.sc-md p:last-child { margin-bottom: 0; }
.sc-md pre { background: #0f172a; color: #e2e8f0; padding: 8px 10px; border-radius: 8px; overflow-x: auto; font-size: 12px; margin: 6px 0; }
.sc-md code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; background: #f1f3f7; border-radius: 4px; padding: 1px 4px; }
.sc-md pre code { background: transparent; padding: 0; color: inherit; }
.sc-md ul, .sc-md ol { margin: 4px 0 6px; padding-left: 20px; }
.sc-md blockquote { margin: 6px 0; padding: 2px 10px; border-left: 3px solid #c7d2fe; color: #4b5563; }
.sc-md table { border-collapse: collapse; margin: 6px 0; font-size: 12px; }
.sc-md th, .sc-md td { border: 1px solid #e5e7eb; padding: 3px 8px; }
.sc-md a { color: #4f46e5; text-decoration: underline; }
.sc-md h1, .sc-md h2, .sc-md h3, .sc-md h4 { font-size: 14px; margin: 8px 0 4px; }
.sc-md img { max-width: 100%; }
.sc-reason { margin-bottom: 6px; font-size: 12px; color: #6b7280; }
.sc-reason summary { cursor: pointer; }
.sc-think { white-space: pre-wrap; margin-top: 4px; color: #6b7280; }
.sc-meta { margin-top: 6px; font-size: 11px; color: #9ca3af; border-top: 1px dashed #e5e7eb; padding-top: 4px; }
.sc-warn { margin-top: 6px; font-size: 11px; color: #b45309; background: #fffbeb; border: 1px solid #fde68a; border-radius: 6px; padding: 2px 6px; }
.sc-typing { color: #9ca3af; }
.sc-attn { font-size: 11px; color: #9ca3af; }
.sc-guide { background: #fff; border: 1px dashed #c7d2fe; border-radius: 10px; padding: 14px; text-align: center; font-size: 13px; color: #374151; }
.sc-guide button { margin-top: 8px; border: none; background: #6366f1; color: #fff; border-radius: 8px; padding: 6px 14px; font-size: 13px; }
.sc-error { background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c; border-radius: 10px; padding: 8px 10px; font-size: 12px; }
.sc-empty { color: #9ca3af; text-align: center; font-size: 12px; padding: 18px 8px; }

/* composer */
.sc-compose { border-top: 1px solid #eef0f4; padding: 8px 10px 6px; background: #fff; }
.sc-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.sc-chips:not(:empty) { margin-bottom: 6px; }
.sc-chip { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; background: #eef2ff; color: #3730a3; font-size: 11px; border-radius: 6px; padding: 2px 4px 2px 8px; }
.sc-chip span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 220px; }
.sc-chip button { border: none; background: transparent; color: #6366f1; padding: 0 2px; font-size: 13px; line-height: 1; }
.sc-chip.sc-img-chip { background: transparent; padding: 0; position: relative; }
.sc-chip.sc-img-chip img { width: 44px; height: 44px; object-fit: cover; border-radius: 6px; display: block; border: 1px solid #e5e7eb; }
.sc-chip.sc-img-chip button { position: absolute; top: -6px; right: -6px; width: 16px; height: 16px; border-radius: 50%; background: #1f2330; color: #fff; font-size: 10px; display: flex; align-items: center; justify-content: center; }
.sc-input { width: 100%; border: 1px solid #e5e7eb; border-radius: 10px; padding: 8px 10px; font: inherit; font-size: 13px; resize: none; outline: none; max-height: 150px; background: #fff; color: #1f2330; }
.sc-input:focus { border-color: #6366f1; }
.sc-tools { display: flex; align-items: center; gap: 6px; margin-top: 6px; }
.sc-tools button { border: 1px solid #e5e7eb; background: #fff; color: #374151; border-radius: 8px; padding: 4px 10px; font-size: 12px; }
.sc-tools button:hover { border-color: #6366f1; color: #4f46e5; }
.sc-tools button.sc-active { background: #fee2e2; border-color: #fca5a5; color: #b91c1c; }
.sc-primary { background: #6366f1 !important; border-color: #6366f1 !important; color: #fff !important; }
.sc-primary:hover { background: #4f46e5 !important; }
.sc-grow { flex: 1; }
.sc-foot { margin-top: 4px; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sc-hint { font-size: 11px; color: #9ca3af; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* footer switch: 划词自动弹出 */
.sc-switch { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; color: #4b5563; cursor: pointer; user-select: none; white-space: nowrap; flex: none; }
.sc-switch input { position: absolute; opacity: 0; width: 0; height: 0; }
.sc-switch-track { position: relative; width: 26px; height: 15px; border-radius: 8px; background: #d1d5db; transition: background .16s ease; display: inline-block; }
.sc-switch-track::after { content: ""; position: absolute; top: 2px; left: 2px; width: 11px; height: 11px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.25); transition: transform .16s ease; }
.sc-switch input:checked + .sc-switch-track { background: #6366f1; }
.sc-switch input:checked + .sc-switch-track::after { transform: translateX(11px); }
.sc-switch input:focus-visible + .sc-switch-track { outline: 2px solid #a5b4fc; outline-offset: 1px; }

/* modal */
.sc-modal { pointer-events: auto; position: fixed; inset: 0; background: rgba(15, 23, 42, .45); display: flex; align-items: center; justify-content: center; z-index: 10; }
.sc-modal-box { width: 340px; max-width: calc(100vw - 48px); background: #fff; border-radius: 14px; padding: 16px; box-shadow: 0 16px 48px rgba(15,23,42,.3); }
.sc-modal-title { font-weight: 600; font-size: 15px; margin-bottom: 8px; color: #1f2330; }
.sc-modal-body { font-size: 13px; color: #4b5563; white-space: pre-wrap; }
.sc-modal-check { display: flex; align-items: center; gap: 6px; margin-top: 12px; font-size: 12px; color: #4b5563; }
.sc-modal-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
.sc-modal-actions button { border: 1px solid #e5e7eb; background: #fff; border-radius: 8px; padding: 6px 12px; font-size: 13px; color: #374151; }
.sc-danger { color: #b91c1c !important; border-color: #fca5a5 !important; }

/* toast */
.sc-toast { pointer-events: none; position: fixed; left: 50%; bottom: 32px; transform: translateX(-50%); background: rgba(31, 35, 48, .92); color: #fff; font-size: 12px; border-radius: 8px; padding: 6px 14px; z-index: 20; max-width: 80vw; }
`;
