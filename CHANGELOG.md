# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- Static site built with Astro from weekly GenRank.com API v2 snapshots; the deployed pages make no API calls.
- Landing page with a featured brand case, brand search over the covered brands, example brands, and a no-script brand list at `/brands`.
- Brand audit page with a question by AI surface grid in two rows per cell (this brand, comparison brands) and a gap list sorted by verdict.
- Question detail page with a four-week strip per AI surface, short quotes where rivals were named, keyword tags, cited pages with source labels and page-check results.
- Action checklist page with at most five evidence-backed items and a list of methods not recommended, with a print stylesheet.
- `/about` page with every rule and threshold, the methodology continuity table, provenance (run id, fetch time, request count, API routes used) and the data scope.
- Attribution and labels on every page: the GenRank.com source line, the edition label, sample sizes, Wilson reference intervals beside rates, a tag that marks our own calculations, a banner when a newer edition existed at build time, and a sample-data banner in fixture mode.
- Analysis core: gap verdict, four-week change test (exact permutation test over weekly rates), rank noise band (median week-to-week rank move), cited-page classification (eleven rules), deterministic quotes and keyword tags, checklist items, and a rule that picks the landing page's featured brand.
- GenRank API client with fixed pacing, quota headers, retries on rate limits and outages, a clean stop on quota exhaustion, and a request ledger.
- Prefetch pipeline: request plan with a 10% quota reserve, one file per request, week sealing rules that ignore stale answers, and backfill of past weeks.
- Page check that honours robots.txt, waits 3 seconds per host, skips policy-blocked hosts and stores only match counts, never page text.
- `derive` command that rebuilds the site data from stored responses without API calls.
- Weekly refresh workflow (fetch, page check, derive, build, end-to-end smoke test, deploy to Cloudflare Pages) that stays idle unless enabled, and a fixture-mode CI workflow.
- Pre-submission check script for deny-listed files, key patterns, attribution and edition labels on every page, and the README section on AI tool use.

### Fixed

- Grid cell counts stay inside their column on phones, and the week strip fits with wider Hangul fonts.
- Rank chart labels stay clear of the line, points and band.
- Host search matches partly typed hosts through their labels.
- AI surface labels stay distinct within one week, and AI names come from the data instead of a fixed list.
