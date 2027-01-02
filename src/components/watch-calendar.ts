/*
 * The calendar file offered after a watch press: one all-day event on the day the site shows the
 * next edition, built in the browser as iCalendar text (RFC 5545), so adding it makes no request.
 * Browser-safe: no build-time imports.
 */

/** Product id of the files this site writes (RFC 5545 section 3.7.3). */
const PRODUCT_ID = '-//binkan-note//watch calendar//KO';
/*
 * Kept in step with SITE_NAME in label-copy.ts. Importing it would pull that module and its data
 * contracts into the browser bundle for one string.
 */
const SITE_NAME = '협찬 성분표';
const UID_DOMAIN = 'binkan-note';
const FILE_PREFIX = 'binkan-note-';
const CRLF = '\r\n';
/** RFC 5545 section 3.1: content lines are folded at 75 octets, CRLF not counted. */
const MAX_LINE_OCTETS = 75;
const FOLD_PREFIX = ' ';
const DAY_MS = 86_400_000;
/** An escape pair or one code point: the pieces a fold may not cut. */
const FOLD_UNIT = /\\.|[\s\S]/gu;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/u;

export interface WatchCalendarInput {
  question: string;
  slug: string;
  /** The watched brand names in stored order; empty for a watch without brands. */
  brands: readonly string[];
  /** GenRank's week_start of the next edition, `YYYY-MM-DD` (a Sunday). */
  nextEdition: string;
  /** The site's origin without a trailing slash, as `location.origin` gives it. */
  origin: string;
  /** The clock for DTSTAMP, injected so the output is reproducible. */
  now: Date;
}

function parseDay(day: string): number {
  const match = DATE_PATTERN.exec(day);
  if (match === null) throw new Error(`Expected a YYYY-MM-DD date, got "${day}"`);
  const [, year = '', month = '', date = ''] = match;
  return Date.UTC(Number(year), Number(month) - 1, Number(date));
}

function isoDay(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

/**
 * The event's day, `YYYY-MM-DD`: the day after the edition's week_start, since the site updates
 * after GenRank publishes that week.
 *
 * @throws Error when `nextEdition` is not a `YYYY-MM-DD` date.
 */
export function watchCalendarDay(nextEdition: string): string {
  return isoDay(parseDay(nextEdition) + DAY_MS);
}

function koreanDay(day: string): string {
  const [, month = '', date = ''] = day.split('-');
  return `${String(Number(month))}월 ${String(Number(date))}일`;
}

/** What joins the calendar link to the confirmation before it, so the two never break apart. */
export const WATCH_CALENDAR_GAP = '\u00a0·\u00a0';

/** The link text under the pressed watch button, naming the event's day. */
export function watchCalendarLinkText(nextEdition: string): string {
  return `달력에 넣기 (${koreanDay(watchCalendarDay(nextEdition))})`;
}

/** The download name of the calendar file. */
export function watchCalendarFileName(slug: string): string {
  return `${FILE_PREFIX}${slug}.ics`;
}

/** What the edition will say, in the forms of the watch promise under the button. */
function editionSentence(brandCount: number, nextEdition: string): string {
  const day = koreanDay(nextEdition);
  const source = '출처: GenRank.com 데이터.';
  if (brandCount >= 2) {
    return `${day} 에디션이 올라오면 첫 화면 성분표 아래에 두 브랜드가 또 꼽혔는지 적혀요. ${source}`;
  }
  if (brandCount === 1) {
    return `${day} 에디션이 올라오면 첫 화면 성분표 아래에 이 브랜드가 또 꼽혔는지 적혀요. ${source}`;
  }
  return `${day} 에디션이 올라오면 첫 화면 성분표 아래에 이 질문이 바뀌었는지 적혀요. ${source}`;
}

/** Escapes a TEXT value (RFC 5545 section 3.3.11). */
export function escapeCalendarText(text: string): string {
  return text
    .replaceAll('\\', '\\\\')
    .replaceAll(';', '\\;')
    .replaceAll(',', '\\,')
    .replaceAll(/\r\n|\r|\n/gu, '\\n');
}

const encoder = new TextEncoder();

/**
 * Folds one content line into lines of at most 75 octets, each continuation led by one space
 * (RFC 5545 section 3.1). It splits between code points only, so no UTF-8 character is cut, and
 * never inside an escape such as `\n`, which some readers do not unfold across lines.
 */
export function foldCalendarLine(line: string): string {
  const lines: string[] = [];
  let current = '';
  let octets = 0;
  for (const unit of line.match(FOLD_UNIT) ?? []) {
    const size = encoder.encode(unit).length;
    if (octets + size > MAX_LINE_OCTETS) {
      lines.push(current);
      current = FOLD_PREFIX;
      octets = FOLD_PREFIX.length;
    }
    current += unit;
    octets += size;
  }
  lines.push(current);
  return lines.join(CRLF);
}

function compactDay(day: string): string {
  return day.replaceAll('-', '');
}

/** `YYYYMMDDTHHMMSSZ` in UTC (RFC 5545 section 3.3.5, form 2). */
function utcStamp(now: Date): string {
  return `${now.toISOString().slice(0, 19).replaceAll(/[-:]/gu, '')}Z`;
}

/**
 * The calendar file of one watched question: an iCalendar text with one all-day event on the day
 * after `nextEdition`, linking the question page. CRLF line ends, escaped and folded lines.
 *
 * @throws Error when `nextEdition` is not a `YYYY-MM-DD` date.
 */
export function watchCalendarFile(input: WatchCalendarInput): string {
  const { question, slug, brands, nextEdition, origin, now } = input;
  const start = watchCalendarDay(nextEdition);
  const end = isoDay(parseDay(start) + DAY_MS);
  const url = `${origin}/q/${slug}/`;
  const description = [
    question,
    url,
    ...(brands.length > 0 ? [`지켜보는 브랜드: ${brands.join(', ')}`] : []),
    editionSentence(brands.length, nextEdition),
  ].join('\n');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${PRODUCT_ID}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:watch-${slug}-${compactDay(nextEdition)}@${UID_DOMAIN}`,
    `DTSTAMP:${utcStamp(now)}`,
    `DTSTART;VALUE=DATE:${compactDay(start)}`,
    `DTEND;VALUE=DATE:${compactDay(end)}`,
    `SUMMARY:${escapeCalendarText(`${SITE_NAME}: '${question}' 새 에디션 확인`)}`,
    `URL:${url}`,
    `DESCRIPTION:${escapeCalendarText(description)}`,
    'TRANSP:TRANSPARENT',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(foldCalendarLine).join(CRLF) + CRLF;
}
