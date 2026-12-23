# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- Static site built with Astro from weekly GenRank.com API v2 snapshots; the deployed pages make no API calls.
- Question pages (`/q/{slug}/`) with a 협찬 성분표 label per question: each cited page in one row class (visible sponsorship or affiliate disclosure with the quoted line, brand-side page by name match, affiliate link without a text label, no text label found, unreachable, not checked with its reason), stale pages, copied-sentence pairs and the previous edition's counts.
- Answers shown sentence by sentence per AI surface, ordered by evidence marks, with the "협찬 빼고 보기" toggle: it strikes sentences paired with a disclosed page and answers whose cited pages all carry a disclosure, folds disclosed pages in the source list and states its effect before use. With JavaScript off every sentence and mark is in the first HTML.
- Copied-sentence pairs (character-trigram Jaccard >= 0.5) shown side by side with the similarity and the AI surface, never ranked across surfaces.
- Re-ask links that open the same question on each AI service's public search or chat page, a copy button where no prefilled URL exists, and the GenRank.com question link.
- Landing page with the edition's two numbers (answers citing at least one disclosed page, copied pairs), the previous edition's numbers, the next edition date, a question index with purchase categories first, the closest pair and a worked example.
- Category pages (`/c/{key}/`) with the share of blog and community pages carrying a disclosure (with n and "최소"), and brand pages listing the questions where AI answers named the brand.
- `/about` with the two data sources, the label rows, the disclosure rules with examples, what is not counted, the pair method, per-surface pair counts, the toggle rule, the hand-check results, provenance and a correction contact.
- AI surface names come from the data, and each surface keeps a distinct label within a week.
- Attribution on every page: the GenRank.com source line linking the question or category page, the edition label, a tag on every number we compute, a banner when a newer edition existed at build time, and a sample-data banner in fixture mode.
- GenRank API client with fixed pacing, quota headers, retries on rate limits and outages, a clean stop on quota exhaustion, and a request ledger.
- Prefetch pipeline: request plan with a 10% quota reserve, one file per request, week sealing rules that ignore stale answers, and backfill of past weeks.
- Page audit (`npm run pageaudit`): reads every page cited in an edition once, honours robots.txt on every redirect hop, sends one request per host at a time 3 seconds apart, skips genrank.com, Naver Cafe and Instagram, and stores only flags, one quoted line (at most 120 characters, phone numbers and e-mail addresses masked) and sentence pairs, never page text.
- `derive` command that rebuilds the site data from stored responses without API calls.
- Weekly refresh workflow (fetch, page audit behind `PAGECHECK_ENABLED`, derive, build, end-to-end smoke test, deploy to Cloudflare Pages) that stays idle unless enabled, and a fixture-mode CI workflow.
- MIT license for the code (`LICENSE`); GenRank.com data is not covered by it.
- Pre-submission check script for deny-listed files, key patterns, attribution and edition labels on every page, the README section on AI tool use, and a release gate for README fill-in text and a missing LICENSE file.
- Per-page share cards (1200x630 PNG; question cards render the label), descriptions, Open Graph and Twitter tags, and canonical URLs on every page.
- `/status` with the edition state, run id, fetch time, request record and recorded weeks.
- Redirects from the earlier `/brands`, `/b/.../actions` and `/b/.../q/{slug}` routes to the question and brand pages.
- README with the GenRank API paths and the files that call them, run commands, the page audit and its hand-check counts, phone and desktop screenshots, and the weekly refresh.
