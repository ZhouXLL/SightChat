/** Format seconds as `MM:SS` (or `HH:MM:SS` past one hour). */
export function formatTimestamp(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  const pad = (n: number): string => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(ss)}` : `${pad(m)}:${pad(ss)}`;
}

/** Parse `MM:SS` or `HH:MM:SS` (also accepts `[MM:SS]` and decimal seconds). */
export function parseTimestamp(value: string): number | null {
  const m = /^\[?(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.(\d+))?\]?$/.exec(value.trim());
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  const c = m[3] === undefined ? null : Number(m[3]);
  if (b >= 60 || (c !== null && c >= 60)) return null;
  const sec = c !== null ? a * 3600 + b * 60 + c : a * 60 + b;
  return m[4] ? sec + Number(`0.${m[4]}`) : sec;
}
