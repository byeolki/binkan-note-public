/**
 * Korean display names of the answer surfaces. The derived site writes them into `Surface.name`,
 * so every view and the pre-rendered checklist text use the same names; `/models` gives English
 * product names ("GPT-6 Luna", "Naver AI Briefing") that do not fit Korean copy.
 */
import type { SurfaceId } from '@contracts/types.ts';

export const SURFACE_LABELS_KO: Readonly<Record<SurfaceId, string>> = {
  'openai/gpt-6-luna': 'ChatGPT',
  'serpapi/naver-ai-overview': '네이버 AI 브리핑',
  'anthropic/claude-haiku-5.5': 'Claude',
  'google/gemini-3.5-flash-lite': 'Gemini',
  'google/gemini-3.6-flash': 'Gemini',
  'serpapi/google-ai-overview': '구글 AI 개요',
  'serpapi/naver-ai-mode': '네이버 AI탭',
};

// API model ids change with each model upgrade (gpt-6-luna -> gpt-7 ...), while the product a
// reader knows stays the same; the vendor prefix keeps the label through such a change.
const VENDOR_LABELS_KO: Readonly<Record<string, string>> = {
  openai: 'ChatGPT',
  anthropic: 'Claude',
  google: 'Gemini',
};

/**
 * The Korean label of a surface: the exact model id first, then the vendor of an API model, else
 * `fallback` (the `/models` name).
 */
export function surfaceLabelKo(id: SurfaceId, fallback: string): string {
  const exact = SURFACE_LABELS_KO[id];
  if (exact !== undefined) return exact;
  const slash = id.indexOf('/');
  const vendor = slash === -1 ? null : id.slice(0, slash);
  return (vendor === null ? undefined : VENDOR_LABELS_KO[vendor]) ?? fallback;
}
