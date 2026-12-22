# 빈칸노트

AI 답변 근거 감사: 경쟁사는 나오고 우리 브랜드는 빠진 질문과, 그 답변이 인용한 페이지를 보여 주는 정적 사이트입니다.

- 배포 주소: https://binkan-note.pages.dev
- 저장소: https://github.com/byeolki/binkan-note-public
- 데이터: GenRank.com API v2 (출처: GenRank.com)
- 범위: 12개 카테고리, 카테고리마다 GenRank 순위 상위 30개 브랜드 (`config/curated.json`)

## 누가 언제 왜 여는가

GenRank.com은 매주 같은 질문을 AI 6곳(ChatGPT, 네이버 AI 브리핑, 네이버 AI탭, Claude, Gemini, 구글 AI 개요)에 묻고 답변에 나온 브랜드를 세어 주간 결과(에디션)를 냅니다. 중간 순위 브랜드의 사내 마케터나 대행사 담당자는 임원이나 광고주에게서 "AI가 왜 경쟁사는 추천하고 우리는 빼는가"라는 질문을 받습니다. 빈칸노트는 새 에디션이 나온 뒤 이 질문에 근거로 답하려고 여는 도구입니다. 한 브랜드에 대해 카테고리의 모든 질문과 AI 6곳을 한 화면에 놓고, 경쟁사만 나온 답변이 어떤 페이지를 인용했는지, 그 페이지에 우리 브랜드가 실려 있는지를 보여 줍니다.

아래에서 "비교 브랜드"는 같은 질문에서 가장 많이 언급된 다른 브랜드 최대 5개를, "격차 질문"은 비교 브랜드는 나오고 이 브랜드는 빠진 질문(판정 규칙은 아래 "직접 계산하는 것" 참고)을 뜻합니다.

## 화면 구성

| 화면 | 경로 | 내용 |
|---|---|---|
| 첫 화면 | `/` | 미리 고른 사례 한 건(실제 AI 답변 한 건을 보여 주는 답변 카드, 이 브랜드가 빠진 질문 수, 질문마다 AI 칩, 인용문, 많이 인용된 페이지, 할 일), 다루는 범위, 브랜드 검색(이름, 별칭, 홈페이지 주소), 예시 브랜드. 다루지 않는 브랜드를 찾으면 다루지 않는 이유(12개 카테고리의 GenRank 순위 상위 30개 브랜드만 분석), 이름이 비슷한 브랜드, 다루는 카테고리, GenRank.com 바로가기를 안내하고, 카테고리 이름을 찾으면 그 카테고리의 브랜드 목록으로 안내 |
| 브랜드 목록 | `/brands` | 다루는 카테고리와 브랜드 목록 (자바스크립트 없이도 동작하는 검색 대안) |
| 브랜드 감사 | `/b/{브랜드}/{카테고리}` | 맨 위에 GenRank 순위와 할 일로 가는 링크, 이번 주 이 브랜드가 빠진 질문 수와 최근 4주 답변 중 이 브랜드가 나온 답변 수, 답변 카드(AI 한 곳에 물은 질문, 그 답변에 나온 브랜드를 GenRank.com 집계 순서대로, 빈칸으로 남은 이 브랜드, 경쟁사 이름이 나온 문장). 그 아래 질문마다 카드 하나: AI 6곳을 칩 하나씩으로 놓고 이번 주 답변을 네 가지로 구분합니다(이 브랜드 언급, 경쟁사만 언급, 둘 다 없음, 답변 없음). 카드를 펼치면 4주 기록, 인용문 하나, 질문 상세와 GenRank.com으로 가는 링크가 나옵니다. 이어서 회색으로 적은 범위 밖 질문(기록된 주에 한 번도 나오지 않아 격차 판정에서 뺀 질문), 그 답변들이 인용한 페이지, 할 수 있는 일(무엇을 할지, 왜, 방법 순서), 비율과 순위의 흐름(순위 추이와 평소 흔들림 범위, 4주 변화 판정) |
| 질문 상세 | `/b/{브랜드}/{카테고리}/q/{질문}` | AI별 4주 기록, 경쟁사만 나온 답변이 인용한 페이지와 그 분류, 페이지 확인 결과(확인 기록이 없으면 표시하지 않음), 4주 도메인 흐름, 경쟁사가 추천된 문장 인용(200자 이내, 키워드 태그 포함) 3개와 접어 둔 나머지, 이 질문이 근거인 할 일과 다음 격차 질문으로 가는 링크 |
| 할 일 목록 | `/b/{브랜드}/{카테고리}/actions` | 근거가 있는 페이지별 할 일 최대 5개와 권하지 않는 방법, 인쇄용 화면 |
| 계산 방법 | `/about` | 모든 판정 규칙, 방법론 연속성 표(GenRank 방법론 버전 가운데 서로 비교해도 되는 구간), 데이터 출처와 수집 기록 |
| 데이터 상태 | `/status` | 에디션 상태(최신, 더 새 에디션 있음, 오래됨, 샘플), 실행 ID, 수집 시각, 수집 기록 요약(성공, 429, 503, 오래된 캐시 응답 수)과 그 상태가 화면 숫자에 주는 뜻, 기록된 주와 빠진 주, 페이지 확인 상태. 바닥글과 `/about`에서 연결 |

