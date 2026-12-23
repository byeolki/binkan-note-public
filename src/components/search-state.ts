/*
 * The question search's states, kept apart from the DOM so each one is unit tested: which state
 * block shows for a phase and a query, and the index request with its timeout. Browser-safe: no
 * build-time imports.
 */

/** Until the index answers, the search reads as loading; after this it says it is slow. */
export const SLOW_AFTER_MS = 3000;
/** A request still pending after this is given up and shown as failed, with a retry. */
export const INDEX_TIMEOUT_MS = 8000;

export type SearchPhase = 'idle' | 'loading' | 'slow' | 'failed' | 'ready';

export type SearchBlock = 'none' | 'loading' | 'slow' | 'failed' | 'results' | 'empty';

/** The one state block a query shows; nothing while the box is empty. */
export function visibleBlock(phase: SearchPhase, query: string, hits: number): SearchBlock {
  if (query.trim() === '') return 'none';
  switch (phase) {
    case 'idle':
    case 'loading':
      return 'loading';
    case 'slow':
      return 'slow';
    case 'failed':
      return 'failed';
    case 'ready':
      return hits > 0 ? 'results' : 'empty';
  }
}

export class IndexRequestError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'IndexRequestError';
  }
}

type FetchLike = (input: string, init: { signal: AbortSignal }) => Promise<Response>;

const browserFetch: FetchLike = (input, init) => fetch(input, init);

/**
 * Fetches the search index as JSON, aborting after `timeoutMs`. Any HTTP error, abort or invalid
 * body rejects with `IndexRequestError`, so the caller has one failure to show.
 */
export async function fetchIndexJson(
  path: string,
  options: { timeoutMs?: number; fetcher?: FetchLike } = {},
): Promise<unknown> {
  const { timeoutMs = INDEX_TIMEOUT_MS, fetcher = browserFetch } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);
  try {
    const response = await fetcher(path, { signal: controller.signal });
    if (!response.ok) throw new IndexRequestError(`search index: HTTP ${String(response.status)}`);
    return (await response.json()) as unknown;
  } catch (error) {
    if (error instanceof IndexRequestError) throw error;
    const reason = controller.signal.aborted ? 'timed out' : 'request failed';
    throw new IndexRequestError(`search index: ${reason}`, { cause: error });
  } finally {
    clearTimeout(timer);
  }
}
