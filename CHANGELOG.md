# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- Static site built with Astro from weekly GenRank.com API v2 snapshots; the deployed pages make no API calls.
- Landing page with a featured brand case, brand search over the covered brands (by name, alias or a partly typed website address), example brands, and a no-script brand list at `/brands`.
- Brand audit page that opens with the number of questions where the brand is missing and an answer card (one real answer: the question, the brands it listed in GenRank.com's order and the brand's empty seat), then one card per question with an AI chip per surface in four states (brand named, only rivals named, neither, no answer) and a fold with the four-week record and a quote. Each data block ends with one source line.
- Rank chart with the rank noise band, with labels kept clear of the line, points and band.
- Question detail page with a four-week strip per AI surface, short quotes where rivals were named, keyword tags, cited pages with source labels and page-check results.
- Action checklist page with at most five evidence-backed items and a list of methods not recommended, with a print stylesheet.
- `/about` page with every rule and threshold, the methodology continuity table, provenance (run id, fetch time, request count, API routes used) and the data scope.
- AI surface names come from the data, and each surface keeps a distinct label within a week.
- Attribution and labels on every page: the GenRank.com source line, the edition label, sample sizes, Wilson reference intervals beside rates, a tag that marks our own calculations, a banner when a newer edition existed at build time, and a sample-data banner in fixture mode.
- Analysis core: gap verdict, four-week change test (exact permutation test over weekly rates), rank noise band (median week-to-week rank move), cited-page classification (eleven rules), deterministic quotes and keyword tags, checklist items, and a rule that picks the landing page's featured brand.
- GenRank API client with fixed pacing, quota headers, retries on rate limits and outages, a clean stop on quota exhaustion, and a request ledger.
- Prefetch pipeline: request plan with a 10% quota reserve, one file per request, week sealing rules that ignore stale answers, and backfill of past weeks.
- Page check that honours robots.txt, waits 3 seconds per host, skips policy-blocked hosts and stores only match counts, never page text.
- `derive` command that rebuilds the site data from stored responses without API calls.
- Weekly refresh workflow (fetch, page check, derive, build, end-to-end smoke test, deploy to Cloudflare Pages) that stays idle unless enabled, and a fixture-mode CI workflow.
- MIT license for the code (`LICENSE`); GenRank.com data is not covered by it.
- Pre-submission check script for deny-listed files, key patterns, attribution and edition labels on every page, the README section on AI tool use, and a release gate for README fill-in text and a missing LICENSE file.
- Links to the GenRank.com page behind each piece of data: every source line links its question, brand or category page, and brand names, question text, category labels and the GenRank rank link to their own pages.
- Per-page share cards (1200x630 PNG built from the page's own data), descriptions, Open Graph and Twitter tags, and canonical URLs on every page.
- Search loading, failure (with a 10-second timeout) and no-result states built into the HTML, a no-script hint, an overdue-edition banner decided at build time, and a `/status` page with the edition state, the fetch record and recorded weeks.
- README screenshots of the landing page, an audit page, a question page, `/status` and the search no-result state at 1440px and 390px, and README sections on the GenRank.com links and on the states the site shows.
