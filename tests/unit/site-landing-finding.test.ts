import { describe, expect, it } from 'vitest';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import { GENRANK_BRAND_URL_PATTERN } from '../../src/contracts/audit-schemas.ts';
import type { QuestionLabel, SiteAudit } from '../../src/contracts/types.ts';
import {
  LEAD_BRANDS_CAUTION,
  LEAD_BRANDS_LABEL,
  leadBrands,
} from '../../src/components/landing-brands.ts';
import {
  LANDING_HED,
  LANDING_HED_TERM,
  LANDING_SUB,
  LANDING_TITLE,
  landingFinding,
} from '../../src/components/landing-finding.ts';
import { compactQuote, landingScenePath } from '../../src/components/landing-result.ts';
import { pickedFromHash } from '../../src/components/question-pick.ts';
import { brandLines, defaultBrands } from '../../src/components/question-top.ts';

const audit: SiteAudit = SITE_AUDIT_FIXTURE;

/** The fixture with no copied pair on a disclosed page anywhere. */
function withoutDisclosedPairs(source: SiteAudit): SiteAudit {
  const copy = structuredClone(source);
  for (const label of copy.questions) {
    label.pairs = label.pairs.map((pair) => ({ ...pair, pageDisclosed: false }));
  }
  return copy;
}

function purchaseShare(source: SiteAudit): { key: string; share: number }[] {
  return source.headline.byCategory
    .filter((entry) => entry.purchase && entry.count.n > 0 && entry.count.k > 0)
    .map((entry) => ({ key: entry.categoryKey, share: entry.count.k / entry.count.n }));
}

