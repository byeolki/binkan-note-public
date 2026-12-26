import { describe, expect, it } from 'vitest';
import type { QuestionResult } from '@contracts/index';
import { keptNames } from '../../src/analysis/kept-names.ts';
import { brandTerms } from '../../src/analysis/mention.ts';
import { weekAnswersFrom, type QuestionWeeks } from '../../src/analysis/missing.ts';
import { ownNamesLookup } from '../../src/analysis/own-names.ts';
import { NO_ALIASES } from './helpers.ts';

const WEEKS = ['2026-12-06', '2026-12-13', '2026-12-20'] as const;
const NAMES: Record<string, string> = {
  'b-yeobaek': '여백 에센셜 매트리스',
  'b-sealy': '씰리',
  /** GenRank's other id for 씰리. */
  'b-sealy-twin': '씰리',
  'b-simmons': '시몬스',
  'b-old': '구름 매트리스',
};
/** A merged-away id and its keeper. */
const ID_ALIAS: Record<string, string> = { 'b-yeobaek-old': 'b-yeobaek' };

interface Answer {
  ids?: string[];
  text?: string;
}

type Week = (typeof WEEKS)[number];

function resultOf(week: string, bySurface: Record<string, Answer | undefined>): QuestionResult {
  return {
    question: { id: 'id-q', slug: 'q' },
    week_start: week,
    methodology_version: '7.1',
    responses: Object.entries(bySurface).flatMap(([model, answer]) =>
      answer === undefined
        ? []
        : [
            {
              model_id: model,
              status: 'ok',
              response_text: answer.text ?? '',
              entities: (answer.ids ?? []).map((id) => ({
                id,
                name: NAMES[ID_ALIAS[id] ?? id] ?? id,
                slug: id,
              })),
              citations: [],
            },
          ],
    ),
  };
}

function questionOf(runs: Record<string, Partial<Record<Week, Answer>>>): QuestionWeeks {
  return {
    slug: 'q',
    weeks: new Map(
      WEEKS.map((week) => [
        week,
        weekAnswersFrom(
          resultOf(
            week,
            Object.fromEntries(Object.entries(runs).map(([surface, run]) => [surface, run[week]])),
          ),
          NO_ALIASES,
          ID_ALIAS,
        ),
      ]),
    ),
  };
}

function run(question: QuestionWeeks) {
  return keptNames(
    question,
    WEEKS,
    ownNamesLookup({
      questions: [question],
      keeperOf: (id) => ID_ALIAS[id] ?? id,
      nameOf: (id) => NAMES[id] ?? id,
      aliasesOf: () => [],
    }),
  );
}

describe('keptNames: last edition names found again in this edition', () => {
  it('keeps a name listed in both weeks', () => {
    const result = run(
      questionOf({
        s1: { '2026-12-13': { ids: ['b-sealy'] }, '2026-12-20': { ids: ['b-sealy'] } },
      }),
    );
    expect(result).toEqual({
      previousWeek: '2026-12-13',
      kept: { n: 1, k: 1 },
      namesInTextOnly: [],
    });
  });

  it('keeps a name listed before and only written in the text now, and marks it text only', () => {
    const result = run(
      questionOf({
        s1: {
          '2026-12-13': { ids: ['b-yeobaek'] },
          '2026-12-20': { ids: ['b-sealy'], text: '여백 에센셜 매트리스도 괜찮아요.' },
        },
      }),
    );
    expect(result?.kept).toEqual({ n: 1, k: 1 });
    expect(result?.namesInTextOnly).toEqual(['b-yeobaek']);
  });

  it('does not keep a name found in no list or text of this week', () => {
    const result = run(
      questionOf({
        s1: {
          '2026-12-13': { ids: ['b-yeobaek', 'b-sealy'] },
          '2026-12-20': { ids: ['b-sealy'], text: '씰리를 추천해요.' },
        },
      }),
    );
    expect(result?.kept).toEqual({ n: 2, k: 1 });
    expect(result?.namesInTextOnly).toEqual([]);
  });

  it('adds no previous name for a service that did not answer this week', () => {
    const result = run(
      questionOf({
        s1: { '2026-12-13': { ids: ['b-sealy'] }, '2026-12-20': { ids: ['b-sealy'] } },
        s2: { '2026-12-13': { ids: ['b-simmons'] } },
      }),
    );
    expect(result?.kept).toEqual({ n: 1, k: 1 });
  });

  it('finds a previous name in the answer of a service new this week', () => {
    const result = run(
      questionOf({
        s1: { '2026-12-13': { ids: ['b-yeobaek'] }, '2026-12-20': { ids: ['b-sealy'] } },
        s2: { '2026-12-20': { ids: [], text: '여백 에센셜 매트리스를 추천해요.' } },
      }),
    );
    expect(result?.kept).toEqual({ n: 1, k: 1 });
  });

  it('gives no text-only name for an id whose same-name id is listed now', () => {
    const result = run(
      questionOf({
        s1: {
          '2026-12-13': { ids: ['b-sealy'] },
          '2026-12-20': { ids: ['b-sealy-twin'], text: '씰리를 추천해요.' },
        },
      }),
    );
    expect(result?.namesInTextOnly).toEqual([]);
  });

  it('counts a merged id once', () => {
    const result = run(
      questionOf({
        s1: { '2026-12-13': { ids: ['b-yeobaek-old'] }, '2026-12-20': { ids: ['b-sealy'] } },
        s2: { '2026-12-13': { ids: ['b-yeobaek'] }, '2026-12-20': { ids: ['b-sealy'] } },
      }),
    );
    expect(result?.kept).toEqual({ n: 1, k: 0 });
  });

  it('reads text-only names from any earlier kept week', () => {
    const result = run(
      questionOf({
        s1: {
          '2026-12-06': { ids: ['b-old'] },
          '2026-12-13': { ids: ['b-sealy'] },
          '2026-12-20': { ids: ['b-sealy'], text: '구름 매트리스는 비싸요.' },
        },
      }),
    );
    expect(result?.namesInTextOnly).toEqual(['b-old']);
  });

  it('returns null without a kept week before the edition', () => {
    const question = questionOf({ s1: { '2026-12-20': { ids: ['b-sealy'] } } });
    expect(
      keptNames(question, ['2026-12-20'], () => ({
        terms: brandTerms({ id: 'b-sealy', name: '씰리' }),
        listIds: new Set(),
      })),
    ).toBeNull();
  });
});
