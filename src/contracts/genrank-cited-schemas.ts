/** Schema of the derived block on answers citing GenRank.com pages. */
import { z } from 'zod';
import type { GenrankCited, GenrankPageKind } from './types.ts';
import { WeekStartSchema } from './schema-primitives.ts';

const NonNegativeInt = z.int().nonnegative();
const PositiveInt = z.int().positive();
/** A quoted sentence must name the site itself; the citation markers do not prove the tie. */
const GENRANK_NAME = 'GenRank.com';

const CountSchema = z
  .strictObject({ k: NonNegativeInt, n: NonNegativeInt })
  .refine((count) => count.k <= count.n, { error: 'k must not exceed n' });

/** Page kinds in contract order; `focusKinds` lists them in this order. */
export const GENRANK_PAGE_KINDS = [
  'q_same',
  'q_other',
  'c',
  'e',
  'newsroom',
  'other',
] as const satisfies readonly GenrankPageKind[];

const GenrankCitationSchema = z.strictObject({
  position: PositiveInt,
  url: z.url({ protocol: /^https?$/ }),
  kind: z.enum(GENRANK_PAGE_KINDS),
});

const GenrankCitedAnswerSchema = z
  .strictObject({
    surfaceId: z.string().min(1),
    citations: PositiveInt,
    genrank: z.array(GenrankCitationSchema).min(1),
  })
  .refine((answer) => answer.genrank.every((citation) => citation.position <= answer.citations), {
    error: 'a GenRank citation position must fall inside the citation list',
  });

const GenrankCitedWeekSchema = z
  .strictObject({
    week: WeekStartSchema,
    focus: CountSchema,
    focusResultPages: NonNegativeInt,
    focusFirst: NonNegativeInt,
    allSurfaces: CountSchema,
    allSurfacesQuestions: NonNegativeInt,
  })
  .refine(
    (week) =>
      week.focusResultPages <= week.focus.k &&
      week.focusFirst <= week.focus.k &&
      week.focus.k <= week.allSurfaces.k &&
      week.allSurfacesQuestions <= week.allSurfaces.k,
    { error: 'subset counts must not exceed the counts they are part of' },
  );

export const GenrankCitedSchema = z
  .strictObject({
    week: WeekStartSchema,
    focusSurfaceId: z.string().min(1),
    series: z.array(GenrankCitedWeekSchema).min(1),
    bySurface: z.array(z.strictObject({ surfaceId: z.string().min(1), count: CountSchema })),
    focusKinds: z.array(
      z.strictObject({ kind: z.enum(GENRANK_PAGE_KINDS), citations: NonNegativeInt }),
    ),
    questions: z.array(
      z.strictObject({
        questionSlug: z.string().min(1),
        questionText: z.string().min(1),
        categoryKey: z.string().min(1),
        genrankUrl: z.url(),
        answers: z.array(GenrankCitedAnswerSchema).min(1),
      }),
    ),
    categories: z.array(
      z
        .strictObject({
          categoryKey: z.string().min(1),
          questions: NonNegativeInt,
          focusQuestions: NonNegativeInt,
        })
        .refine((category) => category.focusQuestions <= category.questions, {
          error: 'focusQuestions must not exceed questions',
        }),
    ),
    quotes: z.array(
      z.strictObject({
        questionSlug: z.string().min(1),
        surfaceId: z.string().min(1),
        text: z.string().includes(GENRANK_NAME),
      }),
    ),
  })
  .refine((cited) => cited.series.at(-1)?.week === cited.week, {
    error: 'the last series week must be the block week',
  })
  .refine(
    (cited) => {
      const last = cited.series.at(-1);
      const focus = cited.bySurface.find((entry) => entry.surfaceId === cited.focusSurfaceId);
      return (
        last !== undefined &&
        focus !== undefined &&
        focus.count.k === last.focus.k &&
        focus.count.n === last.focus.n &&
        cited.bySurface.reduce((sum, entry) => sum + entry.count.k, 0) === last.allSurfaces.k &&
        cited.questions.length === last.allSurfacesQuestions
      );
    },
    { error: 'bySurface and questions must agree with the last series week' },
  )
  .refine(
    (cited) =>
      cited.quotes.every((quote) =>
        cited.questions.some(
          (question) =>
            question.questionSlug === quote.questionSlug &&
            question.answers.some((answer) => answer.surfaceId === quote.surfaceId),
        ),
      ),
    { error: 'every quote must come from a listed answer that cites GenRank.com' },
  );

type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type AssertTrue<T extends true> = T;
export type GenrankCitedSchemaMatchesContract = AssertTrue<
  Exact<z.infer<typeof GenrankCitedSchema>, GenrankCited>
>;
