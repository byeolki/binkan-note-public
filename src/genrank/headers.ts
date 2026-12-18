/** Reads the GenRank API response headers the client acts on. */

const MS_PER_SECOND = 1000;

/** A finite number from a header, or null when the header is absent or not numeric. */
export function readNumberHeader(headers: Headers, name: string): number | null {
  const raw = headers.get(name)?.trim();
  if (raw === undefined || raw === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

/**
 * `Retry-After` in milliseconds. The API sends whole seconds; anything else (an HTTP date, a
 * negative or garbled value) gives null so the caller falls back to its default wait instead of
 * retrying at once.
 */
export function readRetryAfterMs(headers: Headers): number | null {
  const seconds = readNumberHeader(headers, 'Retry-After');
  if (seconds === null || seconds < 0) return null;
  return seconds * MS_PER_SECOND;
}

export interface QuotaHeaders {
  quotaRemaining: number | null;
  quotaMonthRemaining: number | null;
  rateLimitLimit: number | null;
}

export function readQuotaHeaders(headers: Headers): QuotaHeaders {
  return {
    quotaRemaining: readNumberHeader(headers, 'X-Quota-Remaining'),
    quotaMonthRemaining: readNumberHeader(headers, 'X-Quota-Month-Remaining'),
    rateLimitLimit: readNumberHeader(headers, 'X-RateLimit-Limit'),
  };
}