describe('landingFinding', () => {
  it('names the purchase category with the highest share and counts its disclosed-page sentences', () => {
    const finding = landingFinding(audit);
    if (finding === undefined) throw new Error('the fixture has a purchase category to name');
    const best = Math.max(...purchaseShare(audit).map((entry) => entry.share));
    expect(finding.answers.k / finding.answers.n).toBe(best);
    expect(audit.categories.find((c) => c.categoryKey === finding.categoryKey)?.purchase).toBe(
      true,
    );
    expect(finding.sentence).toBe(
      `인용이 있는 ${finding.nameKo} 답변 ${String(finding.answers.n)}개 중 최소 ${String(finding.answers.k)}개가 협찬·제휴 표시가 있는 페이지를 인용했어요.`,
    );
    expect(finding.part.kind).toBe('disclosed_sentences');
    if (finding.part.kind !== 'disclosed_sentences') return;
    expect(finding.part.sentences).toBeGreaterThan(0);
    expect(finding.partSentence).toBe(
      `${finding.nameKo} 답변 전체에서는 그런 문장이 최소 ${String(finding.part.sentences)}개예요.`,
    );
    expect(finding.partLead).toBe(
      `${finding.nameKo} 답변 전체로 보면 문장 최소 ${String(finding.part.sentences)}개가 협찬·제휴 표시가 있는 페이지의 문장과 거의 같아요.`,
    );
  });

  it('attaches the silent count of its category, out of the answers citing a disclosed page', () => {
    const finding = landingFinding(audit);
    if (finding === undefined) throw new Error('the fixture has a finding');
    const category = audit.categories.find((c) => c.categoryKey === finding.categoryKey);
    expect(finding.silent).toEqual(category?.answersSilentOnDisclosure);
    expect(finding.silent.n).toBe(finding.answers.k);
    expect(finding.silentSentence).toBe(
      `그중 최소 ${String(finding.silent.k)}개는 답변 어디에도 협찬·광고·제휴 같은 말이 없었어요.`,
    );
    expect(finding.silentSentence).not.toMatch(/숨|감추|지우|지웠|빼먹|알리지 않/u);
  });

  it('leaves the silent sentence out rather than writing a zero of a lower bound', () => {
    const edge = structuredClone(audit);
    for (const category of edge.categories) {
      category.answersSilentOnDisclosure = { k: 0, n: category.answersSilentOnDisclosure.n };
    }
    const finding = landingFinding(edge);
    expect(finding?.silent.k).toBe(0);
    expect(finding?.silentSentence).toBeNull();
  });

  it('counts the brand side pages instead when the category has no pair on a disclosed page', () => {
    const edge = withoutDisclosedPairs(audit);
    const finding = landingFinding(edge);
    if (finding === undefined) throw new Error('the edge case still has a category to name');
    const category = edge.categories.find((c) => c.categoryKey === finding.categoryKey);
    const brandSide = category?.rows.find((row) => row.labelClass === 'brand_side')?.pages ?? 0;
    expect(finding.part).toEqual({
      kind: 'brand_side',
      pages: brandSide,
      pagesCited: category?.pagesCited,
    });
    expect(finding.partLead).toBe(finding.partSentence);
    expect(finding.partSentence).toBe(
      brandSide === 0
        ? null
        : `${finding.nameKo} 답변들이 인용한 페이지 ${String(category?.pagesCited)}곳 중 최소 ${String(brandSide)}곳은 추천된 브랜드 쪽 페이지예요.`,
    );
  });

  it('omits the brand side part rather than writing a zero of a lower bound', () => {
    const edge = withoutDisclosedPairs(audit);
    for (const category of edge.categories) {
      category.rows = category.rows.map((row) =>
        row.labelClass === 'brand_side' ? { ...row, pages: 0 } : row,
      );
    }
    const finding = landingFinding(edge);
    if (finding === undefined) throw new Error('the edge case still has a category to name');
    expect(finding.part).toMatchObject({ kind: 'brand_side', pages: 0 });
    expect(finding.partSentence).toBeNull();
    expect(finding.partLead).toBeNull();
    expect(finding.sentence).toContain('최소');
  });

  it('never names a category outside the purchase ones, and is absent when none qualifies', () => {
    const nonePurchase = structuredClone(audit);
    nonePurchase.headline.byCategory = nonePurchase.headline.byCategory.map((entry) => ({
      ...entry,
      purchase: false,
    }));
    expect(landingFinding(nonePurchase)).toBeUndefined();
    const noneCiting = structuredClone(audit);
    noneCiting.headline.byCategory = noneCiting.headline.byCategory.map((entry) => ({
      ...entry,
      count: { k: 0, n: entry.count.n },
    }));
    expect(landingFinding(noneCiting)).toBeUndefined();
  });

  it('keeps a tie in the headline order', () => {
    const tied = structuredClone(audit);
    const first = tied.headline.byCategory[0];
    if (first === undefined) throw new Error('fixture has categories');
    tied.headline.byCategory = [
      { ...first, categoryKey: 'a-first', nameKo: '가', purchase: true, count: { k: 1, n: 2 } },
      { ...first, categoryKey: 'b-second', nameKo: '나', purchase: true, count: { k: 2, n: 4 } },
    ];
    expect(landingFinding(tied)?.categoryKey).toBe('a-first');
  });
});

describe('landing copy', () => {
  it('says what to check before paying in the h1, with no promise of a timing', () => {
    expect(LANDING_HED).toBe('AI가 추천 근거로 든 글, 결제하기 전에 협찬·제휴 표시부터 보세요');
    expect(LANDING_HED).not.toMatch(/초|시간|재 드려요/u);
  });

  it('keeps the page title as it shipped, apart from the h1', () => {
    expect(LANDING_TITLE).toBe(
      'AI가 추천 근거로 든 글에서 협찬·제휴 표시를 직접 찾아보고 걸린 시간을 재는 곳',
    );
    expect(LANDING_SUB).toMatch(/^내일 매트리스를 결제할 사람이 오늘 밤/);
  });

  it('keeps the key term once in the h1, so it can be kept from breaking', () => {
    expect(LANDING_HED.split(LANDING_HED_TERM)).toHaveLength(2);
    for (const text of [LANDING_HED, LANDING_SUB, LANDING_TITLE]) {
      expect(text).not.toMatch(/숨은|숨긴/u);
    }
  });
});

