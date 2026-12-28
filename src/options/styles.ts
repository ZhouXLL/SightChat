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
.logo { width: 26px; height: 26px; border-radius: 7px; display: block; flex: none; box-shadow: 0 2px 8px rgba(99, 102, 241, .28); }
.tabs { display: flex; gap: 2px; padding: 3px; background: var(--bg); border: 1px solid var(--line); border-radius: 10px; }
.tabs a { padding: 4px 14px; border-radius: 8px; color: var(--muted); font-size: 13px; transition: color .15s ease, background .15s ease; }
.tabs a:hover { color: var(--text); }
.tabs a.active { background: var(--card); color: var(--brand-strong); font-weight: 600; box-shadow: 0 1px 3px rgba(15, 23, 42, .08); }
.grow { flex: 1; }
.ver { color: var(--muted); font-size: 12px; }

/* layout */
.view { max-width: 760px; margin: 0 auto; padding: 24px 24px 80px; }
h1 { font-size: 24px; margin: 0; font-weight: 650; letter-spacing: -.2px; }
h2 { font-size: 15px; margin: 0 0 16px; font-weight: 600; display: flex; align-items: center; gap: 8px; }
.card { background: var(--card); border: 1px solid var(--line); border-radius: var(--radius); padding: 20px 22px; margin-bottom: 16px; box-shadow: var(--shadow); }
.card > h2::before { content: ""; width: 4px; height: 14px; border-radius: 2px; background: linear-gradient(180deg, #6366f1, #8b5cf6); flex: none; }
.grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
@media (max-width: 720px) { .grid-2 { grid-template-columns: 1fr; } }
.checks { gap: 0 24px; }
.checks .check { margin-bottom: 10px; }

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
.hint { color: var(--muted); font-size: 12px; }
.hint.ok { color: var(--ok); }
.hint.err { color: var(--danger); }
.cap { margin: -4px 0 12px; }

/* chips & choices */
.chips { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
.chip { padding: 6px 14px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg); cursor: pointer; font-size: 13px; color: var(--text); transition: border-color .15s ease, background .15s ease, color .15s ease; }
.chip:hover { border-color: var(--brand); color: var(--brand-strong); }
.chip.active { background: var(--brand); border-color: var(--brand); color: #fff; box-shadow: 0 2px 8px rgba(99, 102, 241, .28); }
.check { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; cursor: pointer; }
.radio { display: flex; align-items: center; gap: 8px; cursor: pointer; }

/* advanced options (collapsed by default) */
.adv > summary { cursor: pointer; font-size: 13px; font-weight: 600; color: var(--muted); list-style: none; display: flex; align-items: center; gap: 8px; user-select: none; }
.adv > summary::-webkit-details-marker { display: none; }
.adv > summary::before { content: ""; width: 0; height: 0; border-left: 5px solid currentColor; border-top: 4px solid transparent; border-bottom: 4px solid transparent; transition: transform .15s ease; }
.adv[open] > summary::before { transform: rotate(90deg); }
.adv[open] > summary { color: var(--text); margin-bottom: 16px; }
.adv > summary:hover { color: var(--text); }

/* welcome */
.hero { text-align: center; padding: 18px 0 14px; }
.hero h1 { font-size: 28px; font-weight: 700; letter-spacing: -.5px; background: linear-gradient(135deg, #4f46e5, #8b5cf6); -webkit-background-clip: text; background-clip: text; color: transparent; }
.step { background: var(--card); border: 1px solid var(--line); border-radius: var(--radius); padding: 20px 22px; margin-bottom: 16px; box-shadow: var(--shadow); }
.step h2 { margin-bottom: 14px; }
.step h2 .num { display: inline-flex; width: 24px; height: 24px; align-items: center; justify-content: center; border-radius: 50%; background: linear-gradient(135deg, #6366f1, #8b5cf6); color: #fff; font-size: 12px; font-weight: 600; }
.welcome-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 2px 4px 16px; }
.welcome-foot .check { margin-bottom: 0; color: var(--muted); font-size: 12px; }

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
