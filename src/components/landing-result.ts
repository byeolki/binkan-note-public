/*
 * The landing's first-screen result: one finished result per purchase category chip, computed from
 * the derived audit only, so every figure the first screen shows is reproduced in a unit test.
 */
import { questionChanged } from '@contracts/audit-schemas.ts';
import type {
  AnswerView,
  AuditSource,
  CategoryAudit,
  CopiedPair,
  Count,
  Headline,
  QuestionAgreement,
  QuestionLabel,
  SiteAudit,
  ToggleEffect,
} from '@contracts/types.ts';
import { answerEvidence, orderedCategories } from './audit-data.ts';
import {
  bannerLinkText,
  disclosureView,
  normalizeQuote,
  type DisclosureLine,
} from './disclosure-view.ts';
import { floorCount, shortDate } from './label-copy.ts';

/*
 * Short chip names, so five purchase chips share one row from 360px. Categories outside the map
 * keep their full name.
 */
const CHIP_NAMES: Readonly<Record<string, string>> = {
  'products-home-mattresses': '매트리스',
  'services-education-home-learning': '학습지',
  'services-food': '밀키트',
  'services-education-online': '인강',
  'services-travel-booking': '여행',
};

/*
 * Words a chip's question must hold so the result under a short chip name is about that name: a
 * category may feature a question about another of its parts (the food category's delivery
 * question under the 밀키트 chip). Chips without an entry carry the full category name.
 */
const CHIP_SUBJECTS: Readonly<Record<string, readonly string[]>> = {
  'products-home-mattresses': ['매트리스'],
  'services-education-home-learning': ['학습'],
  'services-food': ['밀키트'],
  'services-education-online': ['인강', '강의'],
  'services-travel-booking': ['여행', '투어', '예약', '항공', '숙박'],
};

/** Whether a question is about its chip's short name; always true for a full category name. */
export function matchesChip(categoryKey: string, questionText: string): boolean {
  const subjects = CHIP_SUBJECTS[categoryKey];
  return subjects === undefined || subjects.some((word) => questionText.includes(word));
}

export interface LandingChip {
  categoryKey: string;
  /** The chip's short name. */
  name: string;
  /** The category's full name, for the chip's title and the result's category line. */
  nameKo: string;
  question: QuestionLabel;
}

function bySlug(a: QuestionLabel, b: QuestionLabel): number {
  return a.questionSlug < b.questionSlug ? -1 : a.questionSlug > b.questionSlug ? 1 : 0;
}

/**
 * The category's question whose result can show a sentence struck in place: the one with the most
 * similar pair on a disclosed page; without such a pair in the category, the one with the most
 * disclosed cited pages. Ties by slug.
 */
export function defaultQuestion(
  audit: Pick<SiteAudit, 'questions'>,
  categoryKey: string,
): QuestionLabel | undefined {
  const inCategory = audit.questions.filter((label) => label.categoryKey === categoryKey);
  const similarity = (label: QuestionLabel): number => bestDisclosedPair(label)?.jaccard ?? -1;
  const withPair = inCategory.filter((label) => bestDisclosedPair(label) !== undefined);
  if (withPair.length > 0) {
    return withPair.toSorted((a, b) => similarity(b) - similarity(a) || bySlug(a, b))[0];
  }
  return inCategory.toSorted(
    (a, b) => b.counts.disclosedPages.k - a.counts.disclosedPages.k || bySlug(a, b),
  )[0];
}

/** What the polite status says when a chip switches the result in place. */
export function chipSaidLine(chip: Pick<LandingChip, 'nameKo' | 'question'>): string {
  return `${chip.nameKo} 질문의 결과를 보여 줘요: ${chip.question.questionText}`;
}

/**
 * The polite status after a chip switch: the new question, then the count line that now leads its
 * result, so the status reads what the screen shows first.
 */