모든 페이지에는 그 페이지 내용으로 만든 공유 이미지(1200x630 PNG)와 설명, Open Graph 태그가 붙습니다. 브랜드 감사 이미지에는 빠진 질문 수가, 질문 상세 이미지에는 질문과 격차 수가 들어가고, 출처와 에디션, 자체 계산 표시가 함께 들어갑니다. 빌드할 때 `src/og/`(`page-meta.ts`가 문구, `render.ts`가 그림)에서 만들어 `dist/og/`에 씁니다.

## 화면

실제 데이터(2026년 12월 20일 에디션)로 만든 사이트를 너비 1440px와 390px에서 찍었습니다.

| 화면 | 1440px | 390px |
|---|---|---|
| 첫 화면 | <img src=".github/readme/landing-desktop.webp" alt="첫 화면: 브랜드 검색창과 Spaces 사례의 답변 카드, 이번 주 빠진 질문 4개" width="480"> | <img src=".github/readme/landing-mobile.webp" alt="첫 화면 휴대폰 배치: 검색창과 답변 카드가 한 줄로 쌓인 모습" width="180"> |
| 브랜드 감사 (Spaces, 코워킹 스페이스) | <img src=".github/readme/audit-desktop.webp" alt="Spaces 브랜드 감사: GenRank 순위 17위, 이번 주 질문 6개 중 4개에서 빠짐, 답변 카드" width="480"> | <img src=".github/readme/audit-mobile.webp" alt="Spaces 브랜드 감사 휴대폰 배치: 빠진 질문 수, 최근 4주 144개 답변 중 9개, 답변 카드" width="180"> |
| 질문 상세 | <img src=".github/readme/question-desktop.webp" alt="질문 상세: Spaces 2/24와 비교 브랜드 20/24, AI별 4주 기록 표" width="480"> | <img src=".github/readme/question-mobile.webp" alt="질문 상세 휴대폰 배치: 격차 판정과 비교 수치" width="180"> |
| 데이터 상태 (`/status`) | <img src=".github/readme/status-desktop.webp" alt="데이터 상태: 에디션, 실행 ID, 수집 시각과 이번 실행 API 요청 수" width="480"> | <img src=".github/readme/status-mobile.webp" alt="데이터 상태 휴대폰 배치: 에디션 정보 목록" width="180"> |
| 검색 결과 없음 | <img src=".github/readme/search-none-desktop.webp" alt="다루지 않는 브랜드 검색: 다루지 않는 이유, 다루는 카테고리 목록, 다루는 브랜드 전체 보기와 GenRank.com 처음 화면 열기 링크" width="480"> | <img src=".github/readme/search-none-mobile.webp" alt="다루지 않는 브랜드 검색 휴대폰 배치: 이유와 카테고리 칩" width="180"> |

