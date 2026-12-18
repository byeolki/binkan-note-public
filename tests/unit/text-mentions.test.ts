import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { brandTerms } from '../../src/analysis/mention.ts';
import { weekAnswersFrom, type QuestionWeeks } from '../../src/analysis/missing.ts';
import { textMentionsNotCounted, textNamesBrand } from '../../src/analysis/text-mentions.ts';
import { NO_ALIASES, SURFACES, WINDOW, result } from './helpers.ts';

interface Fixture {
  answer: { week: string; entities: { id: string; name: string }[]; text: string };
  notListed: { id: string; name: string };
}

// A Google AI Overview answer that names 폴바셋 ("커피 맛은 스타벅스·폴바셋") while GenRank's entity
// list for it does not.
const FIXTURE = JSON.parse(
  readFileSync('tests/unit/fixtures/text-mention-answer.json', 'utf8'),
) as Fixture;
const PAUL = FIXTURE.notListed;
const BRANDS = [...FIXTURE.answer.entities, PAUL].map((entity) => brandTerms(entity));

function realAnswerQuestion(): QuestionWeeks {
  const week = WINDOW[3];
  const listed = FIXTURE.answer.entities.map((entity) => entity.id);
  const answers = weekAnswersFrom(
    result(week, [
      { model: 's1', entities: listed, text: FIXTURE.answer.text },
      { model: 's2', entities: listed, text: '메가커피와 스타벅스가 많습니다.' },
      { model: 's3', entities: [...listed, PAUL.id], text: '폴바셋도 있습니다.' },
    ]),
    NO_ALIASES,
    {},
  );
  return { slug: 'q1', weeks: new Map([[week, answers]]) };
}

describe('textNamesBrand', () => {
  it('finds a brand the real answer names but GenRank did not list', () => {
    expect(FIXTURE.answer.entities.some((entity) => entity.id === PAUL.id)).toBe(false);
    expect(textNamesBrand(FIXTURE.answer.text, PAUL.id, BRANDS)).toBe(true);
  });

  it('is false for a brand the text does not name', () => {
    const other = brandTerms({ id: 'ent-hollys', name: '할리스' });
    expect(textNamesBrand(FIXTURE.answer.text, other.id, [...BRANDS, other])).toBe(false);
  });

  it('ignores a stoplist-only match', () => {
    const toss = brandTerms({ id: 'ent-toss', name: '토스' });
    expect(textNamesBrand('토스트 맛집', toss.id, [toss])).toBe(false);
  });
});

describe('textMentionsNotCounted', () => {
  it('counts window answers that name the brand without GenRank listing it', () => {
    const count = textMentionsNotCounted(realAnswerQuestion(), {
      brandId: PAUL.id,
      surfaceIds: SURFACES,
      windowWeeks: WINDOW,
      brands: BRANDS,
    });
    // s1 is the real answer; s2 does not name 폴바셋; s3 names it and GenRank listed it.
    expect(count).toBe(1);
  });
});