export function chipSaidText(chip: Pick<LandingChip, 'nameKo' | 'question'>): string {
  const { n, k } = chip.question.counts.disclosedPages;
  return `${chipSaidLine(chip)} 인용 페이지 ${String(n)}곳 중 ${floorCount(k, '곳')}에 표시가 있어요.`;
}

/**
 * The question a chip shows: among the category's questions about the chip's name that cite at
 * least one disclosed page, the one with the strongest disclosure evidence by the default order (the
 * most similar pair on a disclosed page, else the most disclosed cited pages). The result leads
 * with that evidence, so a question where no disclosed page was found never stands for a chip.
 * Undefined when no such question exists: the chip is then left off rather than shown over a
 * question about something else or over an empty result, since the question set moves from week to
 * week.
 */
export function chipQuestion(
  audit: Pick<SiteAudit, 'questions'>,
  categoryKey: string,
): QuestionLabel | undefined {
  const disclosedMatching = audit.questions.filter(
    (label) =>
      label.categoryKey === categoryKey &&
      matchesChip(categoryKey, label.questionText) &&
      label.counts.disclosedPages.k > 0,
  );
  return defaultQuestion({ questions: disclosedMatching }, categoryKey);
}

/**
 * The agreement a landing result shows: only one whose shared count cannot be raised by a twin
 * page the merge could not rule out, so the first screen never states a count that may move.
 */
export function landingAgreement(
  label: Pick<QuestionLabel, 'agreement'>,
): QuestionAgreement | null {
  const { agreement } = label;
  return agreement !== null && agreement.possibleTwinPages === 0 ? agreement : null;
}

/** The agreement a chip result shows, and the short name of its question when it is not the chip's. */
export interface ChipAgreement {
  label: QuestionLabel & { agreement: QuestionAgreement };
  /** "스프링 매트리스" when the agreement comes from another question of the chip's category. */
  asked: string | null;
}

/*
 * Particles that may close the subject word ("매트리스는", "인강은"); dropped from the short name
 * so it reads as a noun before "질문에서는". Longer ones first, so "에서" goes before "서".
 */
const TRAILING_PARTICLES = [
  '에서는',
  '으로는',
  '에서',
  '으로',
  '이나',
  '은',
  '는',
  '이',
  '가',
  '을',
  '를',
  '도',
  '만',
  '의',
  '에',
  '로',
  '나',
  '와',
  '과',
] as const;

/** Punctuation that may end a question: "가성비 좋은 매트리스는?". */
const TRAILING_MARKS = /[\s?!.,…~]+$/u;

/** `word` without one trailing particle, when the part kept is at least `minLength` long. */
function withoutParticle(word: string, minLength: number): string {
  const particle = TRAILING_PARTICLES.find(
    (item) => word.endsWith(item) && word.length - item.length >= minLength,
  );
  return particle === undefined ? word : word.slice(0, word.length - particle.length);
}

/**
 * The question's words up to the end of the word that holds the chip's subject, without a
 * particle or question mark after it: "스프링 매트리스" for "스프링 매트리스 좋은 브랜드 추천해 줘",
 * "가성비 좋은 매트리스" for "가성비 좋은 매트리스는?". The landing names the question this briefly
 * so the agreement sentence stays short enough for the first screen; a question without a subject
 * word keeps its text without the closing mark.
 */
export function askedName(categoryKey: string, questionText: string): string {
  const text = questionText.trim();
  const found = (CHIP_SUBJECTS[categoryKey] ?? [])
    .map((word) => ({ word, start: text.indexOf(word) }))
    .filter(({ start }) => start >= 0)
    .toSorted((a, b) => a.start - b.start)[0];
  if (found === undefined) return text.replace(TRAILING_MARKS, '');
  const subjectEnd = found.start + found.word.length;
  const wordEnd = text.slice(subjectEnd).search(/\s/u);
  const upToWord = wordEnd < 0 ? text : text.slice(0, subjectEnd + wordEnd);
  return withoutParticle(upToWord.replace(TRAILING_MARKS, ''), subjectEnd);
}