## GenRank.com 화면과 다른 점

GenRank.com은 질문마다 AI 답변, 언급된 브랜드, 인용된 출처를 공개하고 카테고리별 순위를 냅니다. 이 사이트는 그 값을 다시 만들지 않고 GenRank 값이 나오는 곳마다 "GenRank.com에서 보기" 링크로 연결하며, 아래 네 가지를 더합니다.

- 한 브랜드를 기준으로 카테고리의 모든 질문과 AI 6곳을 한 화면에 놓고, 답변마다 이 브랜드가 나왔는지, 경쟁사만 나왔는지, 둘 다 없는지, 답변이 없는지를 칩으로 구분합니다.
- 경쟁사만 나온 답변이 인용한 페이지를 직접 열어 이 브랜드 이름이 실려 있는지 확인합니다.
- 인용 페이지를 대응 방법이 있는 유형과 손댈 수 없는 유형으로 나눕니다.
- 근거 답변이 붙은 페이지별 할 일과, 권하지 않는 방법 목록을 냅니다.

## GenRank.com 연결

GenRank 데이터가 나오는 곳마다 그 데이터가 나온 GenRank.com 페이지로 연결합니다. 주소는 `https://www.genrank.com/ko-kr/` 아래 카테고리(`c/`), 브랜드(`e/`), 질문(`q/`) 페이지이며, 원본 응답의 slug로 `src/analysis/derive.ts`에서 만듭니다. 이름 안에 넣은 링크에는 ↗ 표시가 붙습니다.

| 요소 | 연결되는 페이지 | 파일 |
|---|---|---|
| 데이터 블록 끝 출처 줄의 "GenRank.com" | 그 블록의 질문(질문 상세, 출처 패널, 도메인 흐름, 첫 화면 근거), 브랜드(첫 화면 사례, 감사 요약), 카테고리(질문 목록, 인용 페이지, 할 일, 순위 추이). 여러 카테고리를 묶은 블록(첫 화면 범위, `/brands`, `/about`, `/status`)은 링크 없이 이름만 둡니다 | `src/components/SourceLine.astro` |
| 브랜드 이름 (답변 카드에 나온 브랜드와 빈칸 브랜드, 인용 페이지와 인용문의 경쟁사, 질문 상세의 비교 브랜드) | 브랜드 | `src/components/BrandName.astro` |
| 답변 카드의 질문, 감사 머리글의 카테고리와 GenRank 순위, 첫 화면 제목의 브랜드와 카테고리, 인용 페이지의 "인용한 질문" | 질문, 카테고리, 브랜드 | `src/components/GenrankLink.astro` |
| "GenRank.com에서 보기" 버튼과 문구: 감사 머리글(브랜드), 질문 카드와 첫 화면 질문 카드, 질문 상세, 인용문(질문), 순위 추이와 `/brands`(카테고리) | 브랜드, 질문, 카테고리 | `src/components/GenrankOut.astro`, `src/components/BrandHeader.astro`, `src/components/QuoteFigure.astro`, `src/components/AuditTrend.astro` |

머리글과 바닥글의 GenRank.com은 첫 화면으로 연결합니다. e2e 검사(`tests/e2e/genrank-links.spec.ts`)는 실제 데이터 빌드에서 머리글과 바닥글을 뺀 모든 GenRank 링크가 `c/`, `e/`, `q/` 페이지인지, 브랜드 감사 페이지마다 세 종류가 다 있는지 확인합니다.

## 화면에서 알리는 상태

느리거나 실패하거나 비어 있는 상태를 화면에 글로 알립니다. 검색 상태 문구는 빌드된 HTML에 숨긴 채로 들어 있고 스크립트가 맞는 것을 보여 줍니다. 데이터 상태는 빌드할 때 정하므로 방문자의 시계에 따라 화면이 바뀌지 않습니다.

