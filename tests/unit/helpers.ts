import type { QuestionResult } from '@contracts/index';
import type { SurfaceAliasMap } from '../../src/analysis/continuity.ts';
import { weekAnswersFrom, type QuestionWeeks } from '../../src/analysis/missing.ts';

export const SURFACES = ['s1', 's2', 's3', 's4', 's5', 's6'] as const;
export const WINDOW = ['2026-11-22', '2026-11-29', '2026-12-06', '2026-12-13'] as const;
export const NO_ALIASES: SurfaceAliasMap = { current: SURFACES, aliases: {}, modelChangeWeeks: [] };

export interface ResponseSpec {
  model: string;
  entities?: string[];
  status?: string;
  text?: string;
}

export function result(week: string, responses: ResponseSpec[], slug = 'q1'): QuestionResult {
  return {
    question: { id: `id-${slug}`, slug },
    week_start: week,
    methodology_version: '7.1',
    responses: responses.map((spec) => ({
      model_id: spec.model,
      status: spec.status ?? 'ok',
      response_text: spec.text ?? '',
      entities: (spec.entities ?? []).map((id) => ({ id, slug: id, name: id })),
      citations: [],
    })),
  };
}

/**
 * Builds a question from a per-week table: `named[week][surface]` lists the entities named on that
 * surface; a surface missing from a week's record was not measured, `null` means no answer.
 */
export function question(
  named: Record<string, Record<string, string[] | null>>,
  slug = 'q1',
  surfaces: SurfaceAliasMap = NO_ALIASES,
  idAlias: Record<string, string> = {},
): QuestionWeeks {
  const weeks = new Map(
    Object.entries(named).map(([week, bySurface]) => [
      week,
      weekAnswersFrom(
        result(
          week,
          Object.entries(bySurface).map(([model, entities]) =>
            entities === null ? { model, status: 'empty' } : { model, entities },
          ),
          slug,
        ),
        surfaces,
        idAlias,
      ),
    ]),
  );
  return { slug, weeks };
}

/** Same entities on every listed surface in every window week. */
export function uniformQuestion(bySurface: Record<string, string[] | null>): QuestionWeeks {
  return question(Object.fromEntries(WINDOW.map((week) => [week, bySurface])));
}

/**
 * Text written to an AI service ("…빼고 답해 줘"), which no derived string or page may carry
 * (project rule; prelim-3 plan Revision 1).
 */
export const AI_ADDRESSED = /답해\s*줘|대답해|빼고\s*답/u;
