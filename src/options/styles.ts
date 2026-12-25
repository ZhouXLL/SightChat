export const OPTIONS_CSS = `
:root {
  --bg: #f6f7fb; --card: #ffffff; --text: #1f2330; --muted: #6b7280; --line: #e5e7eb;
  --brand: #6366f1; --brand-strong: #4f46e5; --danger: #dc2626; --ok: #16a34a;
  --radius: 12px;
}
@media (prefers-color-scheme: dark) {
  :root { --bg: #111318; --card: #1a1d26; --text: #e6e8ef; --muted: #9aa1b2; --line: #2a2f3d; --brand: #818cf8; --brand-strong: #6366f1; }
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: var(--bg); color: var(--text); font: 14px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
a { color: var(--brand); text-decoration: none; }
.topbar { display: flex; align-items: center; gap: 16px; padding: 12px 24px; background: var(--card); border-bottom: 1px solid var(--line); position: sticky; top: 0; z-index: 10; }
.brand { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 16px; }
.logo { width: 22px; height: 22px; border-radius: 7px; background: linear-gradient(135deg, #6366f1, #8b5cf6); display: inline-block; }
.tabs { display: flex; gap: 4px; }
.tabs a { padding: 6px 12px; border-radius: 8px; color: var(--muted); }
.tabs a.active { background: var(--brand); color: #fff; }
.grow { flex: 1; }
.ver { color: var(--muted); font-size: 12px; }
.view { max-width: 920px; margin: 0 auto; padding: 24px; }
.page-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px; gap: 12px; flex-wrap: wrap; }
h1 { font-size: 20px; margin: 0 0 4px; font-weight: 600; }
h2 { font-size: 15px; margin: 0 0 12px; font-weight: 600; display: flex; align-items: center; gap: 8px; }
.card { background: var(--card); border: 1px solid var(--line); border-radius: var(--radius); padding: 18px; margin-bottom: 16px; }
.grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
@media (max-width: 720px) { .grid-2 { grid-template-columns: 1fr; } }
label { display: block; margin-bottom: 10px; font-size: 13px; color: var(--text); }
label > span.lbl { display: block; margin-bottom: 4px; color: var(--muted); font-size: 12px; }
input[type=text], input[type=password], input[type=number], input[type=url], select, textarea {
  width: 100%; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); color: var(--text); font: inherit; outline: none;
}
textarea { resize: vertical; min-height: 70px; }
input:focus, select:focus, textarea:focus { border-color: var(--brand); }
.row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.gap { height: 12px; }
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 8px 14px; border-radius: 8px; border: 1px solid var(--line); background: var(--card); color: var(--text); cursor: pointer; font: inherit; }
.btn:hover { border-color: var(--brand); }
.btn.primary { background: var(--brand); border-color: var(--brand); color: #fff; }
.btn.primary:hover { background: var(--brand-strong); }
.btn.danger { color: var(--danger); border-color: var(--danger); }
.btn.ghost { background: transparent; }
.btn.small { padding: 4px 10px; font-size: 12px; }
.btn:disabled { opacity: 0.55; cursor: not-allowed; }
.file-btn { position: relative; overflow: hidden; }
.hint { color: var(--muted); font-size: 12px; }
.hint.ok { color: var(--ok); }
.hint.err { color: var(--danger); }
.chips { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
.chip { padding: 6px 12px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg); cursor: pointer; font-size: 13px; color: var(--text); }
.chip.active { background: var(--brand); border-color: var(--brand); color: #fff; }
.badge { display: inline-block; font-size: 11px; padding: 0 6px; border-radius: 999px; background: var(--bg); border: 1px solid var(--line); color: var(--muted); font-weight: 400; }
.check { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.check input { width: auto; margin: 0; }
.radio { display: flex; align-items: center; gap: 8px; }
.radio input { width: auto; margin: 0; }
select { max-width: 320px; }
.mem-list { list-style: none; padding: 0; margin: 12px 0 0; }
.mem-item { border: 1px solid var(--line); border-radius: 10px; padding: 10px 12px; margin-bottom: 8px; background: var(--bg); }
.mem-item .top { display: flex; gap: 8px; align-items: flex-start; justify-content: space-between; }
.mem-item .txt { font-size: 13px; word-break: break-word; }
.mem-item .meta { margin-top: 6px; color: var(--muted); font-size: 12px; display: flex; flex-wrap: wrap; gap: 6px; }
.tag { padding: 0 6px; border-radius: 6px; background: var(--card); border: 1px solid var(--line); }
.kv { display: grid; grid-template-columns: 120px 1fr; gap: 4px 12px; font-size: 13px; }
.kv dt { color: var(--muted); margin: 0; }
.kv dd { margin: 0; word-break: break-word; }
.empty { color: var(--muted); padding: 14px 0; text-align: center; font-size: 13px; }
.toast { position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%) translateY(10px); background: #1f2330; color: #fff; padding: 8px 16px; border-radius: 8px; font-size: 13px; opacity: 0; pointer-events: none; transition: all .18s ease; z-index: 99; }
.toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }
.toast.error { background: var(--danger); }
.toast.ok { background: var(--ok); }
.step { background: var(--card); border: 1px solid var(--line); border-radius: var(--radius); padding: 18px; margin-bottom: 16px; }
.step h2 .num { display: inline-flex; width: 22px; height: 22px; align-items: center; justify-content: center; border-radius: 50%; background: var(--brand); color: #fff; font-size: 12px; }
.hero { text-align: center; padding: 18px 0 6px; }
.hero h1 { font-size: 24px; }
.notice { background: var(--bg); border: 1px dashed var(--line); border-radius: 10px; padding: 10px 12px; font-size: 12px; color: var(--muted); }
ul.plain { margin: 6px 0 0; padding-left: 18px; font-size: 13px; }
ul.plain li { margin-bottom: 4px; }
`;