| 상태 | 화면에 나오는 것 | 나오는 곳 | 파일 |
|---|---|---|---|
| 검색 목록 불러오는 중 | "브랜드 목록을 불러오는 중이에요" | 첫 화면 검색창 아래 | `src/components/BrandSearch.astro` |
| 검색 목록 불러오기 실패 (10초 제한 포함) | 실패 안내와 `/brands` 브랜드 목록 링크 | 첫 화면 검색창 아래 | `src/components/BrandSearch.astro` |
| 검색 결과 없음 | 다루지 않는 이유, 이름이 비슷한 브랜드, 다루는 카테고리, GenRank.com에서 찾아보기 링크 | 첫 화면 검색창 아래 | `src/components/BrandSearch.astro` |
| 자바스크립트 꺼짐 | 검색 대신 `/brands`로 가는 안내 | 첫 화면 검색창 아래 | `src/components/BrandSearch.astro` |
| 이번 주 답변 없음 | 질문 카드 요약에 "이번 주 답변 없음", AI 칩은 "답변 없음" | 브랜드 감사의 질문 카드 | `src/components/QuestionFacts.astro`, `src/components/copy.ts` |
| 빌드 때 더 새 에디션이 있음 | 머리글 아래 띠와 "데이터 상태 보기" 링크 | 모든 페이지 | `src/layouts/Base.astro` |
| 에디션이 오래됨 (사이트 데이터를 만들 때 에디션 시작일에서 14일 넘게 지남) | 머리글 아래 띠, 에디션 나이, "데이터 상태 보기" 링크 | 모든 페이지 | `src/layouts/Base.astro`, `src/components/data-status.ts` |
| 샘플 데이터로 빌드 | "샘플 데이터 (실제 GenRank.com 최신 데이터 아님)" 띠 | 모든 페이지 | `src/layouts/Base.astro` |
| 수집 기록 | 429, 503, 오래된 캐시 응답 수와 그 뜻, 빠진 주, 페이지 확인 상태 | `/status` | `src/pages/status.astro`, `src/components/data-status.ts` |

주간 수집이 실패하면 그 주는 완료 처리되지 않고, 다음 빌드는 마지막으로 완료된 에디션을 그대로 씁니다. 이 경우는 `/status`의 에디션 나이와 오래됨 띠로 드러납니다. e2e 검사는 `tests/e2e/states.spec.ts`에 있습니다.

## GenRank 데이터 사용 방식

배포된 사이트는 화면을 열 때 GenRank API를 부르지 않습니다. 미리 받아 둔 응답으로 만든 정적 HTML만 올라가 있습니다.

주간 흐름 (`.github/workflows/refresh.yml`):

1. GitHub Actions가 월요일부터 토요일까지 매일 05:10(KST)에 `/runs`를 읽습니다. 새로 끝난 실행이 없고 채울 응답도 없으면 보통 요청 1~2회로 끝냅니다(캐시가 오래된 응답이 오면 1분 뒤 한 번 더 읽습니다). 예약 실행은 저장소 변수 `REFRESH_ENABLED`가 켜져 있을 때만 실행됩니다. 이 저장소를 복사한 곳에서는 꺼진 상태로 남습니다.
2. 새 주가 있으면 필요한 요청과 비용을 먼저 계산하고, 남은 할당량(`X-Quota-Remaining`, `X-Quota-Month-Remaining`)에서 10%를 남긴 범위 안에서만 읽습니다. 모자라면 이번 주 응답을 먼저 읽고, 지난 주 응답 채우기부터 줄입니다.
3. 받은 원본 응답은 공개하지 않는 별도 `data` 브랜치에 저장합니다. 요청 하나당 파일 하나로 쓰고, 이미 있는 파일은 다시 읽지 않습니다.
4. `npm run derive`가 원본에서 화면용 JSON을 만들고(API 호출 없음), `astro build`가 정적 페이지를 만든 뒤 e2e 확인을 거쳐 Cloudflare Pages에 올립니다. 어느 단계든 실패하면 이전 배포가 그대로 남습니다.

사용하는 API 경로 (`src/genrank/client.ts`, `src/pipeline/plan.ts`):

