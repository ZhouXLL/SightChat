import type { RpcMethod, RpcRequestMap, RpcResponse, RpcResultMap } from '../shared/protocol';

const ESC_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ESC_MAP[ch] ?? ch);
}

export function el(html: string): HTMLElement {
  const tpl = document.createElement('template');
  tpl.innerHTML = html.trim();
  return tpl.content.firstElementChild as HTMLElement;
}

let toastTimer = 0;

export function toast(message: string, kind: 'info' | 'ok' | 'error' = 'info'): void {
  let host = document.getElementById('sc-toast');
  if (!host) {
    host = el('<div id="sc-toast" class="toast"></div>');
    document.body.appendChild(host);
  }
  host.textContent = message;
  host.className = `toast show ${kind}`;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    if (host) host.className = 'toast';
  }, 3200);
}

export async function callRpc<K extends RpcMethod>(rpc: K, args: RpcRequestMap[K]): Promise<RpcResultMap[K]> {
  let res: RpcResponse<RpcResultMap[K]> | undefined;
  try {
    res = (await chrome.runtime.sendMessage({ rpc, args })) as RpcResponse<RpcResultMap[K]> | undefined;
  } catch (err) {
    throw new Error(err instanceof Error ? err.message : '无法连接后台 service worker', { cause: err });
  }
  if (!res) throw new Error('后台没有响应，请重试');
  if (!res.ok) throw new Error(res.error.message || res.error.code);
  return res.data as RpcResultMap[K];
}

export function downloadFile(filename: string, text: string, mime = 'application/json'): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function fmtTime(ts: number): string {
  if (!ts) return '—';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
