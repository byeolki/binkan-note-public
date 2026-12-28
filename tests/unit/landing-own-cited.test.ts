import { describe, expect, it } from 'vitest';
import { loadDerivedSite } from '../../src/contracts/load-derived-site.ts';
import { landingChips } from '../../src/components/landing-result.ts';
import {
  chipOwnCited,
  landingOwnCitedLine,
  landingOwnCitedText,
} from '../../src/components/own-cited-view.ts';
import { DESCRIPTION_MAX_CHARS, landingMeta } from '../../src/og/page-meta.ts';

const site = loadDerivedSite('fixtures/snapshot/site-derived.json');
const audit = site.audit;
if (audit === undefined) throw new Error('the snapshot has no audit');
const graphemes = new Intl.Segmenter('ko', { granularity: 'grapheme' });
const graphemeCount = (text: string): number => Array.from(graphemes.segment(text)).length;

describe('the landing own-site line on the fixture snapshot', () => {
  const [first] = landingChips(audit);
  if (first === undefined) throw new Error('the snapshot has no chip');
  const line = landingOwnCitedLine(chipOwnCited(audit.questions, first.categoryKey));

  it('shows the queen-size row on the first chip', () => {
    expect(line).not.toBeNull();
    expect(landingOwnCitedText(line ?? { lead: '' })).toBe(
      "'퀸 사이즈 매트리스 크기 알려줘'에 7주간 룸핏매트가 나온 답변 7개 모두 룸핏매트 사이트를 인용했고 인용 안 한 7개엔 없었어요 (보기) 자체 계산",
    );
    expect(line?.href).toBe('/q/mattress-queen-size/#b=entroomf');
  });

  it('leaves the landing meta to the first chip count, with or without the line', () => {
    const meta = landingMeta(site, audit);
    expect(meta.title).not.toContain('사이트를 인용');
    expect(meta.description).not.toContain('사이트를 인용');
    expect(meta.description).toContain(`「${first.question.questionText}」 질문의 인용 페이지`);
    expect(graphemeCount(meta.description)).toBeLessThanOrEqual(DESCRIPTION_MAX_CHARS);
    const plain = {
      ...audit,
      questions: audit.questions.map((label) => ({
        ...label,
        ownCited: { weeks: 8, rows: [] },
      })),
    };
    expect(landingMeta(site, plain)).toEqual(meta);
  });
});