| 경로 | 쓰는 곳 |
|---|---|
| `/runs` | 새 주 확인, 실행 ID |
| `/models` | AI 6곳의 이름, 구성에서 빠진 AI 구분 |
| `/categories/{key}/questions` | 질문 목록, 교체된 질문, GenRank 질문 점수 |
| `/categories/{key}/rankings` | GenRank 순위(그대로 표시), 다루는 브랜드 |
| `/categories/{key}/history` | 순위 추이, 주별 방법론 버전 |
| `/categories/{key}/graph` | 페이지 확인이 부족할 때 쓰는 도메인 흐름 |
| `/questions/results` (일괄), `/questions/{slug}/results?week=` | 답변 원문, 언급 브랜드, 인용 출처와 그 분류(인용 페이지 분류에 사용), 지난 주 응답 채우기 |
| `/entities/{id}` | 브랜드 별칭과 합쳐진 브랜드 |

범위를 정할 때 한 번 쓴 조사 도구(`scripts/probe.ts`)는 위 경로 외에 `/categories`, `/categories/{key}`, `/categories/{key}/matrix`, `/categories/{key}/citations`, `/sources`, `/methodology`, `/entities/search`도 읽습니다. 주간 수집과 화면 계산에는 쓰지 않습니다.

할당량 처리: 요청 사이에 고정 간격을 둡니다(`X-RateLimit-Limit`의 80% 속도). `429 RATE_LIMITED`는 `Retry-After`만큼 기다렸다가 다시 시도하고(최대 5번), `429 QUOTA_EXCEEDED`는 실행을 멈춘 뒤 다음 날 이어서 읽습니다. 503은 간격을 늘려 세 번까지 다시 시도합니다. 오래된 캐시 응답(`X-GenRank-Stale`)으로는 한 주를 완료 처리하지 않습니다. 각 화면의 바닥글과 `/about`에 실행 ID, 수집 시각, 요청 수, 사용한 경로가 표시됩니다.

### 수집 기록 발췌

모든 요청은 `data` 브랜치의 `ledger.jsonl`에 경로, 상태, 남은 할당량과 함께 기록됩니다. 아래 표는 2026년 12월 21일 수집(요청 1,004회, 모두 200)의 실제 기록에서 경로마다 마지막 요청 한 줄을 골라, 키와 매개변수를 빼고 카테고리·질문·브랜드 식별자를 `{...}`로 바꿔 옮겼습니다. 남은 할당량은 일 할당량 / 월 할당량입니다.

| 경로 | 요청 수 | 상태 | 남은 할당량 |
|---|---|---|---|
| `/runs` | 2 | 200 | 999 / 9,775 |
| `/models` | 1 | 200 | 997 / 9,873 |
| `/categories/{key}/questions` | 12 | 200 | 952 / 9,828 |
| `/categories/{key}/rankings` | 12 | 200 | 951 / 9,827 |
| `/categories/{key}/history` | 12 | 200 | 950 / 9,826 |
| `/categories/{key}/graph` | 12 | 200 | 949 / 9,825 |
| `/questions/results` | 2 | 200 | 863 / 9,741 |
| `/questions/{slug}/results?week=` | 602 | 200 | 261 / 9,776 |
| `/entities/{id}` | 349 | 200 | 811 / 9,676 |

## 직접 계산하는 것

아래 숫자는 GenRank.com 집계를 바탕으로 이 사이트가 계산한 값이며 GenRank 점수가 아닙니다. 화면에는 "자체 계산" 표시가 붙습니다. 격차와 변화 판정 기준값은 `src/analysis/constants.ts`, 인용 페이지 분류 규칙은 `src/analysis/actionability.ts`, 페이지 확인 기준은 `config/curated.json`과 `src/pipeline/pagecheck.ts`에 있습니다.

