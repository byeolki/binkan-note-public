/*
 * The client search index of the landing and 404 search: questions and categories only, never answer text or
 * brands, so no answer text leaves the HTML. Matching is a plain substring test on normalized text, shared by
 * the build-time tests and the page script.
 */
import { z } from 'zod';
import type { SiteAudit } from '@contracts/types.ts';
import { categoryPath, questionLabelPath } from './routes.ts';

export interface QuestionIndexEntry {
  text: string;
  category: string;
  path: string;
  /** Answers citing a page with a visible disclosure (k, a lower bound) of answers with a citation. */
  answers: { k: number; n: number };
  /** The question's GenRank.com page, for the compact deep link beside each result. */
  genrankUrl: string;
}

export interface CategoryIndexEntry {
  nameKo: string;
  path: string;
}

export interface QuestionSearchIndex {
  questions: QuestionIndexEntry[];
  categories: CategoryIndexEntry[];
}

/** Validates the fetched index; the page script reads nothing else from the network. */
export const QuestionSearchIndexSchema = z.strictObject({
  questions: z.array(
    z.strictObject({
      text: z.string(),
      category: z.string(),
      path: z.string().startsWith('/'),
      answers: z.strictObject({ k: z.number().int().min(0), n: z.number().int().min(0) }),
      genrankUrl: z.url(),
    }),
  ),
  categories: z.array(z.strictObject({ nameKo: z.string(), path: z.string().startsWith('/') })),
});

export function buildQuestionIndex(audit: SiteAudit | undefined): QuestionSearchIndex {
  if (audit === undefined) return { questions: [], categories: [] };
  const names = new Map(
    audit.categories.map((category) => [category.categoryKey, category.nameKo]),
  );
  return {
    questions: audit.questions.map((label) => ({
      text: label.questionText,
      category: names.get(label.categoryKey) ?? '',
      path: questionLabelPath(label.questionSlug),
      answers: { ...label.counts.answersCitingDisclosed },
      genrankUrl: label.genrankUrl,
    })),
    categories: audit.categories.map((category) => ({
      nameKo: category.nameKo,
      path: categoryPath(category.categoryKey),
    })),
  };
}

/** Lower case with every space removed, since Korean queries are typed with or without spaces. */
export function normalizeQuery(text: string): string {
  return text.normalize('NFC').toLowerCase().replace(/\s+/gu, '');
}

export const MAX_RESULTS = 10;

export function searchQuestions(
  index: QuestionSearchIndex,
  query: string,
): { categories: CategoryIndexEntry[]; questions: QuestionIndexEntry[] } {
  const needle = normalizeQuery(query);
  if (needle === '') return { categories: [], questions: [] };
  const categories = index.categories.filter((entry) =>
    normalizeQuery(entry.nameKo).includes(needle),
  );
  const questions = index.questions.filter(
    (entry) =>
      normalizeQuery(entry.text).includes(needle) ||
      normalizeQuery(entry.category).includes(needle),
  );
  return { categories, questions: questions.slice(0, MAX_RESULTS) };
}