/** "스프링 매트리스 질문에서는 AI 다섯 곳이 …": the sentence names a question that is not the chip's. */
export function namedAgreementLine(asked: string | null, line: string): string {
  return asked === null ? line : `${asked} 질문에서는 ${line}`;
}

/** The agreement of a chip's own question, when the landing can show it. */
export function chipAgreement(chip: Pick<LandingChip, 'question'>): ChipAgreement | null {
  const own = landingAgreement(chip.question);
  return own === null ? null : { label: { ...chip.question, agreement: own }, asked: null };
}

/**
 * The agreement the first chip's result shows: the category's agreement question when it is about
 * the chip's name, differs from the chip's question, cites a disclosed page and can be shown on the
 * landing; else the chip's own agreement. The other chips keep their own question's agreement,
 * since the category question may be about another buyer (공무원 인강 under 중학생 인강), and a
 * question without a disclosed page would put "표시 찾지 못함" under a result that leads with
 * disclosed pages.
 */
export function firstChipAgreement(
  audit: Pick<SiteAudit, 'questions' | 'categories'>,
  chip: Pick<LandingChip, 'categoryKey' | 'question'>,
): ChipAgreement | null {
  const category = audit.categories.find((item) => item.categoryKey === chip.categoryKey);
  const featured = audit.questions.find(
    (label) =>
      label.questionSlug === category?.agreementQuestionSlug &&
      label.questionSlug !== chip.question.questionSlug &&
      label.counts.disclosedPages.k > 0 &&
      matchesChip(chip.categoryKey, label.questionText),
  );
  const featuredAgreement = featured === undefined ? null : landingAgreement(featured);
  if (featured === undefined || featuredAgreement === null) return chipAgreement(chip);
  return {
    label: { ...featured, agreement: featuredAgreement },
    asked: askedName(chip.categoryKey, featured.questionText),
  };
}

/** The agreement each chip's result shows, in chip order. */
export function chipAgreements(
  audit: Pick<SiteAudit, 'questions' | 'categories'>,
  chips: readonly LandingChip[],
): (ChipAgreement | null)[] {
  return chips.map((chip, index) =>
    index === 0 ? firstChipAgreement(audit, chip) : chipAgreement(chip),
  );
}

/**
 * Fails the build when a chip's question is not about the chip's short name. `chipQuestion` never
 * returns such a question, so this only catches a fault in the code, never one in the data.
 */
export function assertChipsMatch(chips: readonly LandingChip[]): void {
  const wrong = chips.filter((chip) => !matchesChip(chip.categoryKey, chip.question.questionText));
  if (wrong.length > 0) {
    const names = wrong.map((chip) => `${chip.name}: ${chip.question.questionText}`).join('; ');
    throw new Error(`landing chip question does not match its chip name (${names})`);
  }
}

/**
 * One chip per purchase category that has a question about the chip's name with a disclosed cited
 * page, in the headline's category order.
 */
export function landingChips(audit: SiteAudit): LandingChip[] {
  const chips = orderedCategories(audit)
    .filter((category) => category.purchase)
    .flatMap((category: CategoryAudit) => {
      const question = chipQuestion(audit, category.categoryKey);
      if (question === undefined) return [];
      return [
        {
          categoryKey: category.categoryKey,
          name: CHIP_NAMES[category.categoryKey] ?? category.nameKo,
          nameKo: category.nameKo,
          question,
        },
      ];
    });
  assertChipsMatch(chips);
  return chips;
}

/** The most similar pair whose page carries a visible disclosure; the first one on a tie. */
export function bestDisclosedPair(label: Pick<QuestionLabel, 'pairs'>): CopiedPair | undefined {
  let best: CopiedPair | undefined;
  for (const pair of label.pairs) {
    if (pair.pageDisclosed && (best === undefined || pair.jaccard > best.jaccard)) best = pair;
  }
  return best;
}

