/**
 * `/about` sentences that quote code values. They are built from the imported constants, so a
 * changed limit changes the page with it.
 */
import {
  HOST_DELAY_MS,
  PAGE_CACHE_DAYS,
  PAGE_MAX_BYTES,
  PAGE_RETRY_DAYS,
  PAGE_TIMEOUT_MS,
} from '../pipeline/pagecheck.ts';

const MS_PER_SECOND = 1000;
const BYTES_PER_MB = 1024 * 1024;

/**
 * "사이트마다 3초 간격을 두고, 10초 안에 2MB까지 HTML만 읽습니다. 결과는 28일 동안 다시 확인하지
 * 않고 씁니다. 시간 초과나 오류는 2일 뒤 다시 시도합니다."
 */
export function pageCheckFetchLine(): string {
  const delay = HOST_DELAY_MS / MS_PER_SECOND;
  const timeout = PAGE_TIMEOUT_MS / MS_PER_SECOND;
  const size = PAGE_MAX_BYTES / BYTES_PER_MB;
  return `사이트마다 ${String(delay)}초 간격을 두고, ${String(timeout)}초 안에 ${String(size)}MB까지 HTML만 읽습니다. 결과는 ${String(PAGE_CACHE_DAYS)}일 동안 다시 확인하지 않고 씁니다. 시간 초과나 오류는 ${String(PAGE_RETRY_DAYS)}일 뒤 다시 시도합니다.`;
}

/**
 * The words rule 7 looks for in a page title or address, as the actionability rules match them
 * (case-insensitive; the Latin words only as whole words).
 */
export const RANKING_WORDS_SHOWN = [
  '순위',
  '비교',
  '추천',
  '랭킹',
  '베스트',
  'TOP',
  'ranking',
  'best',
] as const;
