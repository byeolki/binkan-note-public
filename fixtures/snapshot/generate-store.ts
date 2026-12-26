// Writes the synthetic raw store behind fixtures/snapshot/site-derived.json. Regenerate with:
//   npx tsx fixtures/snapshot/generate-store.ts <dir>
//   npm run derive -- --data-dir <dir>/store --curated <dir>/curated.json \
//     --brand-hosts <dir>/brand-hosts.json --now 2026-12-14T00:00:00Z \
//     --out fixtures/snapshot/site-derived.json
//   npx prettier --write fixtures/snapshot/site-derived.json
// (the repository formats every JSON file, so the derive output is formatted before committing).
// The store is the analysis tests' sample scenario plus: a second category, so one brand is covered
// twice and has an audit without gaps; a gap question whose answers cite no page; one gap
// answer whose text names the brand while GenRank's list for it does not; and the source-audit
// scenario of audit-scenario.ts (a mattress category and page audits for two editions).

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  BRAND,
  CATEGORY,
  LEAD,
  OTHER,
  RIVAL,
  SAMPLE_BRAND_HOSTS,
  SURFACES,
  WEEKS,
  sampleCurated,
  sampleSpec,
  writeStore,
  type AnswerSpec,
  type StoreSpec,
} from '../../tests/unit/derive-store.ts';
import {
  AUDIT_ENTITIES,
  MATTRESS_CATEGORY,
  MATTRESS_CATEGORY_SPEC,
  ROOMFIT,
  ROOMFIT_WEBSITE,
  SLEEPLAB,
  auditAnswers,
  writeAuditStore,
} from './audit-scenario.ts';

const DESSERT_CATEGORY = 'test-desserts';
const DESSERT_QUESTIONS = [
  { slug: 'q-gelato', text: '젤라또 맛집 추천해줘', score: 70 },
  { slug: 'q-cake', text: '케이크 예쁜 카페는?', score: 60 },
];
const DESSERT_RANKINGS_TOTAL = 20;
const TEXT_MENTION = { slug: 'q-premium', week: '2026-12-13', model: 'anthropic/claude' };
const UNCITED_QUESTION = { slug: 'q-quiet', text: '조용한 카페 알려줘', score: 40 };

/** Rivals on every surface without a single citation; the brand only in the first week. */
function uncitedAnswers(week: string, slug: string): AnswerSpec[] | null {
  if (slug !== UNCITED_QUESTION.slug || !WEEKS.some((kept) => kept.week === week)) return null;
  return SURFACES.map((surface, index) => ({
    model: surface.id,
    entities: week === WEEKS[0]?.week && index === 0 ? [BRAND.id, LEAD.id] : [LEAD.id, RIVAL.id],
    text: `${LEAD.name}와 ${RIVAL.name}이 조용한 편입니다.`,
  }));
}

function dessertAnswers(week: string, slug: string): AnswerSpec[] | null {
  if (!DESSERT_QUESTIONS.some((question) => question.slug === slug)) return null;
  // Every surface names both covered brands, so neither has a gap here.
  if (!WEEKS.some((kept) => kept.week === week)) return null;
  return SURFACES.map((surface) => ({
    model: surface.id,
    entities: [OTHER.id, BRAND.id],
    text: `${OTHER.name}와 ${BRAND.name}의 디저트가 인기입니다.`,
  }));
}

function withTextMention(answers: AnswerSpec[] | null, week: string, slug: string) {
  if (answers === null || slug !== TEXT_MENTION.slug || week !== TEXT_MENTION.week) return answers;
  return answers.map((answer) =>
    answer.model === TEXT_MENTION.model
      ? {
          ...answer,
          text: `${answer.text ?? ''}\n3. ${BRAND.name}: 조용한 분위기라는 후기가 있습니다.`,
        }
      : answer,
  );
}

function snapshotSpec(): StoreSpec {
  const base = sampleSpec();
  const [cafes, ...rest] = base.categories;
  if (cafes === undefined) throw new Error('the sample scenario lost its category');
  return {
    ...base,
    categories: [
      { ...cafes, questions: [...cafes.questions, UNCITED_QUESTION] },
      ...rest,
      {
        key: DESSERT_CATEGORY,
        questions: DESSERT_QUESTIONS,
        rankings: [
          { ...OTHER, rank: 1 },
          { ...BRAND, rank: 4 },
        ],
        total: DESSERT_RANKINGS_TOTAL,
        history: {
          [OTHER.id]: [2, 1, 1, 2, 1, 1, 1, 1],
          [BRAND.id]: [5, 4, 6, 5, 4, 3, 4, 4],
        },
      },
      MATTRESS_CATEGORY_SPEC,
    ],
    entities: [...base.entities, ...AUDIT_ENTITIES],
    answers: (week, slug) =>
      withTextMention(base.answers(week, slug), week, slug) ??
      uncitedAnswers(week, slug) ??
      dessertAnswers(week, slug) ??
      auditAnswers(week, slug),
    entityAliases: { ...base.entityAliases, [LEAD.id]: ['리드 커피', 'Lead Coffee'] },
    entityWebsites: { [ROOMFIT.id]: ROOMFIT_WEBSITE },
  };
}

/** Fixed build time, equal to the store's generatedAt, so every regeneration writes the same bytes. */
export const SNAPSHOT_NOW = '2026-12-14T00:00:00Z';

/** Writes `<dir>/store`, `<dir>/curated.json` and `<dir>/brand-hosts.json` for `npm run derive`. */
export function writeSnapshotInputs(dir: string): void {
  mkdirSync(dir, { recursive: true });
  writeStore(join(dir, 'store'), snapshotSpec());
  writeAuditStore(join(dir, 'store'));
  const curated = sampleCurated({
    categories: [
      { key: CATEGORY, nameKo: '테스트 카페', coveredTopN: 4 },
      { key: DESSERT_CATEGORY, nameKo: '테스트 디저트', coveredTopN: 2 },
      { key: MATTRESS_CATEGORY, nameKo: '매트리스', coveredTopN: 1 },
    ],
  });
  writeFileSync(join(dir, 'curated.json'), `${JSON.stringify(curated, null, 2)}\n`);
  const brandHosts = {
    ...SAMPLE_BRAND_HOSTS,
    brands: {
      ...SAMPLE_BRAND_HOSTS.brands,
      [RIVAL.id]: { hosts: ['rival-coffee.example'], pathPrefixes: [] },
      [OTHER.id]: { hosts: ['other-bakery.example'], pathPrefixes: [] },
      [SLEEPLAB.id]: { hosts: ['sleeplab.example'], pathPrefixes: [] },
    },
  };
  writeFileSync(join(dir, 'brand-hosts.json'), `${JSON.stringify(brandHosts, null, 2)}\n`);
}

const entry = process.argv[1];
if (entry !== undefined && pathToFileURL(entry).href === import.meta.url) {
  const dir = process.argv[2];
  if (dir === undefined) throw new Error('usage: generate-store.ts <dir>');
  writeSnapshotInputs(dir);
}
