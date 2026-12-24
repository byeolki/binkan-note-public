# 협찬 성분표

2026년 12월 20일 에디션에서 인용이 있는 매트리스 AI 답변 48개 중 최소 25개가 협찬·제휴 표시가 있는 페이지를 인용했고, 그 답변들의 문장 최소 6개는 표시가 있는 페이지의 문장과 거의 같았습니다(자체 계산, 출처: GenRank.com 답변과 이 사이트가 읽은 인용 페이지). 같은 에디션 전체에서 협찬·제휴 표시가 있는 페이지를 인용한 AI 답변 85개 중 최소 56개는 답변 어디에도 협찬·광고·제휴 같은 말이 없었습니다(자체 계산: 낱말 목록을 답변 글에서 찾은 결과, 출처: GenRank.com 답변). 협찬 성분표는 내일 매트리스를 결제할 사람이 오늘 밤, AI가 추천한 브랜드 둘 가운데 하나를 고르기 직전에 여는 정적 사이트로, 그 답변이 인용한 페이지에서 협찬·제휴 표시를 찾은 글과 그 브랜드 자기 페이지를 빼면 브랜드마다 남는 인용 페이지가 몇 곳이고 어디인지 보여 줍니다. 저장해 둔 GenRank.com API v2 응답과 이 사이트가 인용 페이지를 직접 읽은 결과로 빌드하고, 화면을 열 때는 GenRank API를 부르지 않습니다.

- 배포 주소: https://binkan-note.pages.dev
- 저장소: https://github.com/byeolki/binkan-note-public
- 범위: 12개 카테고리의 질문 86개(`config/curated.json`), 구매 카테고리 다섯 개(매트리스, 학습지, 밀키트, 여행, 인강)가 먼저

## 실행 방법

Node 26(`.nvmrc`). 키 없이 저장소 안의 샘플 데이터로 빌드하고 검사합니다. e2e는 처음 한 번 `npx playwright install chromium-headless-shell` 뒤 headless로 돕니다.

```sh
npm ci
npm run build        # DATA_DIR 없이: 샘플 데이터, API 키 필요 없음 (npm run check: 포맷, 린트, 타입, 단위 테스트)
npm run test:e2e     # 위에서 만든 dist/를 headless Chromium으로 검사
set -a; . ./.env; set +a; npm run prefetch -- --data-dir ./data && npm run pageaudit -- --data-dir ./data && npm run derive -- --data-dir ./data && DATA_DIR=./data npm run build   # 실제 데이터: 저장소에 올리지 않는 .env에 GENRANK_API_KEY=...와 SITE_URL=https://...(페이지 읽기의 user agent에 적는 주소)
```

## GenRank API 경로

아래 요청은 모두 주간 수집(`npm run prefetch`, `src/pipeline/prefetch.ts`)이 보내고, 응답은 `data` 브랜치에 저장된 뒤 `npm run derive`가 화면용 JSON으로 바꿉니다. 경로 하나를 `src/genrank/client.ts`의 함수 하나가 맡습니다.

| 요청 | 함수 (`src/genrank/client.ts`) | 화면에서 쓰는 곳 |
|---|---|---|
| `GET /api/v2/runs?weeks=` | `getRuns` | 에디션 날짜: 모든 화면의 출처 줄, `/status`, 다음 에디션 날짜 |
| `GET /api/v2/models` | `getModels` | AI 서비스 이름: 답변 머리, 브랜드 줄, 다시 묻기 링크 |
| `GET /api/v2/categories/{key}/questions` | `getCategoryQuestions` | 질문 문장: 첫 화면, 질문 찾기, `/c/`, `/q/` 제목, 다시 묻기 검색어 |
| `GET /api/v2/categories/{key}/rankings?limit=` | `getRankings` | 브랜드 화면(`/b/`)의 브랜드 목록 |
| `GET /api/v2/questions/results?slugs=` | `getQuestionResultsBulk` | 답변 원문과 인용 주소: 답변 문장, 성분표, 브랜드 줄, 할 일, 첫 화면 결과, 인용 페이지 읽기의 주소 목록 |
| `GET /api/v2/questions/{slug}/results?week=` | `getQuestionResultsWeek` | 지난 에디션 답변: 바뀐 줄, `/changes/`, `/rss.xml` |
| `GET /api/v2/entities/{id}` | `getEntity` | 브랜드 이름과 별칭: 브랜드 줄, '원 브랜드' 링크, '추천된 브랜드 쪽 페이지' 줄 |
| `GET /api/v2/categories/{key}/history`, `GET /api/v2/categories/{key}/graph` | `getHistory`, `getGraph` | 받아 저장만 하고 지금 화면에는 쓰지 않음 |