/** Distinct answer sentences paired with a sentence on a page that carries a visible disclosure. */
export function disclosedSentenceCount(label: Pick<QuestionLabel, 'answers' | 'pairs'>): number {
  const disclosed = new Set(
    label.pairs.filter((pair) => pair.pageDisclosed).map((pair) => pair.id),
  );
  return label.answers
    .flatMap((answer) => answer.sentences)
    .filter((sentence) => sentence.pairIds.some((id) => disclosed.has(id))).length;
}

export interface PairExcerpt {
  pair: CopiedPair;
  answer: AnswerView;
  /** The answer's sentence before the paired one, for context; null at the start. */
  before: string | null;
  sentence: string;
  after: string | null;
  /** Pages the answer cited, and how many of them carry a visible disclosure. */
  evidence: { cited: number; disclosed: number };
  source: AuditSource | undefined;
  /** The page's first disclosure line, shown inside the page column. */
  disclosure: DisclosureLine | undefined;
}

/** The paired sentence inside its answer, with one sentence on each side. */
export function pairExcerpt(label: QuestionLabel, pair: CopiedPair): PairExcerpt | undefined {
  for (const answer of label.answers) {
    if (answer.surfaceId !== pair.surfaceId) continue;
    const index = answer.sentences.findIndex((sentence) => sentence.pairIds.includes(pair.id));
    const sentence = answer.sentences[index];
    if (sentence === undefined) continue;
    const source = label.sources.find((item) => item.url === pair.url);
    return {
      pair,
      answer,
      before: answer.sentences[index - 1]?.text ?? null,
      sentence: sentence.text,
      after: answer.sentences[index + 1]?.text ?? null,
      evidence: answerEvidence(label, answer),
      source,
      disclosure: source === undefined ? undefined : disclosureView(source.disclosures).lines[0],
    };
  }
  return undefined;
}

/*
 * The landing switch strikes only the one sentence it shows. What the same switch does on the
 * question page is stated apart, on toggleEffect's basis: answers struck whole, then sentences in
 * the other answers, so the two numbers never count one sentence twice.
 */
export const SWITCH_OFF_LINE = '켜면 답변 속에서도 이 문장에 줄을 그어요.';
export const SWITCH_ON_LINE = '켰어요. 이 문장에 줄을 그었어요.';

/**
 * What the switch strikes on the question page, e.g. "답변 1개 전체와 다른 답변의 문장 2개", or null
 * when it strikes nothing there.
 */
export function strikeTarget(effect: ToggleEffect): string | null {
  const parts = [
    ...(effect.answers > 0 ? [`답변 ${String(effect.answers)}개 전체`] : []),
    ...(effect.sentences > 0
      ? [`${effect.answers > 0 ? '다른 답변의 ' : '답변 '}문장 ${String(effect.sentences)}개`]
      : []),
  ];
  return parts.length === 0 ? null : parts.join('와 ');
}

/** What '협찬 빼고 보기' strikes on the question page, or null when it strikes nothing there. */
export function questionPageStrikeLine(effect: ToggleEffect): string | null {
  const target = strikeTarget(effect);
  return target === null ? null : `질문 페이지에서는 ${target}에 줄을 그어요.`;
}

/** The question-page effect of the switch for a result without a pair, folded pages included. */
export function questionPageEffectNote(effect: ToggleEffect): string {
  const target = strikeTarget(effect);
  const fold = effect.pages > 0 ? `인용 페이지 ${String(effect.pages)}곳을 접어요.` : null;
  const lead = "질문 페이지에서 '협찬 빼고 보기'를 켜면";
  if (target === null) {
    return fold === null ? "이 질문에서는 '협찬 빼고 보기'로 가릴 것이 없어요." : `${lead} ${fold}`;
  }
  return fold === null
    ? `${lead} ${target}에 줄을 그어요.`
    : `${lead} ${target}에 줄을 긋고 ${fold}`;
}

