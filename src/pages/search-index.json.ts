import type { APIRoute } from 'astro';
import { getAudit } from '../components/audit-data.ts';
import { buildQuestionIndex } from '../components/question-search.ts';

export const GET: APIRoute = () =>
  new Response(JSON.stringify(buildQuestionIndex(getAudit())), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
