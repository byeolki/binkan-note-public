/**
 * "다시 묻기" links: the surface's own public search or chat URL with the GenRank question text as
 * the query, nothing appended, so no text written to an AI service is ever added to it. A surface without a
 * known prefilled-query form gets null, and the page offers its home link and a copy button.
 */
import type { SurfaceId } from '@contracts/types.ts';

interface ReAskForm {
  matches: (surfaceId: SurfaceId) => boolean;
  base: string;
  param: string;
}

const RE_ASK_FORMS: readonly ReAskForm[] = [
  { matches: (id) => id.startsWith('openai/'), base: 'https://chatgpt.com/', param: 'q' },
  { matches: (id) => id.startsWith('anthropic/'), base: 'https://claude.ai/new', param: 'q' },
  {
    matches: (id) => id === 'serpapi/google-ai-overview',
    base: 'https://www.google.com/search',
    param: 'q',
  },
  {
    matches: (id) => id === 'serpapi/naver-ai-overview',
    base: 'https://search.naver.com/search.naver',
    param: 'query',
  },
];

/** The re-ask URL of one surface for one question, or null when the surface has no known form. */
export function reAskUrl(surfaceId: SurfaceId, questionText: string): string | null {
  const form = RE_ASK_FORMS.find((candidate) => candidate.matches(surfaceId));
  if (form === undefined) return null;
  const url = new URL(form.base);
  url.searchParams.set(form.param, questionText);
  return url.toString();
}