/**
 * Whether "결제 전에 할 일" opens with the brand step: some brand of the question has a read cited
 * page with no text label found, so the step has a page to point at.
 */
export function hasBrandStep(label: Pick<QuestionLabel, 'brandSupport'>): boolean {
  return label.brandSupport.some((brand) => brand.counts.noTextLabel > 0);
}

/**
 * How many separate steps "결제 전에 할 일" holds: the brand step when there is one, each lead
 * item, then the closing group.
 */
export function toDoSteps(label: Pick<QuestionLabel, 'beforePaying' | 'brandSupport'>): number {
  const lead = new Set(
    label.beforePaying
      .map((item) => item.kind)
      .filter((kind) =>
        ['rival_page', 'toggle', 'disclosed_pair', 'most_cited_pages'].includes(kind),
      ),
  );
  return (hasBrandStep(label) ? 1 : 0) + lead.size + 1;
}

/** Up to two cited pages the result stands on when it has no pair on a disclosed page. */
export interface FallbackPages {
  kind: 'disclosed' | 'most_cited';
  sources: AuditSource[];
  /** Cited pages that could not be read, for the most-cited case. */
  notRead: number;
}

const FALLBACK_LIMIT = 2;

/** The sources, most citing services first; equal ones keep derive order. */
export function mostCitedFirst(sources: readonly AuditSource[]): AuditSource[] {
  return sources
    .map((source, index) => ({ source, index }))
    .sort((a, b) => b.source.citedBy.length - a.source.citedBy.length || a.index - b.index)
    .map(({ source }) => source);
}

export function fallbackPages(label: Pick<QuestionLabel, 'sources'>): FallbackPages {
  const disclosed = label.sources.filter((source) => source.labelClass === 'disclosed');
  const notRead = label.sources.filter(
    (source) => source.labelClass === 'unreachable' || source.labelClass === 'not_checked',
  ).length;
  if (disclosed.length > 0) {
    return {
      kind: 'disclosed',
      sources: mostCitedFirst(disclosed).slice(0, FALLBACK_LIMIT),
      notRead,
    };
  }
  const read = label.sources.filter(
    (source) => source.labelClass !== 'unreachable' && source.labelClass !== 'not_checked',
  );
  return { kind: 'most_cited', sources: mostCitedFirst(read).slice(0, FALLBACK_LIMIT), notRead };
}

/** A disclosure line as one readable text: the quote itself, or the banner's platform and host. */
export function disclosureText(line: DisclosureLine): string {
  return line.kind === 'quote' ? line.text : bannerLinkText(line);
}

/** One disclosure found on a cited page, for the count line under the question. */
export interface LeadQuote {
  url: string;
  domain: string;
  text: string;
}

/*
 * Two pages often carry the same stock disclosure with spacing and marks of their own
 * ("쿠팡파트너스", "쿠팡 파트너스", a quote mark or pictograph before it), so lines are compared on
 * their letters and digits only.
 */
function quoteKey(text: string): string {
  return normalizeQuote(text).replace(/[^\p{L}\p{N}]/gu, '');
}

/**
 * Whether two disclosure lines read the same on the first screen, where both are cut short: the
 * shown part of one starts the other.
 */
function readsSame(a: string, b: string): boolean {
  const [fullA, fullB] = [quoteKey(a), quoteKey(b)];
  const [shownA, shownB] = [quoteKey(compactQuote(a)), quoteKey(compactQuote(b))];
  if (shownA === '' || shownB === '') return fullA === fullB;
  return fullB.startsWith(shownA) || fullA.startsWith(shownB);
}

/** The page and disclosure line the struck sentence's caption already quotes. */
export interface QuotedScene {
  url: string;
  text: string | null;
}

/** What the scene caption quotes for this excerpt, or null without a scene. */
export function quotedScene(excerpt: PairExcerpt | undefined): QuotedScene | null {
  if (excerpt === undefined) return null;
  return {
    url: excerpt.pair.url,
    text: excerpt.disclosure === undefined ? null : disclosureText(excerpt.disclosure),
  };
}