- 격차 판정: 최근 4주, 질문 하나, AI 6곳 기준입니다. 비교 브랜드가 4주 중 2주 이상 나온 AI가 3곳 이상이고 이 브랜드가 나온 AI가 1곳 이하이며 비교 브랜드 언급 수의 중앙값이 이 브랜드 언급 수보다 많으면 "분명한 격차"입니다. 그렇지 않더라도 비교 브랜드 언급 수의 중앙값이 6회 이상이고 언급 비율이 이 브랜드보다 25%p 이상 높으면 "격차 가능성"입니다. (`/about#gap-verdict`)
- 4주 변화 판정: 최근 4주와 그 전 4주의 주별 언급 비율을 비교합니다. 8주를 4주씩 둘로 나누는 70가지 경우를 모두 따져(정확 순열 검정), 실제 차이만큼 큰 경우가 5% 이하(p ≤ 0.05)일 때만 "4주 단위로 실제 변화로 보임"이라고 쓰며, 8주에서는 두 기간이 완전히 갈릴 때만 여기에 해당합니다. 화면에는 판정 문구만 나옵니다. (`/about#change`)
- 인용 페이지 분류와 페이지 확인: 격차 답변이 인용한 페이지를 11개 규칙으로 분류하고, 질문마다 상위 5개 페이지를 열어 이 브랜드 이름이 실려 있는지 확인합니다. robots.txt를 따르고, 사이트마다 3초 간격, 10초 제한, 2MB 상한을 둡니다. 페이지 본문은 저장하지 않습니다. (`/about#actionability`, `/about#page-check`)

## 한계

- 순위 상승을 약속하지 않습니다. 인용된 페이지에 실리면 추천된다는 인과는 증명하지 못합니다. 정해진 질문만 보고, 출처를 표시하지 않은 답변은 근거를 알 수 없습니다. 질문 하나의 수치는 방향만 보여 줍니다.
- GenRank 방법론 버전은 주에 따라 다릅니다. 이어서 비교해도 되는 버전은 `src/analysis/continuity.ts`의 연속성 표에 적혀 있고, 표에 없는 버전이 나오면 빌드가 멈춥니다. 2026년 12월 6일부터 AI 8곳이 6곳으로 바뀌었기 때문에 구성에서 빠진 AI(Copilot, Google AI Mode)의 답변은 계산에서 뺍니다.
- 페이지 확인은 열리는 페이지에만 됩니다. 네이버 카페, 인스타그램, robots.txt가 막은 호스트는 "정책상 확인 안 함"으로 따로 셉니다. 열린 페이지 비율이 기준(40%)보다 낮으면 확인 결과를 작은 표시로만 보여 줍니다. GitHub Actions 서버에서 열리는 페이지 비율은 사이트마다 달라서, 워크플로의 페이지 확인 단계는 저장소 변수(`PAGECHECK_ENABLED`)를 켤 때만 실행됩니다. 확인 기록이 없는 동안에는 질문 상세에서 페이지 확인 결과가 빠지고 4주 도메인 흐름만 남습니다.

## 검증

- 단위 테스트(`tests/unit`, `tests/client`, `tests/pipeline`, `tests/contracts`): 판정 규칙의 경계값, 429·503·할당량 소진·오래된 응답 처리, 주 완료 규칙, robots.txt 처리를 확인합니다.
- e2e(`tests/e2e`, 너비 1280px와 390px): 첫 화면에서 브랜드 감사, 질문 상세, 할 일 목록까지 가는 경로, 자바스크립트를 끈 상태, 모든 경로의 출처 표시와 에디션 날짜, 화면을 열 때 밖으로 나가는 요청이 없는지를 확인합니다.
- 화면 코드가 API 클라이언트(`src/genrank`)를 불러오면 린트가 실패합니다 (`eslint.config.js`).
- CI(`.github/workflows/ci.yml`)는 키 없이 샘플 데이터로 위 검사를 모두 돌립니다.

## 로컬에서 실행

Node 26이 필요합니다 (`.nvmrc`).

```sh
npm ci
npm run check        # 포맷, 린트, 타입 검사, 단위 테스트
npm run build        # 샘플 데이터로 빌드, API 키 불필요
npx playwright install chromium-headless-shell
npm run test:e2e     # dist를 미리보기 서버로 띄워 headless로 확인
```