범위를 정할 때 한 번 쓴 조사 도구 `scripts/probe.ts`는 이 밖에 `/categories`, `/categories/{key}`, `/categories/{key}/matrix`, `/categories/{key}/citations`, `/sources`, `/methodology`, `/entities/search`도 읽었고, 수집과 화면 계산에는 쓰지 않습니다.

새 에디션 확인: `.github/workflows/refresh.yml`이 월요일부터 토요일까지 매일 05:10(KST)에 'Prefetch' 단계를 돌려 `PrefetchRun.readRuns`(`src/pipeline/prefetch.ts`)가 `/runs`로 새로 끝난 에디션을 확인하고 그 주의 응답을 받아 저장합니다. 원본이 바뀐 날에는 'Decide whether to publish' 단계가 다시 계산(`npm run derive`)과 빌드를 켜서, 뒤의 검사를 통과하면 가장 최근의 닫힌 주로 다시 배포합니다(예약 실행은 저장소 변수 `REFRESH_ENABLED`가 켜져 있을 때, 자세히는 [주간 갱신](#주간-갱신)).

검색 노출: 404를 포함해 페이지마다 제목, 설명, og:image(1200x630 PNG)를 따로 답니다. 설명은 검색 결과에서 잘리지 않도록 160자 안으로 쓰고, 두 페이지가 같은 설명을 쓰지 않습니다. 문구는 `src/og/page-meta.ts`(`landingMeta`, `questionLabelMeta`, `categoryMeta`, `brandMeta`, `changesMeta` 등)가 만들고 `src/layouts/Base.astro`가 머리에 넣으며, 그림은 `src/pages/og/[...path].png.ts`가 빌드 때 그 화면의 성분표로 그립니다(검사: `tests/e2e/share-meta.spec.ts`).

## 무엇을 보여 주나

화면의 숫자는 GenRank.com 답변과 인용 페이지를 바탕으로 이 사이트가 계산한 값이며 GenRank 점수가 아닙니다.

1. 성분표: 질문마다 인용 페이지 하나를 맞는 첫 줄 하나에 넣습니다. 협찬·제휴 표시가 있음 / 추천된 브랜드 쪽 페이지 (이름 일치) / 제휴 링크만 있음 / 글자로 된 표시를 찾지 못함 / 열리지 않음 / 확인하지 않음(`src/analysis/label-class.ts`). 브랜드 줄은 브랜드마다 그 이름이 나온 인용 페이지를 표시 있음, 이 브랜드 쪽, 다른 브랜드 쪽, 표시 못 찾음, 읽지 못함으로 셉니다(`src/analysis/brand-support.ts`).
2. 답변 문장이 협찬·제휴 표시가 있는 페이지의 문장과 거의 같으면 두 문장을 나란히 놓고 그 페이지의 표시 문구와 유사도를 함께 보여 줍니다. AI 서비스별 쌍 수는 측정한 그대로 적고 순위를 매기지 않습니다.
3. '협찬 빼고 보기'를 켜면 그런 문장과, 인용한 페이지가 모두 표시가 있는 답변에 줄을 긋고(지우지 않음), 무엇이 가려지는지(문장, 답변, 인용 페이지 수)를 먼저 알려 줍니다.

2026년 12월 20일 에디션 전체(자체 계산): 인용이 있는 AI 답변 488개 중 최소 85개(17.4%)가 협찬·제휴 표시가 있는 페이지를 하나 이상 인용했습니다. 가장 낮은 외식 프랜차이즈는 42개 중 최소 1개입니다. 답변 문장이 인용 페이지 문장과 거의 같은 쌍은 최소 125쌍이고, 그중 최소 8쌍은 표시가 있는 페이지의 문장입니다. 이미지로 된 표시는 읽지 않으므로 모든 수는 최소값입니다.

## 휴대폰 화면

실제 데이터(2026년 12월 20일 에디션) 빌드를 headless Chromium에서 너비 390px(배율 2)로 찍었습니다. 마지막 장만 320px입니다.

| 화면 | 휴대폰에서 정한 것 |
|---|---|
| <img src=".github/readme/phone-landing.webp" alt="첫 화면 390px, 위에서부터: 제목, 누가 언제 쓰는지, 매트리스 발견 문장, 그중 최소 18개는 답변 어디에도 협찬·광고·제휴 같은 말이 없었다는 줄과 출처 줄, 칩 다섯 개, 질문 '모션베드 괜찮은 브랜드 추천해 줘'와 '인용 페이지 30곳 중 최소 4곳에 표시', 남는 인용 페이지 '템퍼 3곳'과 '일룸 2곳', 'Claude 답변 · 협찬·광고·제휴 같은 말 없음' 뒤의 줄 그은 답변 문장과 그 페이지의 표시 문구, '결제 전에 할 일 5가지'와 '이 질문 지켜보기', 다음 에디션에서 알려 준다는 줄" width="240"> | 칩 다섯 개 모두 헤더부터 지켜보기 아래 이유까지 첫 화면 844px 안에 들어옵니다(Linux headless Chromium에서 잰 맨 아래 814px). 질문과 줄 그은 문장은 두 줄까지만 보여 주고 전체는 질문 화면에 둡니다. 브랜드 이름은 줄이지 않습니다. 칩, 버튼, 두 브랜드 링크는 높이 44px입니다. |
| <img src=".github/readme/phone-landing-switch.webp" alt="'협찬 빼고 보기'를 켠 뒤 390px: 왼쪽 칸 줄 그은 Claude 답변 문장, 오른쪽 칸 newsmeta.kr의 거의 같은 문장과 쿠팡 파트너스 표시 문구, 유사도 0.77, 출처 줄" width="240"> | 두 문장을 좌우로 나란히 두고 340px보다 좁을 때만 위아래로 놓습니다. 켜고 끌 때 문장 자리가 움직이지 않고, 줄 그은 문장도 읽을 수 있습니다. |
| <img src=".github/readme/phone-brands.webp" alt="브랜드 줄 390px: 칩 '템퍼 AI 4곳이 말함', '일룸 AI 3곳이 말함', 템퍼 줄 '이름이 나온 읽은 인용 페이지 최소 6곳 · 표시 있음 최소 1 · 이 브랜드 쪽 2 · 글자로 된 표시를 못 찾은 곳 3', 못 찾은 페이지의 제목 링크, 같은 형식의 일룸 줄" width="240"> | 고르기 전에는 AI 서비스가 가장 많이 말한 두 브랜드가 첫 HTML에 펼쳐져 있고, 못 찾은 페이지를 제목 링크로 셋까지 펼칩니다. 어느 브랜드가 낫다는 말은 하지 않습니다. 고른 브랜드는 주소(`#b=`)에 담깁니다. |
| <img src=".github/readme/phone-question-top.webp" alt="질문 화면 위쪽 390px: 제목 '가성비 좋은 밀키트 서비스는?', 출처 줄, '표시 페이지 최소 5곳 → 최소 4곳'과 더 보기, 화면 너비 버튼 '결제 전에 할 일 3가지', 지켜보기와 링크 복사, 협찬 성분표 시작" width="240"> | 질문, 바뀐 줄, 할 일 버튼을 성분표보다 위에 둡니다. 할 일 버튼만 화면 너비로 채워 다음 행동이 하나로 보입니다. 바뀐 줄은 휴대폰에서 한 줄 요약과 '더 보기'로 접고 960px부터 펼칩니다. |
| <img src=".github/readme/phone-question-steps.webp" alt="'결제 전에 할 일' 390px: 1 '협찬 빼고 보기' 버튼과 상태 줄, 2 표시가 있는 페이지와 거의 같은 문장(유사도 0.71), 3 질문 글자 복사, 표시를 찾지 못한 출처만 모아 보기, 다시 묻기 링크" width="240"> | 단계는 이 질문의 결과로 만들고, 1단계 문장과 상태 줄은 이 질문에서 실제로 바뀌는 것만 셉니다. 단계 안 버튼은 높이 44px입니다. |
| <img src=".github/readme/phone-changes.webp" alt="이번 주 바뀐 질문 390px: 두 에디션, 질문 86개 중 58개가 바뀌었다는 요약, 다음 에디션 날짜, 첫 질문의 표시 페이지 최소 0곳에서 최소 5곳" width="240"> | 두 에디션의 수를 화살표 양쪽에 두고, 둘 다 최소값이라 차이는 빼지 않습니다. 바뀐 폭이 큰 질문부터 놓습니다. |
| <img src=".github/readme/phone320-landing.webp" alt="첫 화면 320px: 메뉴 둘, 네 줄 제목, 두 줄 설명, 발견 문장, 협찬·광고·제휴 같은 말이 없었다는 줄과 출처 줄, 세 개와 두 개의 두 줄로 나뉜 칩 다섯 개, 결과 질문과 수, '남는 인용 페이지 템퍼 3곳 일룸 2곳'" width="240"> | 376px보다 좁으면 칩을 3개와 2개 두 줄로 나누고, 360px보다 좁으면 메뉴의 '계산 방법'을 바닥글로 옮깁니다. 가로 스크롤은 없습니다(아래 측정 표). |

넓은 화면(1440px, 배율 1). 960px부터 성분표를 오른쪽에 고정한 두 칸 배치입니다.

<img src=".github/readme/desktop-landing.webp" alt="첫 화면 1440px: 왼쪽에 제목, 발견 문장, 칩, 매트리스 결과와 버튼, 오른쪽에 그 질문의 협찬 성분표" width="720">

<img src=".github/readme/desktop-question.webp" alt="질문 화면 1440px: 왼쪽에 제목, 바뀐 줄, 버튼, 할 일, 오른쪽에 고정된 협찬 성분표" width="360"> <img src=".github/readme/desktop-changes.webp" alt="이번 주 바뀐 질문 화면 1440px: 두 에디션, 바뀐 질문 요약, 첫 질문의 두 에디션 수" width="360">

## 디자인

- 순서: 결과를 먼저, 근거를 뒤에 둡니다. 첫 화면은 제목, 누가 언제 쓰는지, 발견, 결제할 것 고르기, 결과, 할 일과 다시 올 이유 순이고, 질문 화면은 질문, 바뀐 줄, 할 일 버튼, 성분표 뒤에 답변, 거의 같은 문장, 인용 페이지가 옵니다. 결제를 앞둔 사람이 처음 묻는 것('이 추천을 믿고 결제해도 되나')에 답하는 줄이 위에 옵니다.
- 글꼴: 명조(Noto Serif KR 900)는 사이트 이름, 화면 제목, 성분표 머리에만, 나머지는 Pretendard. 읽는 글 16px, 작은 글은 한글 획이 뭉개지지 않는 가장 작은 크기인 13.33px, 1.2배 단계. 수는 자릿수가 맞는 숫자(tabular)로 오른쪽 정렬합니다.
- 여백: 1.44배 단계(4.6, 9.3, 16, 23, 33, 48px) 하나만 씁니다.
- 색: 글자 #303030, 바탕 #f9fafa, 머리띠와 성분표 틀은 검정, 링크와 버튼은 파랑 #006997, 보조 글 #707070(#777777은 바탕 위 4.28:1이고, #707070은 줄무늬 바탕 #f5f5f5에서도 4.54:1로 모든 바탕 위에서 4.5:1을 넘는 가장 가까운 회색). 상태 색, 그라데이션, 그림자, 이모지는 쓰지 않고, 협찬 표시는 색이 아니라 표시 문구 원문과 줄 긋기로 드러냅니다.
- 끊는 지점: 340, 360, 376, 480, 768, 960(두 칸 배치), 1248, 1408px.

너비별 측정 (실제 데이터 빌드, `tests/e2e/width-audit.spec.ts`, headless Chromium). 측정한 화면: `/`, `/q/affordable-mattresses-ko/`, `/c/places-cafes/`, `/changes/`, `/about/`, 접힌 내용을 모두 펼친 화면까지. 문장 안 링크는 WCAG 2.5.8의 예외로 빼고, 높이는 `elementFromPoint`로 실제로 눌리는 높이를 잽니다.

| 너비 | 가로 넘침 (px, 최대, 펼친 화면 포함) | 따로 선 버튼·링크 중 눌리는 높이 44px 미만 | 그중 24px 미만 | 대비 4.5:1 미만 글자 |
|---|---|---|---|---|
| 320 | 0 | 0 | 0 | 0 |
| 360 | 0 | 0 | 0 | 0 |
| 390 | 0 | 0 | 0 | 0 |
| 768 | 0 | 0 | 0 | 0 |
| 1024 | 0 | 해당 없음 | 해당 없음 | 0 |
| 1440 | 0 | 해당 없음 | 해당 없음 | 0 |

320, 360, 390px에서 44px 미만이 0개인 것은 이 검사가 단언합니다. 44px 눌리는 영역은 960px보다 좁은 화면에만 주므로 1024px부터는 '해당 없음'입니다. 폭과 크기는 `tests/e2e/tap-targets.spec.ts`, `tests/e2e/landing.spec.ts`(390x844 첫 화면에 위 순서가 들어옴), `tests/e2e/question-page.spec.ts`(모든 화면이 320, 360, 390px에서 가로 넘침 없음)도 지킵니다.

## 화면 상태

질문 찾기의 네 상태는 첫 HTML에 들어 있고 스크립트가 하나만 보여 줍니다(질문 목록 요청은 8초 제한).

| 상태 | 화면에 나오는 말 | 그리는 파일 | e2e 검사 | 390px |
|---|---|---|---|---|
| 검색 불러오는 중 | '질문 목록을 불러오고 있어요.' | `src/components/QuestionSearch.astro`, `src/components/search-client.ts` | `tests/e2e/landing.spec.ts` "loading, then slow after three seconds, then results" | <img src=".github/readme/state-loading.webp" alt="검색칸 아래 막대 표시와 '질문 목록을 불러오고 있어요.'" width="200"> |
| 3초가 넘게 느림 | '오래 걸리고 있어요. 아래 질문 목록에서 바로 고를 수 있어요.'와 '질문 목록으로 가기' | 같은 두 파일 (`src/components/search-state.ts`의 3초 기준) | 같은 검사 | <img src=".github/readme/state-slow.webp" alt="오래 걸린다는 문장과 질문 목록으로 가기 링크" width="200"> |
| 결과 없음 | '… 낱말이 들어간 질문은 이번 에디션에 없어요. …' | 같은 두 파일 | `tests/e2e/landing.spec.ts` "empty for a word no question holds" | <img src=".github/readme/state-empty.webp" alt="그 낱말이 들어간 질문이 없다는 문장과 질문 목록으로 가기 링크" width="200"> |
| 불러오지 못함 | '질문 목록을 불러오지 못했어요. 아래 질문 목록은 그대로 쓸 수 있어요.'와 '다시 시도' | 같은 두 파일 | `tests/e2e/landing.spec.ts` "failed with a retry that recovers" | <img src=".github/readme/state-failed.webp" alt="불러오지 못했다는 문장과 다시 시도 버튼" width="200"> |
| 스크립트 꺼짐 | '스크립트가 꺼져 있어 검색을 쓸 수 없어요. …' 질문 화면은 줄 긋기 없이 모든 문장과 근거 표시를 보여 줍니다 | `src/components/QuestionSearch.astro`, `src/components/FilterToggle.astro` | `tests/e2e/landing.spec.ts`, `tests/e2e/labels.spec.ts` | <img src=".github/readme/state-noscript.webp" alt="스크립트를 끈 첫 화면의 검색칸과 검색을 쓸 수 없다는 문장" width="200"> |
| GenRank API 오류 | 수집 중 오류(`429`, `503` 등)나 오래된 응답이 오면 그 주는 닫히지 않고, 화면은 가장 최근의 닫힌 에디션으로 만듭니다. 빌드가 `/runs`에서 더 새로운 에디션을 보았거나 데이터를 만든 시각에 에디션이 9일(`STALE_AFTER_DAYS`)을 넘겼으면 모든 화면 위에 '새 에디션 수집이 늦어지거나 실패했어요.'로 시작하는 띠가 붙고, 다시 빌드하지 않았으면 9일이 지난 뒤 브라우저 시계로 계산한 같은 문구의 띠가 뜹니다 | `src/pipeline/prefetch.ts`, `src/components/data-status.ts`, `src/components/edition-age.ts` | `tests/e2e/screen-states.spec.ts`, `tests/pipeline/prefetch.test.ts` | <img src=".github/readme/state-stale.webp" alt="머리띠 아래 띠 '새 에디션 수집이 늦어지거나 실패했어요. 마지막으로 성공한 12월 20일 에디션(13일 전)을 보여 주고 있어요.'" width="200"> |
| 표시 페이지와 같은 문장 없음 | '이 질문의 답변에는 협찬·제휴 표시가 있는 페이지와 거의 같은 문장이 없어요'와 표시가 있는 페이지(없으면 가장 많이 인용된 페이지)의 표시 문구 | `src/components/LandingResult.astro` | `tests/e2e/screen-states.spec.ts` | <img src=".github/readme/state-nopair.webp" alt="학습지 칩의 결과: 거의 같은 문장이 없다는 제목, 인용 페이지 35곳 중 최소 7곳에 표시, 블로그 두 곳의 표시 문구" width="200"> |
| 읽지 못한 페이지 | 성분표의 '열리지 않음', '확인하지 않음'(이유별) 줄과 읽지 못한 페이지는 세지 않는다는 설명, 브랜드 줄의 '읽지 못해 세지 못한 페이지 N곳' | `src/components/LabelTable.astro`, `src/components/label-view.ts`, `src/components/BeforePaying.astro` | `tests/e2e/screen-states.spec.ts` | <img src=".github/readme/state-notread.webp" alt="밀키트 질문의 성분표: 인용 페이지 34곳 가운데 열리지 않음 6곳, 확인하지 않음 9곳이 각자 줄에 있음" width="200"> |

## 다시 찾아올 이유

- '이 질문 지켜보기'는 이 기기(localStorage)에만 저장하고 어디로도 보내지 않습니다. 다음에 첫 화면을 열면 지켜보는 질문이 위로 올라오고 새 에디션에서 수가 바뀌었으면 '바뀌었어요'가 붙습니다. `/about#device`에서 지웁니다.
- `/changes/` '이번 주 바뀐 질문'은 표시 페이지가 늘거나 준 질문을 두 에디션의 수와 함께 나열하고, `/rss.xml`은 에디션마다, 바뀐 질문마다 한 항목을 냅니다.

## 주간 갱신

`.github/workflows/refresh.yml`, 월요일부터 토요일까지 매일 05:10(KST). 예약 실행은 저장소 변수 `REFRESH_ENABLED`가 켜져 있을 때만, 수동 실행은 언제나 됩니다.

1. 수집(`npm run prefetch`): `/runs`로 새로 끝난 에디션을 보고, 남은 할당량에서 10%를 남긴 범위 안에서 필요한 요청만 계획합니다(`src/pipeline/plan.ts`). `429`는 `Retry-After`만큼 기다리고, 오래된 캐시 응답(`X-GenRank-Stale`)으로는 그 주를 닫지 않습니다.
2. 닫힌 주: 필요한 응답(에디션, AI 이름, 카테고리 목록, 모든 질문의 답변)이 다 저장되어야 닫힙니다(`raw/{주}/bundle.json`의 sealed). 닫힌 주는 다시 요청하지 않고, 화면은 가장 최근의 닫힌 주만 씁니다. 저장은 공개하지 않는 `data` 브랜치(`raw/`, `ledger.jsonl`, `manifest.json`, `pageaudit/`, `derived/`)에 합니다.
3. 인용 페이지 읽기(`npm run pageaudit`): 저장소 변수 `PAGECHECK_ENABLED`가 켜져 있을 때 돌고, 끊겨도 다음 실행에서 이어 읽습니다. 12월 13일과 20일 에디션은 같은 명령을 별도 서버에서 돌렸습니다.
4. 배포: 'Decide whether to publish' 단계는 예약 실행이면 `raw/`가 바뀌었을 때만, 수동 실행이면 `manifest.json`이 있으면 배포 쪽 단계를 켭니다. 다시 계산(`npm run derive`, API 호출 없음), `astro build`, 공유 그림 글자 맞춤(`tests/unit/og-text-fit.test.ts`), 실제 데이터 e2e(`--grep @data-smoke`), 키 모양 문자열 검사를 통과하면 Cloudflare Pages에 올리고, 그 뒤에만 `derived/`를 `data` 브랜치에 올립니다.
5. 실패: 수집과 인용 페이지 읽기는 실패해도 작업을 멈추지 않고(`continue-on-error`) 받은 것을 올립니다. 4단계의 계산, 빌드, 검사 중 하나가 실패하면 배포하지 않습니다. 수집 결과는 `src/pipeline/prefetch.ts`의 `prefetchExitCode`가 정하고, 실패면 마지막 단계 'Fail when prefetch needs attention'이 작업을 실패로 끝내며 이유는 수집 단계의 로그에 남습니다.

## 화면

`/` 첫 화면, `/q/{질문}/` 질문(성분표, 결제 전에 할 일, 브랜드 줄, 답변 문장, 거의 같은 문장, 인용 페이지), `/c/{카테고리}/` 카테고리, `/b/{브랜드}/{카테고리}/` 그 브랜드가 답변에 나온 질문, `/changes/`와 `/rss.xml` 바뀐 질문, `/about` 계산 방법과 고칠 곳 알려 주기, `/status` 데이터 상태. 모든 숫자에는 '자체 계산'과 출처 줄이 붙고, 데이터 블록마다 원래 페이지로 가는 링크('원 질문', '원 카테고리', '원 브랜드')가 있습니다.

질문 화면의 인용 페이지 목록에서 협찬·제휴 표시가 있는 페이지마다, 최근 8주 가운데 같은 질문의 답변이 그 페이지를 인용한 주를 한 줄 여덟 칸으로 채우고 '8주 중 N주 인용 · 답변 M개'(저장한 인용을 그대로 센 수라 '최소'를 붙이지 않음)를 적으며, 표시는 이번 에디션에서 확인했고 칸은 그 주 인용 여부만 나타낸다고 함께 적습니다. 이번 에디션 주에만 인용된 페이지는 칸 없이 한 줄로 적습니다(`src/components/cited-weeks-view.ts`, 분야 화면에는 가장 많은 주에 인용된 표시 페이지 한 줄, 방법은 `/about#cited-weeks`).

## 두 번째 데이터: 인용 페이지 읽기

협찬·제휴 표시와 거의 같은 문장은 이 사이트가 답변에 인용된 페이지를 직접 열어 읽은 결과에서 나옵니다(`src/pipeline/pageaudit.ts`, 규칙은 `src/analysis/audit/`).

- 에디션마다 인용된 주소를 한 번씩 엽니다. robots.txt를 따르고, 한 사이트에 한 번에 한 요청, 요청 사이 3초, 10초 제한, 2MB 상한, HTML만. 네이버 카페, 인스타그램, GenRank.com 페이지는 열지 않습니다.
- 페이지 글은 저장하지 않고, 찾은 표시의 종류와 그 줄 하나(최대 120자, 전화번호와 이메일은 가림), 페이지 글에 이름이 나온 브랜드, 거의 같은 문장 쌍(한 답변과 한 페이지 사이에 최대 3쌍)만 남깁니다.
- 표시 규칙: 쿠팡 파트너스, 네이버 쇼핑·여행 커넥트, 체험단, 원고료, 수수료, 협찬, 업체 제공 같은 한국어 문구와 리뷰 플랫폼 배너를 글 자체에 대한 말이거나 글의 처음이나 끝에 있을 때만 셉니다. 언론사 바닥글의 '원고료로 응원하기'는 뺍니다. 규칙과 예시는 `/about#rules`에 있습니다.
- 거의 같은 문장: 문장으로 나눠 공백을 뺀 글자 3개 묶음의 자카드 유사도가 0.5 이상인 쌍만, 그 답변이 인용한 페이지하고만 비교합니다. 누가 누구를 따라 썼는지는 말하지 않습니다.
- 손으로 확인한 결과: 처음 규칙으로 표시를 찾은 페이지 30개 중 28개가 실제 표시였고(틀린 2개는 지금 규칙이 뺌), 찾지 못한 30개 중 4개에는 표시가 있었습니다(3개는 이미지). 12월 20일 에디션에서 새로 찾은 20개 중 열린 19개 모두에서 표시를 확인했습니다. 같은 에디션에서 표시를 찾은 페이지 40개를 따로 손으로 열어 보니 39개가 실제 협찬·제휴 표시였고, 그중 3개는 글 내용과 상관없는 쿠팡 광고 배너에 대한 표시였습니다. 표시를 찾지 못한 40개 중에는 1개에 표시가 있었고, 이미지였습니다. 그 뒤 규칙을 고쳐, 사이트 전체 바닥글에 '어떠한 경제적 대가없이'와 함께 붙은 쿠팡 파트너스 문구(아정당, 쿠팡 링크가 없는 글)와 글이 추천하는 것과 상관없는 쿠팡 광고 배너에만 붙은 문구(틸노트의 한 작성자 글)는 그 페이지의 표시로 세지 않고(위 40개 중 틀린 1개와 배너 표시 3개), 같은 글을 가리키는 주소 두 개(유튜브 시작 시각만 다른 주소, 언어 경로만 다른 주소, 한 사이트에서 제목과 읽은 글이 똑같은 주소)는 한 페이지로 셉니다. 화면에는 답변이 인용한 주소를 그대로 보여 줍니다(`src/analysis/audit/disclosure-scope.ts`, `src/analysis/audit/page-identity.ts`). 모두 한 번 뽑은 표본의 결과라 에디션 전체의 백분율로 적지 않습니다.

## 한계

- 표시가 있는 페이지 수는 최소입니다. 이미지로만 넣은 표시, 열리지 않은 페이지, 한국어가 아닌 페이지는 세지 못하고, 표기가 다른 브랜드 이름은 놓칠 수 있습니다.
- 표시가 있다는 것은 글쓴이가 협찬이나 제휴를 밝혔다는 뜻일 뿐, 글이 틀렸다거나 답변에 나온 브랜드의 협찬이라는 뜻이 아닙니다. 표시를 찾지 못한 페이지도 깨끗하다고 하지 않습니다.
- 답변에 이름이 나온 순서나 횟수는 품질을 뜻하지 않습니다. 다시 묻기로 연 답변은 측정한 답변과 다를 수 있습니다.
- 12월 13일 페이지 읽기 기록은 그때 남긴 결과를 옮긴 것이라 일부 항목(수집 시각, 언어, 본문 해시, 브랜드 이름)이 없습니다. 이어서 비교해도 되는 방법론 버전은 `src/analysis/continuity.ts`에 있습니다.

## 검증

- 단위 테스트(`tests/unit`, `tests/client`, `tests/pipeline`, `tests/contracts`): 표시 규칙, 유사도 기준, 성분표 줄, 가리는 수, 지난 에디션 비교, robots.txt, 429·503·할당량·오래된 응답 처리.
- e2e(`tests/e2e`, headless Chromium): 모든 경로의 출처 표시와 에디션 날짜, 위 화면 상태, 너비별 측정, 화면을 열 때 밖으로 나가는 요청이 없는지.
- 화면 코드가 API 클라이언트(`src/genrank`)를 불러오면 린트가 실패합니다(`eslint.config.js`). CI(`.github/workflows/ci.yml`)는 키 없이 샘플 데이터로 검사합니다.

## AI 도구 사용

- 도구: Claude Code (모델 Claude Opus 5.5, Claude Fable 5.2), 브라우저 에이전트 Aside.
- 쓴 곳: 작업 계획과 분담, 코드와 테스트 작성, 화면 문구와 이 문서 작성, 화면 시안, 설계 검토와 코드 검토, 검토를 통과한 변경의 병합과 배포.
- 사람이 한 일: 제작자가 범위, 제품 방향, 데이터 사용 규칙을 정하고, 화면 시안과 배포된 사이트를 보고 방향을 고쳤습니다. 대회 제출은 제작자 계정으로 합니다.
- Aside는 제작자의 결정을 작업 쪽에 전달하고, 배포된 사이트를 브라우저로 확인하고, 제작자 계정의 제출 양식 입력을 돕습니다.
- 빌드와 화면에는 AI 모델을 부르는 단계가 없습니다. 협찬·제휴 표시와 거의 같은 문장은 정해진 규칙으로 찾습니다 (`src/analysis/audit/`, `src/analysis/answer-sentences.ts`).

## 데이터와 라이선스

- 출처: GenRank.com. 데이터 블록마다 출처 줄을, 모든 화면의 바닥글에 출처와 에디션을 적습니다. 이 사이트는 GenRank.com과 제휴하거나 보증받은 서비스가 아닙니다.
- 고른 12개 카테고리만 다룹니다. 답변 문장은 질문 화면의 HTML에만 최신 에디션의 것만 보여 주고, 공유 이미지와 배포된 JSON에는 넣지 않으며, 원자료 내려받기는 없습니다.
- 페이지 주인은 공개 저장소의 GitHub 이슈로 고칠 곳을 알릴 수 있습니다. 저장소 안의 실제 데이터는 테스트용으로 잘라 낸 작은 응답뿐입니다.
- 코드 라이선스: MIT (`LICENSE`). GenRank.com 데이터는 GenRank.com의 것이며 이 라이선스에 포함되지 않습니다.