describe('leadBrands', () => {
  const labels = audit.questions.filter((label) => label.brandSupport.length > 0);

  it('shows the question page default brands with their no-label count and links that pick them', () => {
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) {
      const line = leadBrands(label);
      if (line === null) throw new Error(`${label.questionSlug} names brands`);
      const lines = brandLines(label, () => null);
      const agreedId = label.agreement?.brand.entityId;
      const shown = defaultBrands(lines).shown.toSorted(
        (a, b) => Number(b.entityId === agreedId) - Number(a.entityId === agreedId),
      );
      expect(line.brands.map((brand) => brand.name)).toEqual(shown.map((brand) => brand.name));
      expect(line.label).toBe(LEAD_BRANDS_LABEL);
      expect(line.caution).toBe(LEAD_BRANDS_CAUTION);
      for (const [index, brand] of line.brands.entries()) {
        const row = shown[index];
        if (row === undefined) throw new Error('one row per brand');
        expect(brand.noTextLabel).toBe(row.counts.noTextLabel);
        if (row.counts.named > 0) {
          expect(brand.count).toBe(`${String(row.counts.noTextLabel)}곳`);
          expect(brand.note).toBeNull();
        } else {
          expect(brand.count).toBeNull();
        }
        const [path, hash = ''] = brand.href.split('#');
        expect(path).toBe(`/q/${label.questionSlug}/`);
        const picked = pickedFromHash(
          `#${hash}`,
          lines.map((item) => item.key),
        );
        expect(picked[0]).toBe(row.key);
        expect(new Set(picked)).toEqual(new Set(shown.map((item) => item.key)));
      }
    }
  });

  it('says when the named brand count was zero instead of writing a bare zero of zero', () => {
    const label = labels[0];
    if (label === undefined) throw new Error('fixture has a question with brands');
    const zeroed: QuestionLabel = structuredClone(label);
    zeroed.brandSupport = zeroed.brandSupport.map((brand) => ({
      ...brand,
      counts: { ...brand.counts, named: 0, disclosed: 0, own: 0, otherBrand: 0, noTextLabel: 0 },
    }));
    const line = leadBrands(zeroed);
    for (const brand of line?.brands ?? []) {
      expect(brand.count).toBeNull();
      expect(brand.note).toBe(
        brand.notRead > 0
          ? `읽은 곳엔 이름 없음 · 못 읽은 곳 ${String(brand.notRead)}`
          : '이름 나온 곳 없음',
      );
    }
  });

  it("carries each brand's own GenRank.com brand page for the link beside its name", () => {
    for (const label of labels) {
      for (const brand of leadBrands(label)?.brands ?? []) {
        const support = label.brandSupport.find((item) => item.entityId === brand.entityId);
        expect(brand.genrankUrl).toBe(support?.genrankUrl);
        expect(brand.genrankUrl).toMatch(GENRANK_BRAND_URL_PATTERN);
      }
    }
  });

  it('says the pages were not read when a brand has unread pages and no named one', () => {
    const label = labels[0];
    if (label === undefined) throw new Error('fixture has a question with brands');
    const unread: QuestionLabel = structuredClone(label);
    unread.brandSupport = unread.brandSupport.map((brand) => ({
      ...brand,
      counts: {
        ...brand.counts,
        named: 0,
        disclosed: 0,
        own: 0,
        otherBrand: 0,
        noTextLabel: 0,
        notRead: 3,
      },
    }));
    const notes = leadBrands(unread)?.brands.map((brand) => brand.note);
    expect(notes?.every((note) => note === '읽은 곳엔 이름 없음 · 못 읽은 곳 3')).toBe(true);
  });

  it('leads with the agreed brand when it is the second of the two default brands', () => {
    const label = labels.find(
      (item) => defaultBrands(brandLines(item, () => null)).shown.length === 2,
    );
    if (label === undefined) throw new Error('fixture has a question with two default brands');
    const shown = defaultBrands(brandLines(label, () => null)).shown;
    const [first, second] = shown;
    if (first === undefined || second === undefined) throw new Error('two default brands');
    const base = label.agreement ?? {
      brand: { entityId: second.entityId, nameKo: second.name, genrankUrl: second.genrankUrl },
      surfaces: [],
      tiedBrands: [],
      rows: [],
      pages: 0,
      sharedPages: { k: 0, n: 0 },
      possibleTwinPages: 0,
      disclosedPages: { k: 0, n: 0 },
    };
    const agreedSecond = {
      ...label,
      agreement: {
        ...base,
        brand: { entityId: second.entityId, nameKo: second.name, genrankUrl: second.genrankUrl },
      },
    };
    expect(leadBrands(agreedSecond)?.brands.map((brand) => brand.name)).toEqual([
      second.name,
      first.name,
    ]);
    const agreedNeither = {
      ...label,
      agreement: { ...base, brand: { ...base.brand, entityId: 'not-a-default-brand' } },
    };
    expect(leadBrands(agreedNeither)?.brands.map((brand) => brand.name)).toEqual([
      first.name,
      second.name,
    ]);
  });

  it('is absent for a question whose answers name no brand', () => {
    const label = audit.questions[0];
    if (label === undefined) throw new Error('fixture has a question');
    expect(leadBrands({ ...label, brandSupport: [] })).toBeNull();
  });

  it('uses the tie wording when a hidden brand ties the fewest-named default brand', () => {
    const label = labels.find((item) => item.brandSupport.length >= 3);
    if (label === undefined) return;
    const tied: QuestionLabel = structuredClone(label);
    tied.brandSupport = tied.brandSupport.map((brand) => ({ ...brand, namedBy: ['chatgpt'] }));
    expect(leadBrands(tied)?.which).toContain('가장 많이 말한 브랜드 가운데 두 곳');
  });
});

