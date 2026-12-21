import { describe, expect, it } from 'vitest';
import type { QuestionResult } from '@contracts/index';
import { resolvePageMeta } from '../../src/analysis/source-panel.ts';

type QuestionResponse = QuestionResult['responses'][number];
type Citation = NonNullable<QuestionResponse['citations']>[number];

const URL_A = 'https://ranking.example/a';

function response(citations: Citation[]): QuestionResponse {
  return { model_id: 'm', status: 'ok', response_text: '', entities: [], citations };
}

describe('resolvePageMeta', () => {
  it('takes the most common non-empty title and type over every response', () => {
    const meta = resolvePageMeta([
      response([{ url: URL_A, title: null, type: null }]),
      response([{ url: URL_A, title: '카페 TOP 10', type: 'other' }]),
      response([{ url: URL_A, title: '카페 소개', type: 'media' }]),
      response([{ url: URL_A, title: '카페 TOP 10', type: 'other' }]),
    ]);
    expect(meta.get(URL_A)).toEqual({
      domain: 'ranking.example',
      title: '카페 TOP 10',
      genrankType: 'other',
    });
  });

  it('breaks a tie by first seen and keeps null when no citation has a value', () => {
    const meta = resolvePageMeta([
      response([{ url: URL_A, title: '', type: null, domain: 'a.example' }]),
      response([{ url: URL_A, title: '둘째', type: null }]),
      response([{ url: URL_A, title: '첫째', type: null }]),
      response([
        { url: URL_A, title: '첫째', type: null },
        { url: null, title: '무시' },
      ]),
      response([{ url: URL_A, title: '둘째', type: null }]),
    ]);
    expect(meta.get(URL_A)).toEqual({ domain: 'a.example', title: '둘째', genrankType: null });
    expect(meta.size).toBe(1);
  });
});
