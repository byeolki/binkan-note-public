import { describe, expect, it } from 'vitest';
import { SiteAuditSchema } from '../../src/contracts/audit-schemas.ts';
import type { BrandPageClass, BrandStart, SiteAudit } from '../../src/contracts/types.ts';
import { loadDerivedSite } from '../../src/contracts/load-derived-site.ts';
import {
  LANDING_START_MAX_CHARS,
  answerArrivalTags,
  arrivalTag,
  arrivalTagFor,
  brandSinceLine,
  landingStartSentence,
  landingStartText,
} from '../../src/components/brand-since.ts';
import { graphemeCount } from '../../src/components/landing-result.ts';
import { landingCheck } from '../../src/components/landing-check.ts';
import { surfaceLabel } from '../../src/components/audit-data.ts';

const NAMES: Readonly<Record<string, string>> = {
  'openai/gpt': 'ChatGPT',
  'anthropic/claude': 'Claude',
  'google/gemini-new': 'Gemini',
  'serpapi/google-ai-overview': '구글 AI 개요',
  'serpapi/naver-ai-overview': '네이버 AI 브리핑',
};
const nameOf = (id: string): string => NAMES[id] ?? id;

const OWN_BLOG = 'https://blog.naver.com/zamone2024/224515339931';
const RANKE = 'https://blog.naver.com/ranke0/224254375268';
const HUEART = 'https://blog.naver.com/hueartdesign/224510139743';

function start(fields: Partial<BrandStart> & Pick<BrandStart, 'surfaceId'>): BrandStart {
  return { weeksNamed: 8, weeksAnswered: 8, startWeek: null, arrivalUrls: [], ...fields };
}

function brand(
  entityId: string,
  starts: BrandStart[],
  pages: { url: string; pageClass: BrandPageClass }[] = [],
) {
  return { entityId, starts, pages: pages.map((page) => ({ ...page, namedInDisclosure: null })) };
}

const YEOBAEK = { entityId: 'e-yeobaek', name: '여백 에센셜 매트리스', href: '/q/a/#yeobaek' };
const SEALY = { entityId: 'e-sealy', name: '씰리 (Sealy)', href: '/q/a/#sealy' };

const SEALY_SUPPORT = brand(
  SEALY.entityId,
  [
    start({
      surfaceId: 'serpapi/naver-ai-overview',
      weeksNamed: 2,
      startWeek: '2026-12-13',
      arrivalUrls: [HUEART],
    }),
    start({
      surfaceId: 'serpapi/google-ai-overview',
      weeksNamed: 1,
      startWeek: '2026-12-20',
      arrivalUrls: [RANKE],
    }),
  ],
  [
    { url: HUEART, pageClass: 'no_text_label' },
    { url: RANKE, pageClass: 'no_text_label' },
  ],
);
const YEOBAEK_SUPPORT = brand(
  YEOBAEK.entityId,
  [
    start({
      surfaceId: 'serpapi/naver-ai-overview',
      weeksNamed: 1,
      startWeek: '2026-12-20',
      arrivalUrls: [OWN_BLOG],
    }),
  ],
  [{ url: OWN_BLOG, pageClass: 'own' }],
);