describe('scene helpers', () => {
  it('cuts a long disclosure line at a space within the limit and keeps a short one whole', () => {
    expect(compactQuote('쿠팡 파트너스')).toBe('쿠팡 파트너스');
    const long =
      '이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.';
    expect(compactQuote(long)).toBe('이 포스팅은 쿠팡 파트너스 활동의…');
    const unbroken = '이포스팅은쿠팡파트너스활동의일환으로이에따른수수료를받습니다';
    expect(compactQuote(unbroken)).toBe(`${Array.from(unbroken).slice(0, 18).join('')}…`);
  });

  it('drops leading pictographs and enclosing quote marks and keeps the rest as it is', () => {
    expect(compactQuote('💁 이 포스팅은 쿠팡 파트너스 활동의 일환으로')).toBe(
      '이 포스팅은 쿠팡 파트너스 활동의…',
    );
    expect(compactQuote('💁🏻‍♀️✨ 제휴 링크 포함')).toBe('제휴 링크 포함');
    expect(compactQuote('제휴 링크 💁 포함')).toBe('제휴 링크 💁 포함');
    expect(compactQuote('#광고 포함')).toBe('#광고 포함');
    expect(compactQuote('"이 포스팅은 네이버 쇼핑 커넥트 활동의 일환으로"')).toBe(
      '이 포스팅은 네이버 쇼핑 커넥트…',
    );
    expect(compactQuote('"협찬"을 받았습니다')).toBe('"협찬"을 받았습니다');
    expect(compactQuote('이 글은 "협찬"')).toBe('이 글은 "협찬"');
    expect(compactQuote('「협찬」')).toBe('협찬');
    expect(compactQuote('"제휴 링크 포함"')).toBe('제휴 링크 포함');
  });

  it('copies the landing itself for the first chip and the chip hash for the others', () => {
    expect(landingScenePath('products-home-mattresses', true)).toBe('/');
    expect(landingScenePath('services-food', false)).toBe('/#c=services-food');
  });
});
