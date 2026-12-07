import type { SearchResult } from './types';

/** The search page and player consume the same per-site SSE protocol. */
export function streamPlaySources(
  url: string,
  onBatch: (results: SearchResult[]) => void,
  signal: AbortSignal
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException('搜索已取消', 'AbortError'));
    const stream = new EventSource(url);
    const close = () => {
      stream.close();
      signal.removeEventListener('abort', abort);
    };
    const abort = () => {
      close();
      reject(new DOMException('搜索已取消', 'AbortError'));
    };
    signal.addEventListener('abort', abort, { once: true });
    stream.onerror = () => {
      close();
      reject(new Error('流式搜索连接中断'));
    };
    stream.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data);
        if (payload.type === 'source_result' && Array.isArray(payload.results)) {
          onBatch(payload.results);
        } else if (payload.type === 'complete') {
          close();
          resolve();
        }
      } catch (error) {
        close();
        reject(error);
      }
    };
  });
}