describe('landingStartSentence', () => {
  const ROWS = [HUEART, RANKE];

  it('writes the 12-20 case about a row of the block, within the line budget', () => {
    const line = landingStartSentence(
      [SEALY, YEOBAEK],
      [SEALY_SUPPORT, YEOBAEK_SUPPORT],
      nameOf,
      ROWS,
    );
    expect(line).toEqual({
      entityId: SEALY.entityId,
      sentence:
        '씰리 (Sealy)는 구글 AI 개요가 8주 중 12월 20일 주에 처음 꼽았고, 이름이 나온 인용 글 1곳도 같은 AI가 그 주에 처음 인용했어요',
      href: SEALY.href,
      urls: [RANKE],
      tag: '씰리 (Sealy) · 구글 AI 개요가 12월 20일 주에 처음 인용 · 그 주에 처음 꼽음',
    });
    if (line === null) return;
    expect(graphemeCount(landingStartText(line))).toBe(93);
  });

  it('leaves out a start whose arrival pages are not rows of the block', () => {
    expect(landingStartSentence([YEOBAEK], [YEOBAEK_SUPPORT], nameOf, ROWS)).toBeNull();
    expect(landingStartSentence([SEALY], [SEALY_SUPPORT], nameOf, [])).toBeNull();
  });

  it('counts only the arrival pages that are rows of the block', () => {
    const both = brand(SEALY.entityId, [
      start({
        surfaceId: 'openai/gpt',
        weeksNamed: 1,
        startWeek: '2026-12-20',
        arrivalUrls: [OWN_BLOG, RANKE, HUEART],
      }),
    ]);
    const line = landingStartSentence([SEALY], [both], nameOf, [HUEART, RANKE]);
    expect(line?.urls).toEqual([HUEART, RANKE]);
    expect(line?.sentence).toContain('인용 글 2곳도 같은 AI가');
  });

  it('takes the latest start, then row order', () => {
    const later = brand(YEOBAEK.entityId, [
      start({
        surfaceId: 'openai/gpt',
        weeksNamed: 2,
        startWeek: '2026-12-13',
        arrivalUrls: [OWN_BLOG],
      }),
    ]);
    const rows = [OWN_BLOG, ...ROWS];
    // 씰리's latest start (12-20, 구글 AI 개요) beats 12-13.
    const picked = landingStartSentence([YEOBAEK, SEALY], [later, SEALY_SUPPORT], nameOf, rows);
    expect(picked?.entityId).toBe(SEALY.entityId);
    expect(picked?.sentence).toContain('구글 AI 개요가 8주 중 12월 20일 주에');
    const tie = brand(YEOBAEK.entityId, [
      start({
        surfaceId: 'openai/gpt',
        weeksNamed: 1,
        startWeek: '2026-12-20',
        arrivalUrls: [OWN_BLOG],
      }),
    ]);
    expect(
      landingStartSentence([YEOBAEK, SEALY], [tie, SEALY_SUPPORT], nameOf, rows)?.entityId,
    ).toBe(YEOBAEK.entityId);
  });

  it('takes a service in panel order when two started in the same week', () => {
    const twice = brand(SEALY.entityId, [
      start({
        surfaceId: 'openai/gpt',
        weeksNamed: 1,
        startWeek: '2026-12-20',
        arrivalUrls: [RANKE],
      }),
      start({
        surfaceId: 'anthropic/claude',
        weeksNamed: 1,
        startWeek: '2026-12-20',
        arrivalUrls: [RANKE],
      }),
    ]);
    expect(landingStartSentence([SEALY], [twice], nameOf, ROWS)?.sentence).toContain('ChatGPT가');
  });

  it('is null without a start that has an arrival page', () => {
    const noArrival = brand(SEALY.entityId, [
      start({ surfaceId: 'openai/gpt', weeksNamed: 1, startWeek: '2026-12-20' }),
      start({ surfaceId: 'anthropic/claude' }),
    ]);
    expect(landingStartSentence([SEALY], [noArrival], nameOf, ROWS)).toBeNull();
    const { entityId } = noArrival;
    expect(landingStartSentence([SEALY], [{ entityId }], nameOf, ROWS)).toBeNull();
  });

  it('drops the page count over its own budget, then gives up', () => {
    const lineFor = (length: number) =>
      landingStartSentence(
        [{ ...SEALY, name: '가'.repeat(length) }],
        [SEALY_SUPPORT],
        nameOf,
        ROWS,
      );
    const forms = Array.from({ length: 80 }, (_, i) => {
      const line = lineFor(i + 1);
      if (line === null) return 'none';
      expect(graphemeCount(landingStartText(line))).toBeLessThanOrEqual(LANDING_START_MAX_CHARS);
      return line.sentence.includes('인용 글 1곳도') ? 'full' : 'short';
    });
    const lastFull = forms.lastIndexOf('full');
    expect(forms.slice(0, lastFull + 1).every((form) => form === 'full')).toBe(true);
    expect(forms[lastFull + 1]).toBe('short');
    expect(forms.at(-1)).toBe('none');
    const full = lineFor(lastFull + 1);
    expect(full === null ? 0 : graphemeCount(landingStartText(full))).toBe(LANDING_START_MAX_CHARS);
  });
});

