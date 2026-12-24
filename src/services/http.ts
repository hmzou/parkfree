/** Reads JSON, giving up after `timeoutMs`: on a weak signal `fetch` alone can wait for minutes. */
export async function fetchJson(url: string, timeoutMs: number, cancelled?: AbortSignal): Promise<unknown> {
  const controller = new AbortController();
  const stop = () => controller.abort();
  const timer = setTimeout(stop, timeoutMs);
  cancelled?.addEventListener('abort', stop);
  try {
    const response = await fetch(url, { signal: controller.signal });
    // Without the query, which can hold a token
    if (!response.ok) throw new Error(`${url.split('?')[0]} answered ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
    cancelled?.removeEventListener('abort', stop);
  }
}
