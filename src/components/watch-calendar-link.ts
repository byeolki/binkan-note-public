/*
 * The calendar link a watch line gains after a press. The file is made in the browser from a Blob,
 * so the link downloads it without any request.
 */
import {
  watchCalendarFile,
  watchCalendarFileName,
  watchCalendarLinkText,
  type WatchCalendarInput,
} from './watch-calendar.ts';

export type CalendarLinkInput = Omit<WatchCalendarInput, 'origin' | 'now'>;

/**
 * Appends the link to the line after `separator`, which glues it to the sentence's last word so it
 * stays a word inside the sentence. Returns the function that removes it and frees its file.
 */
export function appendCalendarLink(
  line: Element,
  input: CalendarLinkInput,
  separator: string,
): () => void {
  const file = watchCalendarFile({ ...input, origin: window.location.origin, now: new Date() });
  const href = URL.createObjectURL(new Blob([file], { type: 'text/calendar;charset=utf-8' }));
  const link = document.createElement('a');
  link.className = 'nowrap';
  link.href = href;
  link.download = watchCalendarFileName(input.slug);
  link.dataset['watchCalendar'] = '';
  link.textContent = watchCalendarLinkText(input.nextEdition);
  const gap = document.createTextNode(separator);
  line.append(gap, link);
  return () => {
    gap.remove();
    link.remove();
    URL.revokeObjectURL(href);
  };
}