/**
 * The disclosure the count line quotes: the most cited disclosed page that has a line to show,
 * other than the page the struck sentence already quotes and any page whose line reads the same
 * once cut short. When every disclosed page repeats the scene, there is no quote, so the first
 * screen does not print one disclosure twice.
 */
export function leadQuote(
  label: Pick<QuestionLabel, 'sources'>,
  scene: QuotedScene | null,
): LeadQuote | undefined {
  const quoted = mostCitedFirst(
    label.sources.filter((source) => source.labelClass === 'disclosed'),
  ).flatMap((source) => {
    const line = disclosureView(source.disclosures).lines[0];
    return line === undefined
      ? []
      : [{ url: source.url, domain: source.domain, text: disclosureText(line) }];
  });
  const sceneText = scene?.text ?? null;
  const isRepeat = (entry: { url: string; text: string }): boolean =>
    entry.url === scene?.url || (sceneText !== null && readsSame(entry.text, sceneText));
  const pick = quoted.find((entry) => !isRepeat(entry));
  return pick;
}

/** Disclosed cited pages in this edition and, when it exists, the previous one. */
export interface ChangeLine {
  previous: { week: string; disclosedPages: number } | null;
  current: { week: string; disclosedPages: number };
  nextEdition: string;
}

export function changeLine(label: QuestionLabel, nextEdition: string): ChangeLine {
  return {
    previous:
      label.previous === null
        ? null
        : { week: label.previous.week, disclosedPages: label.previous.disclosedPages.k },
    current: { week: label.week, disclosedPages: label.counts.disclosedPages.k },
    nextEdition,
  };
}

export interface SpreadEnd {
  categoryKey: string;
  nameKo: string;
  count: Count;
}

/** The categories with the highest and lowest share of answers citing a disclosed page. */
export function categorySpread(
  headline: Pick<Headline, 'byCategory'>,
): { highest: SpreadEnd; lowest: SpreadEnd } | undefined {
  const counted = headline.byCategory.filter((entry) => entry.count.n > 0);
  if (counted.length < 2) return undefined;
  const share = (entry: SpreadEnd): number => entry.count.k / entry.count.n;
  const pick = (better: (a: number, b: number) => boolean): SpreadEnd =>
    counted.reduce((best, entry) => (better(share(entry), share(best)) ? entry : best));
  const highest = pick((a, b) => a > b);
  const lowest = pick((a, b) => a < b);
  const strip = ({ categoryKey, nameKo, count }: SpreadEnd): SpreadEnd => ({
    categoryKey,
    nameKo,
    count,
  });
  return { highest: strip(highest), lowest: strip(lowest) };
}

/**
 * The change of one question from the previous edition, in the words of the watch strip, or null
 * when it did not change by the site's changed-question rule.
 */
export function watchChangeText(audit: SiteAudit, label: QuestionLabel): string | null {
  const entry = audit.changedQuestions.find((item) => item.questionSlug === label.questionSlug);
  if (entry === undefined || label.previous === null || !questionChanged(entry.deltas)) return null;
  const { previous, counts } = label;
  const before =
    audit.headline.previous === null ? '' : `${shortDate(audit.headline.previous.week)} `;
  const after = `${shortDate(audit.week)} `;
  const pair = (name: string, from: number, to: number, unit: string): string =>
    `${name} ${before}${floorCount(from, unit)} → ${after}${floorCount(to, unit)}`;
  if (entry.deltas.disclosedPages !== 0) {
    return pair('표시 페이지', previous.disclosedPages.k, counts.disclosedPages.k, '곳');
  }
  if (entry.deltas.answersCitingDisclosed !== 0) {
    return pair(
      '표시 페이지를 인용한 답변',
      previous.answersCitingDisclosed.k,
      counts.answersCitingDisclosed.k,
      '개',
    );
  }
  if (entry.deltas.pairs !== 0) {
    return pair('표시 페이지와 거의 같은 문장', previous.pairs.k, counts.pairs.k, '쌍');
  }
  return `${after}새로 인용된 표시 페이지 ${floorCount(entry.deltas.newDisclosedPages.k, '곳')}`;
}

