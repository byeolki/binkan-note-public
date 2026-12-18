import { describe, expect, it } from 'vitest';
import { loadRaw, readQuestionResult } from '@contracts/index';
import { buildSurfaceAliasMap } from '../../src/analysis/continuity.ts';
import {
  cellState,
  isCountableRecord,
  pooledCount,
  questionState,
  surfaceCount,
  weekAnswersFrom,
  type QuestionWeeks,
} from '../../src/analysis/missing.ts';
import { isInScope, partitionScope } from '../../src/analysis/scope.ts';
import { NO_ALIASES, SURFACES, WINDOW, question, result } from './helpers.ts';

const [W1, W2, W3, W4] = WINDOW;

describe('cell states and counts', () => {
  const q = question({
    [W1]: { s1: ['b', 'r'], s2: null, s3: ['r'] },
    [W2]: { s1: ['r'], s2: ['b'], s3: ['r'] },
    [W3]: { s1: ['b'], s2: null },
    [W4]: { s1: ['b'] },
  });

  it('turns empty and failed responses into no_answer and leaves them out of n', () => {
    const failed = weekAnswersFrom(
      result(W1, [{ model: 's1', status: 'failed', entities: ['b'] }]),
      NO_ALIASES,
      {},
    );
    expect(cellState(failed, 's1', 'b')).toBe('no_answer');
    expect(cellState(q.weeks.get(W1), 's2', 'b')).toBe('no_answer');
    expect(surfaceCount(q, 's2', 'b', WINDOW)).toEqual({ k: 1, n: 1 });
  });

  it('marks a surface without a response, or a week without a result, as not_measured', () => {
    expect(cellState(q.weeks.get(W4), 's3', 'b')).toBe('not_measured');
    expect(cellState(undefined, 's1', 'b')).toBe('not_measured');
  });

  it('gives an absent brand k = 0 with the surface n from stored responses', () => {
    expect(surfaceCount(q, 's1', 'nobody', WINDOW)).toEqual({ k: 0, n: 4 });
    expect(surfaceCount(q, 's1', 'b', WINDOW)).toEqual({ k: 3, n: 4 });
  });

  it('drops a surface with n = 0 from the pool', () => {
    expect(surfaceCount(q, 's4', 'b', WINDOW)).toEqual({ k: 0, n: 0 });
    expect(pooledCount(q, SURFACES, 'b', WINDOW)).toEqual({ k: 4, n: 7 });
  });

  it('applies idAlias to entity ids in every week', () => {
    const merged = question({ [W1]: { s1: ['old'] }, [W4]: { s1: ['keeper'] } }, 'q1', NO_ALIASES, {
      old: 'keeper',
    });
    expect(surfaceCount(merged, 's1', 'keeper', WINDOW)).toEqual({ k: 2, n: 2 });
    expect(surfaceCount(merged, 's1', 'old', WINDOW)).toEqual({ k: 0, n: 2 });
  });

  it('follows idAlias through a redirect and a merge', () => {
    const chained = question(
      { [W1]: { s1: ['a'] }, [W2]: { s1: ['b'] }, [W3]: { s1: ['c'] } },
      'q1',
      NO_ALIASES,
      {
        a: 'b',
        b: 'c',
      },
    );
    expect(surfaceCount(chained, 's1', 'c', WINDOW)).toEqual({ k: 3, n: 3 });
    expect(surfaceCount(chained, 's1', 'b', WINDOW)).toEqual({ k: 0, n: 3 });
  });

  it('refuses an idAlias cycle', () => {
    expect(() =>
      weekAnswersFrom(result(W1, [{ model: 's1', entities: ['a'] }]), NO_ALIASES, {
        a: 'b',
        b: 'a',
      }),
    ).toThrow(/cycle/);
  });

  it('counts only ok and not_modified records', () => {
    const meta = {
      route: '/questions/results',
      params: {},
      fetchedAt: '2026-12-18T00:00:00Z',
      status: 200,
      errorCode: null,
      etag: null,
      staleAt: null,
      quotaRemaining: null,
      quotaMonthRemaining: null,
    };
    const outcomes = ['ok', 'not_modified', 'stale', 'missing', 'failed'] as const;
    expect(
      outcomes.map((outcome) => isCountableRecord({ key: 'k', file: null, outcome, meta })),
    ).toEqual([true, true, false, false, false]);
  });
});

