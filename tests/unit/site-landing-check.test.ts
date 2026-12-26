import { describe, expect, it } from 'vitest';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import type { BrandSupport, QuestionLabel } from '../../src/contracts/types.ts';
import { leadBrands } from '../../src/components/landing-brands.ts';
import { landingCheck } from '../../src/components/landing-check.ts';
import { CheckBrandsSchema, MAX_URL_LENGTH } from '../../src/components/page-seen.ts';

const nameOf = (id: string): string => `AI ${id}`;
const fixture = SITE_AUDIT_FIXTURE.questions.find((label) => leadBrands(label) !== null);

/** The brand with exactly these pages without a text label found, and its counts to match. */
function withNoLabelUrls(brand: BrandSupport, urls: readonly string[]): BrandSupport {
  const pages = [
    ...urls.map((url) => ({ url, pageClass: 'no_text_label' as const, namedInDisclosure: null })),
    ...brand.pages.filter((page) => page.pageClass !== 'no_text_label'),
  ];
  const noTextLabel = urls.length;
  const named = brand.counts.named - brand.counts.noTextLabel + noTextLabel;
  return { ...brand, pages, counts: { ...brand.counts, noTextLabel, named } };
}

function leadIds(label: QuestionLabel): string[] {
  return leadBrands(label)?.brands.map((brand) => brand.entityId) ?? [];
}

/** The fixture question with its lead brands' pages replaced, in lead order. */
function withLeadPages(label: QuestionLabel, pages: readonly (readonly string[])[]): QuestionLabel {
  const ids = leadIds(label);
  return {
    ...label,
    brandSupport: label.brandSupport.map((brand) => {
      const index = ids.indexOf(brand.entityId);
      const urls = pages[index];
      return urls === undefined ? brand : withNoLabelUrls(brand, urls);
    }),
  };
}

const url = (name: string): string => `https://blog.example.com/${name}`;

describe('landingCheck', () => {
  it('needs a fixture question with lead brands', () => {
    expect(fixture).toBeDefined();
    expect(leadIds(fixture as QuestionLabel)).toHaveLength(2);
  });

  it('lists the open pages in lead-brand order, each once with every lead brand naming it', () => {
    if (fixture === undefined) return;
    const shared = url('shared');
    const label = withLeadPages(fixture, [
      [url('a1'), shared, url('a3'), url('a4-folded')],
      [url('b1'), shared],
    ]);
    const check = landingCheck(label, nameOf);
    const [first, second] = leadBrands(label)?.brands ?? [];
    if (check === null || first === undefined || second === undefined) throw new Error('a block');
    expect(check.rows.map((row) => [row.url, row.names])).toEqual([
      [url('a1'), [first.name]],
      [shared, [first.name, second.name]],
      [url('a3'), [first.name]],
      [url('b1'), [second.name]],
    ]);
    expect(check.brands).toEqual([
      {
        name: first.name,
        total: first.noTextLabel,
        urls: [url('a1'), shared, url('a3'), url('a4-folded')],
        listed: 3,
        note: null,
      },
      {
        name: second.name,
        total: second.noTextLabel,
        urls: [url('b1'), shared],
        listed: 2,
        note: null,
      },
    ]);
    expect(check.brands.map((brand) => brand.total)).toEqual([4, 2]);
  });

  it('names a shared page under both brands even when it is behind the second brand fold', () => {
    if (fixture === undefined) return;
    const shared = url('shared');
    const label = withLeadPages(fixture, [[shared], [url('b1'), url('b2'), url('b3'), shared]]);
    const check = landingCheck(label, nameOf);
    const names = leadBrands(label)?.brands.map((brand) => brand.name) ?? [];
    expect(check?.rows[0]).toMatchObject({ url: shared, names });
    expect(check?.rows).toHaveLength(4);
    expect(check?.brands[1]?.listed).toBe(4);
  });

  it('leaves out pages that cannot carry the buttons and keeps them in M', () => {
    if (fixture === undefined) return;
    const tooLong = `https://blog.example.com/${'x'.repeat(MAX_URL_LENGTH)}`;
    const label = withLeadPages(fixture, [['ftp://files.example.com/a', tooLong, url('ok')], []]);
    const check = landingCheck(label, nameOf);
    expect(check?.rows.map((row) => row.url)).toEqual([url('ok')]);
    // M still counts them; the record cannot hold them, and the browser reads the brands back.
    expect(check?.brands[0]).toMatchObject({ total: 3, urls: [url('ok')], listed: 1 });
    expect(CheckBrandsSchema.safeParse(JSON.parse(JSON.stringify(check?.brands))).success).toBe(
      true,
    );
  });

  it('keeps the first-screen note of a brand no read page names', () => {
    if (fixture === undefined) return;
    const ids = leadIds(fixture);
    const label = withLeadPages(fixture, [[], [url('b1')]]);
    const silent: QuestionLabel = {
      ...label,
      brandSupport: label.brandSupport.map((brand) =>
        brand.entityId === ids[0]
          ? {
              ...brand,
              pages: [],
              counts: {
                ...brand.counts,
                named: 0,
                disclosed: 0,
                own: 0,
                otherBrand: 0,
                noTextLabel: 0,
              },
            }
          : brand,
      ),
    };
    const check = landingCheck(silent, nameOf);
    const lead = leadBrands(silent);
    expect(check?.brands[0]?.note).toBe(lead?.brands[0]?.note);
    expect(check?.brands[0]?.note).not.toBeNull();
    expect(check?.brands.map((brand) => brand.total)).toEqual(
      lead?.brands.map((brand) => brand.noTextLabel),
    );
  });

  it('is null without a page that carries the buttons, or without brands', () => {
    if (fixture === undefined) return;
    expect(landingCheck(withLeadPages(fixture, [[], []]), nameOf)).toBeNull();
    expect(
      landingCheck(withLeadPages(fixture, [['ftp://files.example.com/a'], []]), nameOf),
    ).toBeNull();
    expect(landingCheck({ ...fixture, brandSupport: [] }, nameOf)).toBeNull();
  });

  it('matches the first-screen row M on every fixture question', () => {
    for (const label of SITE_AUDIT_FIXTURE.questions) {
      const check = landingCheck(label, nameOf);
      if (check === null) continue;
      expect(check.brands.map((brand) => [brand.name, brand.total])).toEqual(
        leadBrands(label)?.brands.map((brand) => [brand.name, brand.noTextLabel]),
      );
      expect(CheckBrandsSchema.safeParse(JSON.parse(JSON.stringify(check.brands))).success).toBe(
        true,
      );
    }
  });
});
