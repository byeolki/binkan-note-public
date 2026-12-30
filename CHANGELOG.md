# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## 2026-12-30

### Fixed

- At 320px a brand name longer than the line no longer pushes the '원 브랜드' link in the landing disclosure past the page edge; the name wraps and the link keeps its full width.

## 2026-12-29

### Changed

- Landing first screen at every width: each chip's result now ends its statements with one edition-wide fact over its source line, '질문 93개 전체에서 · 표시가 있는 페이지를 인용한 AI 답변 79개 중 최소 58개에는 협찬·광고·제휴 같은 말이 없었어요.', where '같은 말' opens the word list at `/about#answer-words` and the source line under it carries GenRank.com, the edition and the own-calculation label for both counts. The find button has its row to itself, the watch button follows, and the watch promise names the brands it will check ('지켜보면 1월 3일 에디션에도 … 꼽히는지 첫 화면 맨 위에 알려 줘요').
- The two default brands with their caution and own-site line, the '결제 전에 할 일 N가지' link, the count of last edition's names, the change from the previous edition (now a plain sentence with the own-calculation label) and '이 장면 링크 복사' moved into one closed disclosure at the end of the action row at every width ('두 브랜드와 할 일 4가지 더 보기'), which opens without scripts and shows a chevron for its state. Results without a line to find keep the filled to-do button outside it and name the disclosure '두 브랜드 자세히 보기'; a result with nothing else to hold has no disclosure.
- On the final edition, after which the weekly collection stops, the landing no longer offers watching: the watch button, its promise of a next edition, the calendar link and the next-edition date shown without scripts are left out, so the find button (or the to-do button without a line to find) stands alone; questions watched on an earlier edition still get their row for this edition; no row waits for a later one. The same edition names no next one anywhere else: the landing's headline fact drops '다음 에디션 <date>', question pages render no watch button and drop the next edition from their change lines, `/changes/` drops it from its edition line and its first-edition note, the correction note on `/about` no longer promises '다음 에디션에 반영해요', and `/about#device` speaks of questions chosen with '이 질문 지켜보기' on an earlier edition.
- GenRank.com links beside the data on the landing: the two brands in the result's disclosure each carry '원 브랜드' to their GenRank.com brand page, and each category's question table in the list ends with a source line that opens its GenRank.com category page and names it to screen readers ('<category> 카테고리 페이지').

## 2026-12-28

### Added

- '표시 직접 찾아보기' on the landing and on the 44 question pages that have a cited page with a quoted disclosure line: the button opens that page in a new tab, and on return the site states the time away ('다녀오는 데 48초 걸렸어요'), the line to look for and the edition it was read in. After '찾았어요' it says whether the answers citing the page used any of the listed words and how many of the last eight weeks they cited it; after '못 찾았어요' it says the line was on the page in that edition and may have changed since. The next page, a copy or share of the record ('기록 보내기') and a tally kept on this device only follow. `/about#find` states what the time includes and what is not checked, and the clear button on `/about#device` removes the find record too.
- Edition total of silent answers at `/about#answer-words`: above the per-service table, the count of answers citing a page with a disclosure that hold none of the listed words, with 최소 and the own-calculation label.

### Changed

- Edition age notices: a committed setting, `FINAL_EDITION_WEEK` in `src/config/collection.ts` (null by default, which keeps every notice as before), names the last edition the weekly collection makes. When it equals the edition on screen, the browser band (once the edition is more than 9 days old on the visitor's clock) and the build-time banner (when the site data was made more than 9 days after the week start, or after GenRank.com had a newer run) say '이 사이트의 주간 수집은 1월 3일 에디션을 끝으로 마쳤어요. 화면의 숫자는 모두 이 에디션에서 나와요.' instead of the late or failed collection notice. The `/status` state line ('수집 종료: 이 사이트의 주간 수집은 2027년 1월 3일 에디션이 마지막이에요. 화면의 숫자는 모두 이 에디션에서 나와요.'), a note under its 9-day paragraph, and the `/status` description and share card ('수집 종료') say so at any age. An older edition on screen keeps the late notice.
- Landing h1, title, description and share card now describe that act ('AI가 추천 근거로 든 글에서 협찬·제휴 표시를 직접 찾아보세요. 몇 초 걸리는지 재 드려요'), followed by the first chip's count of cited pages with a disclosure. The quote line under the count names the page the button opens.
- The to-do link sits beside the find button as an outlined button; below 960px its visible text is '할 일 N가지', with '결제 전에' kept in its accessible name. Results without a line to find keep the filled '결제 전에 할 일 N가지' button.
- The site moved to the 2026-12-27 GenRank edition (93 questions, methodology 7.3), with the first-screen one-list cases, the zero shared-page questions and the quoted GenRank.com sentences checked by hand again for that edition.
- Watch button: while a question is watched, on the landing and on a question page, the button reads '지켜보는 중' instead of '이 질문 지켜보기', in the same width so nothing beside it moves.
- Landing title, description and share card: the title is always the first screen's h1; the description and card state the first chip's question and its count of cited pages with a disclosure. Descriptions and image texts carry no ASCII quote marks, open with the site name or a letter and keep the own-calculation label when shortened.
- `/status` names its count as the stored API responses the edition is built from ('이번 에디션을 이룬 API 응답 1,091개'), which span every run that filled the store, instead of the latest run's requests; the share card facts end with a full stop.

### Fixed

- Greek letter entities in cited page titles and entities in quoted disclosure lines, including the lines that name a brand, are decoded.
- On phones a note under a two-line lead brand name no longer overlaps the name or takes the link's taps.
- On `/genrank-cited/` a quote's question link stays on a line with its source.
- A sentence warning that selling account access breaks the terms of service is no longer counted as a consideration disclosure; in the 2026-12-27 edition this moves one cited page out of the disclosed class (answers citing a disclosed page 80 to 79 of 531).

## 2026-12-27

### Added

- Calendar file after a watch press: on the landing and on a question page the watch line gains '달력에 넣기 (M월 D일)', which downloads `binkan-note-<slug>.ics` made in the browser, with no request. It holds one all-day event on the day after the next edition's week start, with the question page address and the watched brands.
- Two-brand watch: '이 질문 지켜보기' stores the two brands on screen with the question, on this device only. On the next edition the first screen says for each brand whether it was named again (이번에도 꼽힘), found only in the answer text (답변 글에만 나옴) or not found under that name (이 이름으로는 없음). On a question page the watch stores the brands picked there, or the default two.
- Kept-name count line on the landing result, under the action buttons: 'N월 N일에 꼽힌 이름 X개 중 Y개가 이번엔 없어요', our calculation from the names the previous edition listed, with the rule and the edition total at `/about#kept` (12월 20일 에디션: 1,475 names from 12월 13일, 536 not found in this edition's answers).
- Own-site line on the landing result, under the two brands: for a question where a company's name came only in answers that cite its own website (the address on its GenRank.com entity record) over the kept weeks, the counts of those answers and of the answers that do not cite the site, none of which name the company, our calculation, with the company's line on its brand row and the rule and the edition totals at `/about#own-cited` (12월 20일 에디션, over the question and company pairs where the name and the site came together at least once: 1,395 answers citing a company site, 1,265 of them naming that company; 10,095 not citing it, 4,908 naming it).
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