describe('brandSinceLine', () => {
  it('writes a start with an arrival page', () => {
    expect(brandSinceLine(YEOBAEK_SUPPORT.starts, nameOf)).toBe(
      '8주 중 처음 꼽힌 주 · 네이버 AI 브리핑 12월 20일 주 · 이름이 나온 글 1곳도 같은 AI가 그 주에 처음 인용',
    );
  });

  it('writes a start without one', () => {
    expect(
      brandSinceLine(
        [
          start({
            surfaceId: 'serpapi/google-ai-overview',
            weeksNamed: 2,
            startWeek: '2026-12-13',
          }),
        ],
        nameOf,
      ),
    ).toBe('8주 중 처음 꼽힌 주 · 구글 AI 개요 12월 13일 주');
  });

  it('groups the whole window and the other counts, in panel order, joined by " / "', () => {
    expect(
      brandSinceLine(
        [start({ surfaceId: 'openai/gpt' }), start({ surfaceId: 'anthropic/claude' })],
        nameOf,
      ),
    ).toBe('8주 내내 꼽음 · ChatGPT, Claude');
    expect(brandSinceLine([start({ surfaceId: 'google/gemini-new', weeksNamed: 3 })], nameOf)).toBe(
      '8주 중 3주 꼽음 · Gemini',
    );
    expect(
      brandSinceLine(
        [
          start({ surfaceId: 'openai/gpt' }),
          start({
            surfaceId: 'serpapi/naver-ai-overview',
            weeksNamed: 1,
            startWeek: '2026-12-20',
            arrivalUrls: [OWN_BLOG],
          }),
          start({ surfaceId: 'anthropic/claude' }),
          start({ surfaceId: 'google/gemini-new', weeksNamed: 3 }),
        ],
        nameOf,
      ),
    ).toBe(
      '8주 내내 꼽음 · ChatGPT, Claude / 8주 중 처음 꼽힌 주 · 네이버 AI 브리핑 12월 20일 주 · 이름이 나온 글 1곳도 같은 AI가 그 주에 처음 인용 / 8주 중 3주 꼽음 · Gemini',
    );
  });

  it('is null when no service answered every week', () => {
    expect(brandSinceLine([], nameOf)).toBeNull();
    expect(brandSinceLine(undefined, nameOf)).toBeNull();
  });
});