describe('question state', () => {
  it('keeps retired questions retired and marks late questions new', () => {
    expect(questionState({ status: 'retired', firstMeasuredWeek: '2026-10-25' }, W1)).toBe(
      'retired',
    );
    expect(questionState({ status: 'active', firstMeasuredWeek: '2026-12-06' }, W1)).toBe(
      'new_question',
    );
    expect(questionState({ status: 'active', firstMeasuredWeek: null }, W1)).toBe('new_question');
    expect(questionState({ status: 'active', firstMeasuredWeek: W1 }, W1)).toBe('active');
  });

  it('reads the window start, so a question measured before the window is active', () => {
    const lateArrival = { status: 'active', firstMeasuredWeek: '2026-11-15' };
    expect(questionState(lateArrival, '2026-11-08')).toBe('new_question');
    expect(questionState(lateArrival, W1)).toBe('active');
  });

  it('never pools a replacement with the question it replaces', () => {
    const retired = question({ [W1]: { s1: ['b'] }, [W2]: { s1: ['b'] } }, 'old-q');
    const replacement = question({ [W3]: { s1: [] }, [W4]: { s1: [] } }, 'new-q');
    expect(pooledCount(replacement, SURFACES, 'b', WINDOW)).toEqual({ k: 0, n: 2 });
    expect(pooledCount(retired, SURFACES, 'b', WINDOW)).toEqual({ k: 2, n: 2 });
  });
});

describe('scope', () => {
  const kept = [...WINDOW];

  it('puts a question in scope when the brand was named in any kept week', () => {
    const named = question({ [W1]: { s1: ['b'] }, [W4]: { s1: ['r'] } });
    const never = question({ [W1]: { s1: ['r'] } }, 'q2');
    expect(isInScope(named, 'b', kept)).toBe(true);
    expect(partitionScope([named, never], 'b', kept)).toEqual({
      inScope: [named],
      outOfScope: [never],
    });
  });

  it('looks at all kept weeks, not only the window', () => {
    const early = question({ '2026-10-25': { s1: ['b'] }, [W4]: { s1: ['r'] } });
    expect(isInScope(early, 'b', ['2026-10-25', ...WINDOW])).toBe(true);
    expect(isInScope(early, 'b', kept)).toBe(false);
  });

  it('never puts a question in scope from a retired-surface mention', () => {
    const q = question({ [W1]: { 'retired/copilot': ['b'], s1: ['r'] } });
    expect(isInScope(q, 'b', kept)).toBe(false);
  });
});

describe('raw fixture', () => {
  const store = loadRaw('fixtures/raw');
  const models = ['2026-11-15', '2026-12-13'].map((week) => {
    const found = readQuestionResult(store, week, 'cafes-best-general-6');
    if (!found) throw new Error(`fixture has no result for ${week}`);
    return found;
  });
  const current = [
    'openai/gpt-6-luna',
    'serpapi/naver-ai-overview',
    'anthropic/claude-haiku-5.5',
    'google/gemini-3.5-flash-lite',
    'serpapi/google-ai-overview',
    'serpapi/naver-ai-mode',
  ];
  const surfaces = buildSurfaceAliasMap(
    current,
    Object.fromEntries(
      models.map((item) => [item.week_start, item.responses.map((r) => r.model_id)]),
    ),
  );
  const fixtureQuestion: QuestionWeeks = {
    slug: 'cafes-best-general-6',
    weeks: new Map(
      models.map((item) => [item.week_start, weekAnswersFrom(item, surfaces, store.idAlias())]),
    ),
  };

  it('drops the retired Copilot and Google AI Mode responses', () => {
    const week = fixtureQuestion.weeks.get('2026-11-15');
    expect([...(week?.keys() ?? [])].sort()).toEqual([...current].sort());
  });

  it('merges the 11-15 id of 성심당 into its keeper', () => {
    const keeper = '3d8f9016-55c6-4b6b-a656-b9d38c60e3fa';
    expect(
      surfaceCount(fixtureQuestion, 'openai/gpt-6-luna', keeper, ['2026-11-15', '2026-12-13']),
    ).toEqual({
      k: 2,
      n: 2,
    });
  });

  it('keeps a brand named only on Google AI Mode out of scope', () => {
    const onlyOnRetiredSurface = 'feecc441-41d9-482c-b047-94f4cacd1146';
    expect(isInScope(fixtureQuestion, onlyOnRetiredSurface, ['2026-11-15', '2026-12-13'])).toBe(
      false,
    );
  });

  it('treats the failed 12-13 record as not countable', () => {
    const record = store.week('2026-12-13').questions['cafes-best-general-3'];
    expect(record && isCountableRecord(record)).toBe(false);
  });
});