/** The first-screen disclosure quote is cut here; the full line is in the comparison below it. */
export const COMPACT_QUOTE_CHARS = 18;

/*
 * Pictographs a page may put before its disclosure ("💁 이 포스팅은 …"), with their joiners, variation
 * selectors and skin tones, and the quote marks a page may wrap it in. The compact line drops them:
 * it sits in quote marks of its own, the cut would leave an opening mark without its closing one,
 * and the full line in the comparison keeps the page's text as it is.
 */
const LEADING_PICTOGRAPHS =
  /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|\u{FE0F}|\u{200D}|\u{20E3}|\s)+/u;
/* Only a mark at both ends encloses the line; one at a single end belongs to a quoted word in it. */
const ENCLOSING_QUOTE_MARKS = /^["'“‘「『]+(.*?)["'”’」』]+$/su;

/** A disclosure line without leading pictographs or enclosing quote marks, otherwise as written. */
export function plainQuote(text: string): string {
  return text.trim().replace(LEADING_PICTOGRAPHS, '').replace(ENCLOSING_QUOTE_MARKS, '$1').trim();
}

const graphemes = new Intl.Segmenter('ko', { granularity: 'grapheme' });

/** The number of graphemes, so a counted limit matches what a reader sees as letters. */
export function graphemeCount(text: string): number {
  return Array.from(graphemes.segment(text)).length;
}

/**
 * Text cut at the last space within `maxChars` graphemes (mid-word only when it has none), then
 * '…'; text within the limit as it is. The '…' comes on top of the limit.
 */
export function cutAtSpace(text: string, maxChars: number): string {
  const chars = Array.from(graphemes.segment(text), (part) => part.segment);
  if (chars.length <= maxChars) return text;
  const head = chars.slice(0, maxChars + 1).join('');
  const space = head.lastIndexOf(' ');
  const cut = space > 0 ? head.slice(0, space) : chars.slice(0, maxChars).join('');
  return `${cut.trimEnd()}…`;
}

/**
 * A disclosure line short enough to keep the caption under the struck sentence to two lines on a
 * phone: without leading pictographs or enclosing quote marks, cut at a space (`cutAtSpace`).
 */
export function compactQuote(text: string): string {
  return cutAtSpace(plainQuote(text), COMPACT_QUOTE_CHARS);
}

/** The hash that opens the landing with a chip's result, read by the landing script. */
export const CHIP_HASH_PREFIX = '#c=';

/** The landing address of a chip's scene: the landing itself for the first chip. */
export function landingScenePath(categoryKey: string, isFirst: boolean): string {
  return isFirst ? '/' : `/${CHIP_HASH_PREFIX}${categoryKey}`;
}

/**
 * The summary of the result's one disclosure, naming what it holds: the brand block, and the to-do
 * link when the find button takes the primary place. Without a find target the to-do link stays
 * outside as the primary button, so the summary leaves it out and reads "자세히 보기", since
 * "더 보기" after the brands alone would read as more brands.
 */
export function moreSummary(brandCount: number, steps: number, holdsToDo: boolean): string {
  const brandsPart = brandCount >= 2 ? '두 브랜드' : brandCount === 1 ? '이 브랜드' : null;
  if (holdsToDo) {
    const toDoPart = `할 일 ${String(steps)}가지`;
    return brandsPart === null ? `${toDoPart} 더 보기` : `${brandsPart}와 ${toDoPart} 더 보기`;
  }
  return brandsPart === null ? '자세히 보기' : `${brandsPart} 자세히 보기`;
}
