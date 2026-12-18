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

function vendorLabelKo(id: SurfaceId): string | undefined {
  const slash = id.indexOf('/');
  return slash === -1 ? undefined : VENDOR_LABELS_KO[id.slice(0, slash)];
}

/**
 * The Korean label of a surface: the exact model id first, then the vendor of an API model, else
 * `fallback` (the `/models` name). Labels a single surface without looking at the others; derive
 * uses `surfaceLabelsKo`, which keeps labels of one surface list distinct.
 */
export function surfaceLabelKo(id: SurfaceId, fallback: string): string {
  return SURFACE_LABELS_KO[id] ?? vendorLabelKo(id) ?? fallback;
}

/**
 * Korean labels for one week's surfaces, in input order. A vendor label is used only when no
 * other surface in the list has or would get the same label; otherwise the surface keeps its
 * `/models` name, so two unknown models of one vendor never share a column heading.
 */
export function surfaceLabelsKo(surfaces: readonly { id: SurfaceId; name: string }[]): string[] {
  const exact = surfaces.map(({ id }) => SURFACE_LABELS_KO[id]);
  const vendor = surfaces.map(({ id }, index) =>
    exact[index] === undefined ? vendorLabelKo(id) : undefined,
  );
  const claims = (label: string, self: number): boolean =>
    surfaces.some(
      (_, index) => index !== self && (exact[index] === label || vendor[index] === label),
    );
  return surfaces.map(({ name }, index) => {
    const exactLabel = exact[index];
    if (exactLabel !== undefined) return exactLabel;
    const vendorLabel = vendor[index];
    return vendorLabel !== undefined && !claims(vendorLabel, index) ? vendorLabel : name;
  });
}
