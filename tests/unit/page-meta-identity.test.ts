import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SITE_AUDIT_FIXTURE } from '../../src/contracts/fixtures/audit.ts';
import { loadDerivedSite } from '../../src/contracts/load-derived-site.ts';
import { allPageMeta } from '../../src/og/page-meta.ts';

/*
 * The landing's h1 and first screen changed with the redesign; the page titles, descriptions and
 * share cards did not. The snapshot holds every page's meta as it shipped before the redesign, so a
 * copy change on screen cannot reach a <title>, a description or an og image unnoticed. The files
 * are plain text, so the formatter leaves the JSON exactly as the test wrote it.
 */

const site = loadDerivedSite('fixtures/snapshot/site-derived.json');

describe('page meta', () => {
  it('stays as shipped for every page of the fixture edition', async () => {
    await expect(
      JSON.stringify(allPageMeta(site, SITE_AUDIT_FIXTURE), null, 2),
    ).toMatchFileSnapshot('__snapshots__/page-meta-fixture.txt');
  });

  it('stays as shipped without an audit', async () => {
    await expect(JSON.stringify(allPageMeta(site, undefined), null, 2)).toMatchFileSnapshot(
      '__snapshots__/page-meta-no-audit.txt',
    );
  });

  it('never reads the landing h1, so the h1 can change without touching the title', () => {
    for (const path of ['src/og/page-meta.ts', 'src/layouts/Base.astro']) {
      expect(readFileSync(path, 'utf8'), path).not.toMatch(/LANDING_HED\b/u);
    }
  });
});
