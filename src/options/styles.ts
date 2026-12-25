export const OPTIONS_CSS = `
:root {
  --bg: #f4f5fa; --card: #ffffff; --text: #1b1f2e; --muted: #6b7280; --line: #e6e8f0;
  --brand: #6366f1; --brand-strong: #4f46e5; --brand-soft: #eef2ff; --danger: #dc2626; --ok: #16a34a;
  --radius: 14px;
  --shadow: 0 1px 2px rgba(15, 23, 42, .04), 0 8px 24px rgba(15, 23, 42, .05);
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0f1117; --card: #171a22; --text: #e6e8ef; --muted: #98a0b3; --line: #262b38;
    --brand: #818cf8; --brand-strong: #6366f1; --brand-soft: #1e2133;
    --shadow: 0 1px 2px rgba(0, 0, 0, .3);
  }
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: var(--bg); color: var(--text); font: 14px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI Variable Text", "Segoe UI", "Helvetica Neue", Helvetica, "PingFang SC", "Noto Sans SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Microsoft YaHei", Arial, sans-serif; -webkit-font-smoothing: antialiased; }
a { color: var(--brand); text-decoration: none; }

/* top bar */
.topbar { display: flex; align-items: center; gap: 18px; padding: 12px 28px; background: color-mix(in srgb, var(--card) 88%, transparent); backdrop-filter: blur(12px); border-bottom: 1px solid var(--line); position: sticky; top: 0; z-index: 10; }
.brand { display: flex; align-items: center; gap: 9px; font-weight: 650; font-size: 16px; letter-spacing: .2px; }
.logo { width: 24px; height: 24px; border-radius: 8px; background: linear-gradient(135deg, #6366f1, #8b5cf6); box-shadow: 0 2px 8px rgba(99, 102, 241, .35); display: inline-block; }
.tabs { display: flex; gap: 2px; padding: 3px; background: var(--bg); border: 1px solid var(--line); border-radius: 10px; }
.tabs a { padding: 4px 14px; border-radius: 8px; color: var(--muted); font-size: 13px; transition: color .15s ease, background .15s ease; }
.tabs a:hover { color: var(--text); }
.tabs a.active { background: var(--card); color: var(--brand-strong); font-weight: 600; box-shadow: 0 1px 3px rgba(15, 23, 42, .08); }
.grow { flex: 1; }
.ver { color: var(--muted); font-size: 12px; }

/* layout */
.view { max-width: 880px; margin: 0 auto; padding: 28px 24px 80px; }
.page-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 20px; gap: 12px; flex-wrap: wrap; }
.page-head .row { flex-wrap: nowrap; }
.page-head select { width: auto; min-width: 180px; max-width: 280px; }
h1 { font-size: 24px; margin: 0; font-weight: 650; letter-spacing: -.2px; }
h2 { font-size: 15px; margin: 0 0 16px; font-weight: 600; display: flex; align-items: center; gap: 8px; }
.card { background: var(--card); border: 1px solid var(--line); border-radius: var(--radius); padding: 20px 22px; margin-bottom: 18px; box-shadow: var(--shadow); }
.card > h2::before { content: ""; width: 4px; height: 14px; border-radius: 2px; background: linear-gradient(180deg, #6366f1, #8b5cf6); flex: none; }
.grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
.grid-2 .card { margin-bottom: 0; }
.grid-2 + .card { margin-top: 18px; }
@media (max-width: 720px) { .grid-2 { grid-template-columns: 1fr; } }

/* form */
label { display: block; margin-bottom: 12px; font-size: 13px; color: var(--text); }
label > span.lbl { display: block; margin-bottom: 5px; color: var(--muted); font-size: 12px; font-weight: 500; }
input[type=text], input[type=password], input[type=number], input[type=url], input[type=search], select, textarea {
  width: 100%; padding: 9px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--bg); color: var(--text); font: inherit; outline: none;
  transition: border-color .15s ease, box-shadow .15s ease, background .15s ease;
}
input:hover, select:hover, textarea:hover { border-color: color-mix(in srgb, var(--brand) 35%, var(--line)); }
input:focus, select:focus, textarea:focus { border-color: var(--brand); background: var(--card); box-shadow: 0 0 0 3px color-mix(in srgb, var(--brand) 16%, transparent); }
textarea { resize: vertical; min-height: 76px; }
input[type=checkbox], input[type=radio] { accent-color: var(--brand); width: auto; margin: 0; }
select { max-width: 340px; }
.row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.gap { height: 12px; }

/* buttons */
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 8px 16px; border-radius: 10px; border: 1px solid var(--line); background: var(--card); color: var(--text); cursor: pointer; font: inherit; font-size: 13px; transition: border-color .15s ease, background .15s ease, color .15s ease, box-shadow .15s ease; }
.btn:hover { border-color: var(--brand); color: var(--brand-strong); }
.btn.primary { background: var(--brand); border-color: var(--brand); color: #fff; font-weight: 600; box-shadow: 0 2px 10px rgba(99, 102, 241, .28); }
.btn.primary:hover { background: var(--brand-strong); border-color: var(--brand-strong); color: #fff; }
.btn.danger { color: var(--danger); border-color: color-mix(in srgb, var(--danger) 40%, var(--line)); }
.btn.danger:hover { background: color-mix(in srgb, var(--danger) 8%, transparent); border-color: var(--danger); color: var(--danger); }
.btn.ghost { background: transparent; }
.btn.small { padding: 5px 12px; font-size: 12px; border-radius: 8px; }
.btn:disabled { opacity: .5; cursor: not-allowed; }
.file-btn { position: relative; overflow: hidden; }
.hint { color: var(--muted); font-size: 12px; }
.hint.ok { color: var(--ok); }
.hint.err { color: var(--danger); }

/* chips */
.chips { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
.chip { padding: 6px 14px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg); cursor: pointer; font-size: 13px; color: var(--text); transition: border-color .15s ease, background .15s ease, color .15s ease; }
.chip:hover { border-color: var(--brand); color: var(--brand-strong); }
.chip.active { background: var(--brand); border-color: var(--brand); color: #fff; box-shadow: 0 2px 8px rgba(99, 102, 241, .28); }
.badge { display: inline-block; font-size: 11px; padding: 1px 8px; border-radius: 999px; background: var(--brand-soft); color: var(--brand-strong); font-weight: 500; }
.check { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; cursor: pointer; }
.radio { display: flex; align-items: center; gap: 8px; cursor: pointer; }

/* memory view */
.mem-list { list-style: none; padding: 0; margin: 12px 0 0; }
.mem-item { border: 1px solid var(--line); border-radius: 12px; padding: 11px 14px; margin-bottom: 8px; background: var(--bg); transition: border-color .15s ease, box-shadow .15s ease; }
.mem-item:hover { border-color: color-mix(in srgb, var(--brand) 35%, var(--line)); box-shadow: 0 2px 10px rgba(15, 23, 42, .05); }
.mem-item .top { display: flex; gap: 10px; align-items: flex-start; justify-content: space-between; }
.mem-item .txt { font-size: 13px; word-break: break-word; }
.mem-item .meta { margin-top: 7px; color: var(--muted); font-size: 12px; display: flex; flex-wrap: wrap; gap: 8px; }
.tag { padding: 0 7px; border-radius: 6px; background: var(--card); border: 1px solid var(--line); color: var(--brand-strong); }
.kv { display: grid; grid-template-columns: 110px 1fr; gap: 6px 14px; font-size: 13px; margin: 0; }
.kv dt { color: var(--muted); margin: 0; }
.kv dd { margin: 0; word-break: break-word; }
.empty { color: var(--muted); padding: 18px 0; text-align: center; font-size: 13px; }

/* welcome */
.hero { text-align: center; padding: 22px 0 16px; }
.hero h1 { font-size: 30px; font-weight: 700; letter-spacing: -.5px; background: linear-gradient(135deg, #4f46e5, #8b5cf6); -webkit-background-clip: text; background-clip: text; color: transparent; }
.step { background: var(--card); border: 1px solid var(--line); border-radius: var(--radius); padding: 20px 22px; margin-bottom: 18px; box-shadow: var(--shadow); }
.step h2 { margin-bottom: 14px; }
.step h2 .num { display: inline-flex; width: 24px; height: 24px; align-items: center; justify-content: center; border-radius: 50%; background: linear-gradient(135deg, #6366f1, #8b5cf6); color: #fff; font-size: 12px; font-weight: 600; }
.plain-list { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 8px; font-size: 13px; }
.plain-list li { padding-left: 16px; position: relative; color: var(--text); }
.plain-list li::before { content: ""; position: absolute; left: 2px; top: 8px; width: 6px; height: 6px; border-radius: 50%; background: var(--brand); }

/* misc */
.savebar { position: sticky; bottom: 16px; display: flex; justify-content: flex-end; padding: 12px 0 4px; background: linear-gradient(transparent, var(--bg) 55%); }
.grant-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 14px; margin-bottom: 16px; border-radius: 12px; font-size: 13px; background: color-mix(in srgb, #f59e0b 14%, var(--card)); border: 1px solid color-mix(in srgb, #f59e0b 40%, var(--line)); color: var(--text); }
.grant-bar[hidden] { display: none; }
.mismatch { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: -4px 0 12px; padding: 8px 12px; border-radius: 10px; font-size: 12px; background: color-mix(in srgb, #f59e0b 14%, var(--card)); border: 1px solid color-mix(in srgb, #f59e0b 40%, var(--line)); color: var(--text); }
.mismatch[hidden] { display: none; }
.toast { position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%) translateY(10px); background: #111827; color: #fff; padding: 9px 18px; border-radius: 999px; font-size: 13px; opacity: 0; pointer-events: none; transition: all .18s ease; z-index: 99; box-shadow: 0 8px 24px rgba(15, 23, 42, .25); }
.toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }
.toast.error { background: var(--danger); }
.toast.ok { background: #111827; }
`;
