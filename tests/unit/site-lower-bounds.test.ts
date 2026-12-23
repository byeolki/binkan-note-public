import { describe, expect, it } from 'vitest';
import { bareFloorCounts, bareFloorCountsInText, type PageFloors } from '../e2e/lower-bounds.ts';

function floors(input: {
  pairs?: number[];
  pages?: number[];
  answers?: number[];
  rows?: [string, { answers: number; pairs: number }][];
}): PageFloors {
  return {
    numbers: {
      쌍: new Set(input.pairs ?? []),
      곳: new Set(input.pages ?? []),
      개: new Set(input.answers ?? []),
    },
    rows: new Map(input.rows ?? []),
  };
}

describe('bareFloorCountsInText', () => {
  it('flags a lower-bound count without "최소" in any phrasing', () => {
    const hits = bareFloorCountsInText(
      '답변 문장과 거의 같은 인용 페이지 문장은 11쌍이에요.',
      floors({ pairs: [11] }),
    );
    expect(hits).toEqual([expect.stringContaining('[11쌍]')]);
  });

  it('accepts "최소" and the headline\'s "적어도" right before the number', () => {
    const text = '거의 같은 문장 최소 11쌍 · 답변 48개 중 적어도 25개';
    expect(bareFloorCountsInText(text, floors({ pairs: [11], answers: [25] }))).toEqual([]);
  });

  it('skips denominators, caps, months and counts stated as exact', () => {
    const text =
      '인용 페이지 5곳 중 최소 2곳 · 최대 3쌍 · 3쌍까지 · 발행 2개월 · 읽지 못함 2곳 · 질문 5개';
    expect(
      bareFloorCountsInText(text, floors({ pairs: [3], pages: [5, 2], answers: [2, 5] })),
    ).toEqual([]);
  });

  it("leaves numbers that are not this page's lower bounds alone", () => {
    expect(bareFloorCountsInText('거의 같은 문장 4쌍', floors({ pairs: [5] }))).toEqual([]);
  });
});

describe('bareFloorCounts on question tables', () => {
  const head =
    '<thead><tr><th>질문</th><th>답변 <span>(최소)</span></th><th>거의 같은 문장</th></tr></thead>';
  const row = (pairs: string): string =>
    `<tr data-question-row="q1"><th><a href="/q/q1/">질문</a></th><td>2/6</td><td>${pairs}</td></tr>`;
  const rowFloors = floors({ pairs: [5], answers: [2], rows: [['q1', { answers: 2, pairs: 5 }]] });

  it('accepts a "(최소)" column head and a "최소" cell', () => {
    const html = `<body><table>${head}<tbody>${row('최소 5쌍')}</tbody></table></body>`;
    expect(bareFloorCounts(html, rowFloors)).toEqual([]);
  });

  it('flags a bare pairs cell and an answers column without "(최소)"', () => {
    const bareHead = head.replace(' <span>(최소)</span>', '');
    const html = `<body><table>${bareHead}<tbody>${row('5쌍')}</tbody></table></body>`;
    const hits = bareFloorCounts(html, rowFloors);
    expect(hits).toContainEqual(expect.stringContaining('q1: 답변 cell "2/6"'));
    expect(hits).toContainEqual(expect.stringContaining('q1: 쌍 cell "5쌍"'));
  });

  it('reports a row whose count is not rendered', () => {
    const html = `<body><table>${head}<tbody>${row('최소 4쌍')}</tbody></table></body>`;
    expect(bareFloorCounts(html, rowFloors)).toContainEqual('q1: 쌍 5 is not in its row');
  });
});
