import type { APIRoute } from 'astro';
import { buildSearchIndex, getSite } from '../components/site-data.ts';

export const GET: APIRoute = () =>
  new Response(JSON.stringify(buildSearchIndex(getSite())), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
