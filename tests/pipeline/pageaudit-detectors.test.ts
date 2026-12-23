import { cpSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadPageAudits } from '../../src/contracts/index.ts';
import { inspectFetched, inspectUnfetched } from '../../src/pipeline/pageaudit-detectors.ts';
import type { AuditTarget } from '../../src/pipeline/pageaudit.ts';
import { main } from '../../scripts/pageaudit.ts';
import { tempDir } from './helpers.ts';

const SENTENCE = '독립 스프링 구조라 옆 사람이 뒤척여도 진동이 거의 전해지지 않습니다.';
const BRAND = {
  id: 'e-sleeplab',
  name: '슬립랩',
  slug: 'sleeplab',
  aliases: [],
  website: 'https://www.sleeplab.example',
};
const TARGET: AuditTarget = {
  url: 'https://blog.naver.com/sample-sleeper/224000000001',
  genrankType: 'blog',
  citedBy: [
    {
      questionSlug: 'mattress-best-value',
      categories: ['products-home-mattresses'],
      surfaceId: 'openai/gpt-5.5',
      responseText: `매트리스를 고를 때 볼 점입니다.\n${SENTENCE}`,
      entities: [BRAND],
    },
  ],
};
const FILLER = '침대 옆에 둔 협탁과 조명까지 함께 바꾸니 방 분위기가 한결 차분해졌어요. '.repeat(8);
const HTML = `<html><head><meta property="og:title" content="매트리스 석 달 사용기"></head><body>
<div class="se-module-oglink-line-banner">이 포스팅은 네이버 쇼핑 커넥트 활동의 일환으로 판매 발생 시 수수료를 제공받습니다.</div>
<div class="se-main-container"><p>${FILLER}</p><p>독립 스프링 구조라서 옆 사람이 뒤척여도 진동이 거의 전해지지 않아요.</p></div>
</body></html>`;

describe('page audit detectors', () => {
  it('reads the Naver header label, the title and copied pairs from a fetched page', () => {
    const findings = inspectFetched(
      {
        url: TARGET.url,
        finalUrl: 'https://m.blog.naver.com/sample-sleeper/224000000001',
        html: HTML,
      },
      TARGET,
    );
    expect(findings.pageType).toBe('blog');
    expect(findings.title).toBe('매트리스 석 달 사용기');
    expect(findings.language).toBe('ko');
    expect(findings.scriptRendered).toBe(false);
    expect(findings.disclosures).toContainEqual(
      expect.objectContaining({ rule: 'shopping_connect', class: 'label_text' }),
    );
    expect(findings.pairs).toEqual([
      expect.objectContaining({
        questionSlug: 'mattress-best-value',
        surfaceId: 'openai/gpt-5.5',
        answerSentenceIndex: 1,
        answerSentence: SENTENCE,
      }),
    ]);
    expect(JSON.stringify(findings)).not.toContain('협탁');
  });

  it("matches a brand's own site without page text", () => {
    const target = { ...TARGET, url: 'https://www.sleeplab.example/mattress', genrankType: null };
    expect(inspectUnfetched(target)).toEqual({
      pageType: 'other',
      sellerOwned: [{ entityId: 'e-sleeplab', name: '슬립랩', signal: 'website' }],
    });
  });
});

describe('page audit CLI', () => {
  it('needs SITE_URL', async () => {
    await expect(
      main(['--data-dir', 'fixtures/raw'], {
        now: () => new Date(),
        log: () => undefined,
        env: {},
      }),
    ).rejects.toThrow(/SITE_URL/);
  });

  it('audits a sealed week of the store and logs the counts', async () => {
    const dataDir = tempDir('bn-pageaudit-cli-');
    cpSync('fixtures/raw', dataDir, { recursive: true });
    const lines: string[] = [];
    const userAgents = new Set<string | null>();
    const code = await main(['--data-dir', dataDir, '--week', '2026-12-13'], {
      now: () => new Date('2026-12-21T00:00:00.000Z'),
      log: (line) => lines.push(line),
      env: { SITE_URL: 'https://site.example' },
      fetch: (_input, init) => {
        userAgents.add(new Headers(init?.headers).get('user-agent'));
        return Promise.resolve(new Response('gone', { status: 410 }));
      },
      sleep: () => Promise.resolve(),
    });
    expect(code).toBe(0);
    expect([...userAgents]).toEqual(['binkan-note-pagecheck/1.0 (+https://site.example/about)']);
    expect(lines[0]).toMatch(/^page audit 2026-12-13: \d+ cited pages/);
    expect(loadPageAudits(join(dataDir, 'pageaudit'), '2026-12-13').all().length).toBeGreaterThan(
      0,
    );
  });
});
