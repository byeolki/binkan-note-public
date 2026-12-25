import type { APIRoute, GetStaticPaths } from 'astro';
import { getAudit } from '../../components/audit-data.ts';
import { getSite } from '../../components/site-data.ts';
import { OG_DIR, allPageMeta, squareCards, type OgCard } from '../../og/page-meta.ts';
import { renderOgPng, type CardShape } from '../../og/render.ts';

function pathParam(imagePath: string): string {
  return imagePath.slice(OG_DIR.length, -'.png'.length);
}

/** One wide card per page and a square one per question and for /copied/, written at build. */
export const getStaticPaths = (() => [
  ...allPageMeta(getSite(), getAudit()).map((meta) => ({
    params: { path: pathParam(meta.imagePath) },
    props: { card: meta.card, shape: 'wide' as const },
  })),
  ...squareCards(getSite(), getAudit()).map((entry) => ({
    params: { path: pathParam(entry.imagePath) },
    props: { card: entry.card, shape: 'square' as const },
  })),
]) satisfies GetStaticPaths;

export const GET: APIRoute<{ card: OgCard; shape: CardShape }> = async ({ props }) => {
  const png = await renderOgPng(props.card, props.shape);
  return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });
};