describe('arrivalTag', () => {
  it('writes the tag of a page row', () => {
    const [naver] = SEALY_SUPPORT.starts;
    if (naver?.startWeek === null || naver === undefined) throw new Error('a start');
    expect(arrivalTag(SEALY.name, { ...naver, startWeek: naver.startWeek }, nameOf)).toBe(
      '씰리 (Sealy) · 네이버 AI 브리핑이 12월 13일 주에 처음 인용 · 그 주에 처음 꼽음',
    );
  });

  it('tags only a page some brand start lists', () => {
    const brands = [{ name: SEALY.name, starts: SEALY_SUPPORT.starts }];
    expect(arrivalTagFor(RANKE, brands, nameOf)).toBe(
      '씰리 (Sealy) · 구글 AI 개요가 12월 20일 주에 처음 인용 · 그 주에 처음 꼽음',
    );
    expect(arrivalTagFor(OWN_BLOG, brands, nameOf)).toBeNull();
  });

  it('tags a page in the list of the citing service only, for every brand it arrived with', () => {
    const brands = [
      { name: SEALY.name, starts: SEALY_SUPPORT.starts },
      { name: YEOBAEK.name, starts: YEOBAEK_SUPPORT.starts },
    ];
    expect(answerArrivalTags([OWN_BLOG], 'serpapi/naver-ai-overview', brands, nameOf)).toEqual([
      '여백 에센셜 매트리스 · 네이버 AI 브리핑이 12월 20일 주에 처음 인용 · 그 주에 처음 꼽음',
    ]);
    expect(answerArrivalTags([OWN_BLOG], 'serpapi/google-ai-overview', brands, nameOf)).toEqual([]);
    expect(
      answerArrivalTags(
        ['https://m.example/a', RANKE],
        'serpapi/google-ai-overview',
        brands,
        nameOf,
      ),
    ).toEqual(['씰리 (Sealy) · 구글 AI 개요가 12월 20일 주에 처음 인용 · 그 주에 처음 꼽음']);
  });
});

describe('the fixture snapshot', () => {
  const site = loadDerivedSite('fixtures/snapshot/site-derived.json');
  const audit = site.audit as SiteAudit;
  const label = audit.questions.find((item) => item.questionSlug === 'mattress-best-value');

  it('has a start with an arrival page on the mattress question, first in its check block', () => {
    if (label === undefined) throw new Error('the mattress question');
    const check = landingCheck(label, (id) => surfaceLabel(site.surfaces, id));
    expect(check?.start?.sentence).toBe(
      '포근침대는 Gemini가 8주 중 12월 13일 주에 처음 꼽았고, 이름이 나온 인용 글 1곳도 같은 AI가 그 주에 처음 인용했어요',
    );
    expect(check?.rows[0]?.arrival).toBe(
      '포근침대 · Gemini가 12월 13일 주에 처음 인용 · 그 주에 처음 꼽음',
    );
    expect(check?.start?.urls).toEqual([check?.rows[0]?.url]);
    expect(check?.rows.slice(1).every((row) => row.arrival === null)).toBe(true);
  });

  it('sums its starts in the headline', () => {
    expect(audit.headline.starts).toMatchObject({
      slots: 95,
      whole: 90,
      started: 5,
      arrived: 1,
      weeks: 8,
    });
  });
});

describe('the contract', () => {
  const site = loadDerivedSite('fixtures/snapshot/site-derived.json');
  const audit = site.audit as SiteAudit;

  it('still parses a derived audit made before starts existed', () => {
    const older = structuredClone(audit);
    delete older.headline.starts;
    for (const question of older.questions) {
      for (const brand of question.brandSupport) delete brand.starts;
    }
    expect(older.questions.some((question) => question.brandSupport.length > 0)).toBe(true);
    expect(() => SiteAuditSchema.parse(older)).not.toThrow();
  });

  it('rejects an arrival page the brand row does not list as read', () => {
    const broken = structuredClone(audit);
    const entry = broken.questions
      .flatMap((question) => question.brandSupport)
      .find((item) => (item.starts ?? []).some((one) => one.arrivalUrls.length > 0));
    const first = entry?.starts?.find((one) => one.arrivalUrls.length > 0);
    if (first === undefined) throw new Error('an arrival');
    first.arrivalUrls = ['https://elsewhere.example/'];
    expect(() => SiteAuditSchema.parse(broken)).toThrow();
  });

  it('rejects headline totals that do not sum the starts', () => {
    const broken = structuredClone(audit);
    if (broken.headline.starts === undefined) throw new Error('totals');
    broken.headline.starts.arrived += 1;
    broken.headline.starts.started += 1;
    broken.headline.starts.slots += 1;
    expect(() => SiteAuditSchema.parse(broken)).toThrow();
  });
});