`DATA_DIR` 없이 빌드하면 작은 샘플 데이터로 만들어지고, 모든 화면에 "샘플 데이터 (실제 GenRank.com 최신 데이터 아님)" 띠가 표시됩니다.

실제 데이터로 빌드하려면 GenRank API 키가 필요합니다. 키는 `.env` 파일(저장소에 올라가지 않음)에만 둡니다.

```sh
echo 'GENRANK_API_KEY=...' > .env
set -a; . ./.env; set +a                # .env의 키를 현재 셸에 불러옵니다
npm run prefetch -- --data-dir ./data   # 할당량을 씁니다
npm run derive -- --data-dir ./data     # API 호출 없음
DATA_DIR=./data npm run build
```

## 저장소 구성

| 폴더 | 내용 |
|---|---|
| `.github/` | CI(샘플 데이터 모드)와 주간 수집 워크플로, 이 문서의 화면 캡처(`.github/readme/`) |
| `config/` | 다루는 12개 카테고리, 첫 화면 사례 후보, 페이지 확인 기준 |
| `fixtures/` | 잘라 낸 실제 응답 몇 개와 경계 사례용 합성 데이터 |
| `public/` | 정적 파일 |
| `scripts/` | `prefetch`, `derive`, `check-submission` 실행 파일, 범위를 정할 때 한 번 쓴 API 조사 도구 `probe` |
| `src/contracts/` | 원본과 화면용 데이터의 타입과 Zod 검증 |
| `src/genrank/` | API 클라이언트, 요청 간격, 할당량 기록 |
| `src/analysis/` | 격차, 변화, 분류, 인용문 계산 (입출력 없는 순수 함수) |
| `src/pipeline/` | 요청 계획, 원본 저장, 페이지 확인 |
| `src/og/` | 페이지별 공유 이미지와 설명 |
| `src/pages/`, `src/components/`, `src/layouts/`, `src/styles/` | Astro 사이트 |
| `tests/` | Vitest 단위 테스트와 Playwright e2e |

## AI 도구 사용

- 도구: Claude Code (모델 Claude Opus 5.5, Claude Fable 5.2), 브라우저 에이전트 Aside.
- 쓴 곳: 작업 계획과 분담, 코드와 테스트 작성, 화면 문구와 이 문서 작성, 화면 시안, 설계 검토와 코드 검토, 검토를 통과한 변경의 병합과 배포.
- 사람이 한 일: 제작자가 범위, 제품 방향, 데이터 사용 규칙을 정하고, 화면 시안과 배포된 사이트를 보고 방향을 고쳤습니다. 대회 제출은 제작자 계정으로 합니다.
- Aside는 제작자의 결정을 작업 쪽에 전달하고, 배포된 사이트를 브라우저로 확인하고, 제작자 계정의 제출 양식 입력을 돕습니다.
- 빌드와 화면에는 AI 모델을 부르는 단계가 없습니다. 인용문과 키워드 태그는 정해진 규칙으로 뽑습니다 (`src/analysis/quotes.ts`, `src/analysis/data/attribute-lexicon.ts`).

## 데이터와 라이선스

- 화면의 GenRank 데이터 블록마다 끝에 출처 줄 하나("출처: GenRank.com", 에디션 날짜, 자체 계산 여부)를 붙이고, 머리글에도 에디션 날짜를 표시합니다. 이 사이트는 GenRank.com과 제휴하거나 보증받은 서비스가 아닙니다.
- GenRank.com 전체 카테고리 가운데 고른 12개 카테고리의 상위 브랜드만 다루고, 전체 브랜드 목록을 옮겨 두지 않습니다. AI 답변은 경쟁사 이름이 나온 부분만 짧게 인용하고 전체 답변은 GenRank.com으로 연결합니다. 원자료 내려받기는 제공하지 않습니다.
- 저장소에 들어 있는 실제 데이터는 테스트용으로 잘라 낸 작은 응답뿐입니다.
- 코드 라이선스: MIT (`LICENSE`). GenRank.com 데이터는 GenRank.com의 것이며 이 라이선스에 포함되지 않습니다.
