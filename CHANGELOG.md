# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## 2026-12-29

### Added

- Calendar file after a watch press: on the landing and on a question page the watch line gains '달력에 넣기 (M월 D일)', which downloads `binkan-note-<slug>.ics` made in the browser, with no request. It holds one all-day event on the day after the next edition's week start, with the question page address and the watched brands.

## 2026-12-28

### Added

- Two-brand watch: '이 질문 지켜보기' stores the two brands on screen with the question, on this device only. On the next edition the first screen says for each brand whether it was named again (이번에도 꼽힘), found only in the answer text (답변 글에만 나옴) or not found under that name (이 이름으로는 없음). On a question page the watch stores the brands picked there, or the default two.
- Kept-name count line on the landing result, under the action buttons: 'N월 N일에 꼽힌 이름 X개 중 Y개가 이번엔 없어요', our calculation from the names the previous edition listed, with the rule and the edition total at `/about#kept` (12월 20일 에디션: 1,475 names from 12월 13일, 536 not found in this edition's answers).
- Own-site line on the landing result, under the two brands: for a question where a company's name came only in answers that cite its own website (the address on its GenRank.com entity record) over the kept weeks, the counts of those answers and of the answers that do not cite the site, none of which name the company, our calculation, with the company's line on its brand row and the rule and the edition totals at `/about#own-cited` (12월 20일 에디션, over the question and company pairs where the name and the site came together at least once: 1,395 answers citing a company site, 1,265 of them naming that company; 10,095 not citing it, 4,908 naming it). The landing title and description lead with it when the first chip shows it.

## 2026-12-27

### Added

- `/one-list/` (한 글에 다 있는 추천 목록): answers that name four or more brands where one cited article lists every named brand, with the article title and the note that this does not mean the answer copied the article.
- Check block on the landing result: open a remaining cited page, press '표시 봤어요' or '표시 못 봤어요', and the remaining count per brand is recounted in place, stored on this device only and shown again on the question page.
- Recommendation start week: per AI service that answered in all eight kept weeks, the week a brand was first named and whether a page naming it was first cited that same week, on the landing, the question page and `/about#since`.
- Design rule tests that read the stylesheet, the source and the public SVGs (no gradients, shadows or backdrop blur, one link blue and greys, no emoji icons, no coloured side stripes) and check the built pages in a headless browser.
- README section 화면 근거 that links each phone layout rule, screen state and on-screen action to the code and the test that covers it.

### Changed

- Visual polish of the landing and question pages on phones: type and spacing on the 1.2 and 1.44 scales, 44px tap targets, and the 결제 전에 할 일 button inside the first 844px at 320, 360 and 390px.
- The favicon uses the link blue instead of the retired red.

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
