import type { APIRoute, GetStaticPaths } from 'astro';
import { getAudit } from '../../components/audit-data.ts';
import { getSite } from '../../components/site-data.ts';
import { OG_DIR, allPageMeta, type OgCard } from '../../og/page-meta.ts';
import { renderOgPng } from '../../og/render.ts';

/** One share card per page, written to dist/og/ at build; the site never draws them at runtime. */
export const getStaticPaths = (() =>
  allPageMeta(getSite(), getAudit()).map((meta) => ({
    params: { path: meta.imagePath.slice(OG_DIR.length, -'.png'.length) },
    props: { card: meta.card },
  }))) satisfies GetStaticPaths;

export const GET: APIRoute<{ card: OgCard }> = async ({ props }) => {
  const png = await renderOgPng(props.card);
  return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });
};
