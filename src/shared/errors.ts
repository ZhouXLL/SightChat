export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function errorInfo(err: unknown): { code: string; message: string } {
  if (err instanceof ApiError) return { code: err.code, message: err.message };
  if (err instanceof DOMException && err.name === 'AbortError') return { code: 'aborted', message: '已取消' };
  if (err instanceof DOMException && err.name === 'TimeoutError')
    return { code: 'timeout', message: '请求超时' };
  const msg = err instanceof Error ? err.message : String(err);
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) {
    return { code: 'network', message: '网络请求失败：请检查接口地址、网络连接，或该接口是否允许跨域访问' };
  }
  return { code: 'unknown', message: msg || '未知错误' };
}
