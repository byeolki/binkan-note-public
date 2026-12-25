# 협찬 성분표

AI가 추천한 브랜드로 결제하기 직전에, 그 답변이 인용한 페이지에 협찬·제휴 표시가 있는지 보는 정적 사이트입니다. GenRank.com API v2로 받아 둔 12개 카테고리 질문 86개의 AI 답변과, 이 사이트가 인용 페이지를 직접 읽은 결과로 빌드하고, 화면을 열 때는 GenRank API를 부르지 않습니다.

[배포 주소: binkan-note.pages.dev](https://binkan-note.pages.dev) · [저장소: github.com/byeolki/binkan-note-public](https://github.com/byeolki/binkan-note-public)

이 사이트에서만 보이는 것 (2026년 12월 20일 에디션, 수는 자체 계산, 출처: GenRank.com):

1. 표시 페이지와 거의 같은 답변 문장: '모션베드 괜찮은 브랜드 추천해 줘'의 Claude 답변 문장 하나는 newsmeta.kr 페이지 문장과 유사도 0.77이고, 그 페이지에는 "이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다."라는 표시가 있습니다. 이런 쌍은 최소 8쌍(질문 4개)이고 `/copied/`에 모았으며, '협찬 빼고 보기'가 그 문장에 줄을 긋습니다.
2. 표시 낱말 없는 답변: 협찬·제휴 표시가 있는 페이지를 인용한 답변 85개 중 최소 60개는 답변 어디에도 협찬·광고·제휴 같은 말이 없었습니다.
3. 함께 인용: '스프링 매트리스 좋은 브랜드 추천해 줘'에 AI 다섯 곳이 에이스침대를 말했지만, AI 여섯 곳이 인용한 페이지 41곳 중 AI 두 곳 이상이 함께 인용한 페이지는 0곳(손으로 확인)이었습니다.
4. GenRank.com을 인용한 답변: 네이버 AI 브리핑은 출처를 단 답변 86개 중 33개가 GenRank.com 페이지를 인용했고, 11월 1일 에디션에서는 0개였습니다.

첫 화면은 아무것도 누르지 않아도 첫 칩의 결과가 첫 HTML에 펼쳐져 있고, 칩을 누르면 페이지를 옮기지 않고 그 자리에서 결과가 바뀝니다([e2e](tests/e2e/landing.spec.ts#L140-L173)). 결과의 '결제 전에 할 일' 버튼은 그 질문의 할 일 목록으로 가고([e2e](tests/e2e/landing.spec.ts#L192-L201)), 거기서 브랜드마다 글자로 된 표시를 못 찾은 페이지를 열어 보고 '표시 봤어요'나 '표시 못 봤어요'를 누르면 그 브랜드 줄이 '먼저 볼 3곳 중 1곳 확인'에서 '먼저 볼 3곳 확인 끝'으로 바뀝니다([`brandSeenLine`](src/components/page-seen.ts#L137-L156)). '이 질문 지켜보기'를 누른 질문은 다음에 첫 화면 위로 올라오고, 새 에디션에서 수가 바뀌면 '바뀌었어요'가 붙습니다.

## 실행 방법

Node 26(`.nvmrc`). 키 없이 저장소 안의 샘플 데이터로 빌드하고 검사합니다(화면에 샘플 데이터 띠가 붙음). 실제 데이터 빌드는 [주간 갱신](#주간-갱신)에 있습니다.

```sh
npm ci
npm run check     # 포맷, 린트, 타입, 단위 테스트
npm run build     # DATA_DIR 없이: 샘플 데이터, API 키 필요 없음
npx playwright install chromium-headless-shell
npm run test:e2e  # 만든 dist/를 headless Chromium으로 검사
```

## GenRank API 경로

아래 요청은 모두 주간 수집(`npm run prefetch`, 새 에디션 확인은 [`readRuns`](src/pipeline/prefetch.ts#L325-L334))이 보내고, 응답은 `data` 브랜치에 저장된 뒤 `npm run derive`가 화면용 JSON으로 바꿉니다. 경로 하나를 `src/genrank/client.ts`의 함수 하나가 맡습니다.

| 요청 | 함수 | 화면에서 쓰는 곳 |
|---|---|---|
| `GET /api/v2/runs?weeks=` | `getRuns` | 에디션 날짜: 모든 화면의 출처 줄, `/status`, 다음 에디션 날짜 |
| `GET /api/v2/models` | `getModels` | AI 서비스 이름: 답변 머리, 브랜드 줄, 다시 묻기 링크 |
| `GET /api/v2/categories/{key}/questions` | `getCategoryQuestions` | 질문 문장: 첫 화면, 질문 찾기, `/c/`, `/q/` 제목 |
| `GET /api/v2/categories/{key}/rankings?limit=` | `getRankings` | 브랜드 화면(`/b/`)의 브랜드 목록 |
| `GET /api/v2/questions/results?slugs=` | `getQuestionResultsBulk` | 답변 원문과 인용 주소: 성분표, 답변 문장, 브랜드 줄, 할 일, 인용 페이지 읽기의 주소 목록 |
| `GET /api/v2/questions/{slug}/results?week=` | `getQuestionResultsWeek` | 지난 에디션과 8주 기록: 바뀐 줄, `/changes/`, `/rss.xml`, 인용 주 칸, `/genrank-cited/` 에디션별 수 |
| `GET /api/v2/entities/{id}` | `getEntity` | 브랜드 이름과 별칭: 브랜드 줄, '원 브랜드' 링크, '추천된 브랜드 쪽 페이지' 줄 |
| `GET /api/v2/categories/{key}/history`, `.../graph` | `getHistory`, `getGraph` | 저장만 하고 지금 화면에는 안 씀 |

모든 숫자에는 '자체 계산'과 출처 줄이 붙고, 데이터 블록마다 원래 페이지로 가는 링크('원 질문', '원 카테고리', '원 브랜드')가 있습니다. 페이지마다 제목, 160자 안의 설명, 공유 그림(og:image, 1200x630 PNG)을 따로 답니다(`src/og/page-meta.ts`, 그림은 `src/pages/og/[...path].png.ts`, 검사는 `tests/e2e/share-meta.spec.ts`).

## 화면 상태

질문 찾기의 상태 블록은 모두 첫 HTML에 들어 있고([QuestionSearch.astro](src/components/QuestionSearch.astro#L43-L97)), [`visibleBlock`](src/components/search-state.ts#L16-L30)이 단계와 검색어로 하나만 고르며, [`mountQuestionSearch`](src/components/search-client.ts#L94-L168)가 단계를 바꿉니다.

- 불러오는 중: 입력칸을 누르면 [`load`](src/components/search-client.ts#L127-L149)가 질문 목록을 요청하고, 글자를 넣었는데 아직 답이 없으면 '질문 목록을 불러오고 있어요.'와 막대 셋을 보입니다([표시](src/components/QuestionSearch.astro#L44-L51)).
- 느림: 3초(`SLOW_AFTER_MS`, [search-state.ts](src/components/search-state.ts#L7-L10)) 안에 답이 없으면 [타이머](src/components/search-client.ts#L131-L136)가 '오래 걸리고 있어요. 아래 질문 목록에서 바로 고를 수 있어요.'와 '질문 목록으로 가기'로 바꿉니다([표시](src/components/QuestionSearch.astro#L52-L66)).
- 불러오지 못함: 8초가 지나거나 HTTP 오류, 읽을 수 없는 응답이면 [`fetchIndexJson`](src/components/search-state.ts#L43-L67)이, 형식이 다른 응답이면 [Zod 검사](src/components/search-client.ts#L137-L141)가 실패로 보내고, [실패 분기](src/components/search-client.ts#L142-L148)가 '질문 목록을 불러오지 못했어요. 아래 질문 목록은 그대로 쓸 수 있어요.'와 [다시 시도](src/components/search-client.ts#L163-L166) 버튼을 보입니다([표시](src/components/QuestionSearch.astro#L86-L93)).
- 결과 없음: 맞는 질문이 0개면 [`visibleBlock`](src/components/search-state.ts#L27-L28)이 `empty`를 골라 그 낱말이 들어간 질문이 이번 에디션에 없다고 말하고 질문 목록 링크를 둡니다([표시](src/components/QuestionSearch.astro#L75-L85)).
- 같은 문장 없음: 표시 페이지와 거의 같은 답변 문장이 없는 칩은 그렇다고 쓰고, [`fallbackPages`](src/components/landing-result.ts#L427-L443)가 고른 표시 페이지(없으면 가장 많이 인용된 페이지)를 표시 문구와 함께 놓습니다([LandingResult.astro](src/components/LandingResult.astro#L383-L420)).
- 읽지 못한 페이지: 성분표의 '열리지 않음', '확인하지 않음'과 이유별 줄은 [`factsLines`](src/components/label-view.ts#L99-L145), 그 수를 세지 않는다는 설명은 [`factsCaption`](src/components/label-view.ts#L153-L182), 브랜드 줄의 '읽지 못해 세지 못한 페이지 N곳'은 [`unreadLine`](src/components/question-top.ts#L171-L175)이 씁니다.
- 에디션이 오래됨: [`editionNotice`](src/components/data-status.ts#L139-L152)가 빌드 때 더 새로운 에디션을 보았거나 에디션이 9일을 넘겼으면 띠를 HTML에 넣고([Base.astro](src/layouts/Base.astro#L111-L125)), 그 밖에는 방문자 시계로 [`staleEditionLine`](src/components/edition-age.ts#L32-L37)(`STALE_AFTER_DAYS` = 9, [L6-L11](src/components/edition-age.ts#L6-L11))이 '새 에디션 수집이 늦어지거나 실패했어요.' 띠를 켭니다([Base.astro](src/layouts/Base.astro#L250-L261)).
- 스크립트 꺼짐: `js` 클래스는 [첫 그리기 전에](src/layouts/Base.astro#L96-L100) 붙고, 없으면 [global.css](src/styles/global.css#L5204-L5213)가 스크립트 버튼을 숨겨 '스크립트가 꺼져 있어 검색을 쓸 수 없어요.'([문구](src/components/QuestionSearch.astro#L94-L96))가 보입니다. 질문 화면은 줄 긋기 없이 모든 문장을 보여 주고 그렇다고 적습니다([FilterToggle.astro](src/components/FilterToggle.astro#L70-L74)).
- 내 확인 기록과 저장 막힘: 누르기 전에는 '내 확인 기록 · 아직 누른 곳이 없어요 · 이 기기에만 저장'이고, 누르면 [`mountPageSeen`](src/components/question-client.ts#L341-L404)이 버튼을 눌린 모양으로 바꾸고 브랜드 줄과 목록 줄을 다시 셉니다. 브라우저가 저장을 막으면 확인 기록은 '이 브라우저는 저장이 막혀 있어 화면을 닫으면 사라져요'라고 적고([`questionSeenLine`](src/components/page-seen.ts#L158-L181)), 지켜보기 버튼은 '이 브라우저에서는 저장이 막혀 있어 지켜보기를 쓸 수 없어요.'라고 말합니다([landing-client.ts](src/components/landing-client.ts#L154-L157)).
- 수집 중 API 오류: [`runRequest`](src/genrank/client.ts#L407-L431)는 `429`에 `Retry-After`만큼, `503`에 점점 길게 기다려 다시 묻고, [`sealIfComplete`](src/pipeline/store-writer.ts#L287-L303)는 오래된 응답이나 다시 물을 응답이 남은 주를 닫지 않아 화면은 마지막으로 닫힌 에디션에 머뭅니다. [`prefetchExitCode`](src/pipeline/prefetch.ts#L632-L648)가 작업을 실패로 남기고, `/status`는 [`summarizeLedger`](src/components/data-status.ts#L47-L72)가 센 `429`, `503`, 오래된 응답 수를 보여 줍니다.

캡처와 e2e 검사 이름은 [화면 캡처](#화면-캡처)에 있습니다.

## 휴대폰 화면

960px보다 좁으면 한 칸입니다. 첫 화면은 위에서부터 제목, 누가 언제 쓰는지 한 문장, '무엇을 결제하려고 하나요?'와 칩 다섯 개, 첫 칩의 질문 결과, 같은 문장 모아 보기 링크, 질문 찾기, 그 질문의 성분표, 이번 에디션에서 찾은 것 순입니다([index.astro](src/pages/index.astro#L120-L330)). 결과는 아무것도 누르기 전부터 첫 HTML에 펼쳐져 있고, 칩을 누르면 같은 자리에서 그 칩의 결과로 바뀝니다([e2e](tests/e2e/landing.spec.ts#L140-L173)). 결과 안은 질문, '인용 페이지 N곳 중 최소 M곳에 표시' 한 줄, 표시 문구 하나, 두 브랜드와 브랜드마다 남는 인용 페이지 수, 줄 그은 답변 문장, 함께 인용 한 문장, 출처 줄, '결제 전에 할 일'과 '이 질문 지켜보기' 버튼 순입니다([LandingResult.astro](src/components/LandingResult.astro#L122-L304)). 결제 직전에 여는 화면이라 이 결과와 두 버튼을 성분표와 에디션 전체 수보다 위에 두고, 칩마다 '결제 전에 할 일' 버튼이 844px 안에서 끝나는지 [e2e](tests/e2e/landing.spec.ts#L625-L629)가 390, 360, 320px에서 검사합니다.

- 모든 휴대폰 너비: 읽는 글 16px, 작은 글(출처 줄, 보조 버튼, 표) 13.33px([토큰](src/styles/global.css#L44-L49)). 첫 화면 제목은 명조 23.04px로 390px에서 세 줄([L3286-L3296](src/styles/global.css#L3286-L3296)), 결과 질문은 19.2px([L3743-L3749](src/styles/global.css#L3743-L3749))이고, 질문과 줄 그은 문장의 설명은 두 줄까지만 보여 줍니다([L4628-L4645](src/styles/global.css#L4628-L4645)). 검색 입력 글자는 16px라 휴대폰 브라우저가 화면을 확대하지 않습니다([L3546-L3559](src/styles/global.css#L3546-L3559)).
- 누르는 높이 44px: 칩([L3433-L3454](src/styles/global.css#L3433-L3454)), 결과의 버튼 줄([L4760-L4782](src/styles/global.css#L4760-L4782)), 두 브랜드 링크([L3810-L3820](src/styles/global.css#L3810-L3820)), 표시 수 줄과 그 끝의 원 질문 링크([L3967-L3978](src/styles/global.css#L3967-L3978), [L5133-L5142](src/styles/global.css#L5133-L5142)), 검색 결과마다 두 줄([L3647-L3674](src/styles/global.css#L3647-L3674)), 질문 화면의 버튼 줄([L5366-L5377](src/styles/global.css#L5366-L5377))과 바뀐 줄 요약([L5280-L5290](src/styles/global.css#L5280-L5290)), 다시 묻기 링크([L1512-L1543](src/styles/global.css#L1512-L1543)).
- 가로로 밀리지 않음: 본문은 낱말 단위로 줄을 바꾸고 못 들어가는 낱말은 끊습니다([L103-L112](src/styles/global.css#L103-L112)). 긴 브랜드 이름과 경로 끝의 질문도 끊고([L3913-L3915](src/styles/global.css#L3913-L3915), [L305-L310](src/styles/global.css#L305-L310)), 480px보다 좁으면 경로가 여러 줄로 내려갈 수 있게 합니다([L314-L319](src/styles/global.css#L314-L319)). 옆으로 넘기는 것은 `/about`, `/status`의 넓은 표 상자 안뿐입니다([L3045-L3048](src/styles/global.css#L3045-L3048)). 320, 360, 390px에서 모든 화면이 접힌 내용을 펼쳐도 넘치지 않는지 [e2e](tests/e2e/question-page.spec.ts#L902-L928)가 검사합니다.
- 390px: 칩 다섯 개가 한 줄입니다. 모든 휴대폰 너비에서 '남는 인용 페이지' 글자와 두 브랜드는 한 줄에 들어가면 한 줄(44px)에 두고, 안 들어가면 두 브랜드가 함께 그 아래로 내려가 각자 칸 안에서 줄을 바꾸며, 브랜드 설명은 그 브랜드 바로 아래에 둡니다([L3859-L3900](src/styles/global.css#L3859-L3900)). 답변 문장과 페이지 문장은 좌우 두 칸입니다.
- 360px: 376px보다 좁으면 칩 사이와 안쪽 여백을 줄여 다섯 개를 한 줄에 두고([L3471-L3482](src/styles/global.css#L3471-L3482)), 누가 언제 쓰는지 줄을 13.33px로 줄이고([L3337-L3342](src/styles/global.css#L3337-L3342)), 두 브랜드 아래의 주의 문장을 버튼 줄 아래로 옮기고([L3937-L3956](src/styles/global.css#L3937-L3956)), 함께 인용 그림의 눈금 설명 앞부분을 뺍니다([L4201-L4213](src/styles/global.css#L4201-L4213)). 400px까지는 메뉴 링크 여백만 줄여 세 링크가 한 줄에 44px로 들어갑니다([L5248-L5263](src/styles/global.css#L5248-L5263)).
- 320px: 360px보다 좁으면 칩 간격을 더 줄이고([L3484-L3492](src/styles/global.css#L3484-L3492)), 메뉴의 '계산 방법'은 바닥글로만 두고([L5241-L5246](src/styles/global.css#L5241-L5246)), 함께 인용 문장을 버튼 줄 아래로 내려 '결제 전에 할 일' 버튼이 첫 화면에 남게 합니다([L4040-L4052](src/styles/global.css#L4040-L4052)). 340px보다 좁으면 두 문장 칸을 위아래로 놓습니다([L4946-L4957](src/styles/global.css#L4946-L4957)).
- 960px부터: 기준 글자를 120%로 올려 표 글자가 16px이 되고([L83-L89](src/styles/global.css#L83-L89)), 결과는 왼쪽, 성분표는 오른쪽 칸에 둡니다([L3262-L3284](src/styles/global.css#L3262-L3284)). 질문 화면의 성분표는 스크롤해도 옆에 남고([L5380-L5386](src/styles/global.css#L5380-L5386)), 휴대폰에서 접어 둔 바뀐 줄과 출처 목록은 펼쳐 둡니다([question-client.ts](src/components/question-client.ts#L406-L412)).

세 너비 모두 가로로 넘치지 않고 '결제 전에 할 일' 버튼이 844px 안에서 끝납니다. 12월 26일 실제 데이터 빌드를 headless Chromium, 화면 높이 844px로 잰 값입니다(첫 화면과 밀키트 질문 화면). 누르는 곳은 문장 밖의 링크와 버튼입니다. 0.25px 단위로 재므로 44px 상자가 소수점 픽셀에 걸리면 43.5px나 43.75px로 나오며, [e2e](tests/e2e/tap-targets.spec.ts#L240-L258)는 320, 390px에서 0.5px까지 허용합니다. 할 일 버튼이 844px 안에서 끝나는지는 칩마다 [e2e](tests/e2e/landing.spec.ts#L625-L629)가 검사합니다.

| 너비 | 가로 넘침(문서/화면) | 가장 작은 누르는 곳의 높이(첫 화면, 질문) | 할 일 버튼 아래 끝, 844px 안(첫 화면, 질문) |
|---|---|---|---|
| 320px | 없음(320/320) | 43.5px, 43.75px | 762px, 556px |
| 360px | 없음(360/360) | 43.5px, 43.75px | 814px, 556px |
| 390px | 없음(390/390) | 43.75px, 43.75px | 813px, 556px |

## 디자인

공공 기록처럼 읽히도록 잉크 한 색(#303030), 링크와 버튼의 파랑 한 색(#006997), 회색 막대만 쓰고, 색 옆줄을 단 카드, 그라데이션, 그림자, 이모지 아이콘 대신 1px 가는 줄과 표, 검은 틀의 성분표로 나눕니다([설명](src/styles/global.css#L1-L8), [토큰](src/styles/global.css#L58-L81), [가는 줄](src/styles/global.css#L73-L74)). `src/` 어디에도 `gradient`, `box-shadow`, `text-shadow`, `backdrop-filter`가 없고, 색은 파랑 #006997 하나와 검정, 흰색, 회색 계열뿐입니다. 협찬 표시는 빨강 같은 상태 색이 아니라 표시 문구 원문과 줄 긋기로 드러냅니다.

- 성분표: 식품의 영양정보 표 비율(틀 2.2%, 머리띠 24%, 줄 간격 10.4%)로 그려, 사는 사람이 이미 읽을 줄 아는 모양을 씁니다([L462-L468](src/styles/global.css#L462-L468)).
- 글꼴: 명조(Noto Serif KR 900, `--font-hed`)는 사이트 이름, 화면 제목과 그 바로 아래 줄, 8주 내내 먼저 말한 브랜드 이름에만 쓰고, 성분표를 포함한 나머지는 Pretendard입니다. 본문 크기는 1.2배 단계(`--scale-2`부터 `--scale5`, [L33-L49](src/styles/global.css#L33-L49))에서 고르고, 바닥글의 12px, 14px와 표 너비를 따르는 성분표 제목과 줄만 따로 정합니다. 비율 열은 자릿수가 맞는 숫자로 오른쪽 정렬합니다([L625-L630](src/styles/global.css#L625-L630)).
- 색: 바탕 #f9fafa, 보조 글 #707070, 머리띠와 성분표 틀은 검정, 바닥글은 검정에 가까운 #111110입니다. 보조 글은 처음 고른 #777777이 바탕 위 4.28:1이라, 이 사이트의 모든 바탕에서 4.5:1을 넘는 가장 가까운 회색으로 바꿨습니다([L67-L71](src/styles/global.css#L67-L71)).
- 여백: 1.44배 단계 여섯 개(4.6, 9.3, 16, 23, 33, 48px, [L51-L56](src/styles/global.css#L51-L56)), 화면 가장자리 24px, 768px부터 48px(960px부터는 기준 글자를 따라 57.6px, [L165-L173](src/styles/global.css#L165-L173)).
- 끊는 지점: 340, 360, 376, 400, 480, 600, 768, 960(두 칸), 1088, 1248, 1280, 1408px.

## 이번 에디션에서 찾은 것

2026년 12월 20일 에디션 전체(자체 계산, 출처: GenRank.com 답변과 이 사이트가 읽은 인용 페이지). 이미지로 된 표시와 읽지 못한 페이지는 세지 않으므로 '최소'가 붙은 수는 최소값입니다.

- 인용이 있는 AI 답변 488개 중 최소 85개(17.4%)가 협찬·제휴 표시가 있는 페이지를 하나 이상 인용했습니다. 12월 13일 에디션은 484개 중 최소 83개였습니다.
- 카테고리별로는 매트리스가 48개 중 최소 25개로 가장 높고, 외식 프랜차이즈가 42개 중 최소 1개로 가장 낮습니다.
- 답변 문장이 인용 페이지 문장과 거의 같은 쌍은 최소 125쌍이고, 그중 최소 8쌍(질문 4개)은 표시가 있는 페이지의 문장입니다.
- 12월 13일 에디션과 비교하면 질문 86개 중 54개에서 표시 페이지나 그 페이지를 인용한 답변이 바뀌었고, 새로 인용된 표시 페이지는 최소 87곳입니다.

## 다시 찾아올 이유

- '이 질문 지켜보기'는 이 기기(localStorage)에만 저장하고 어디로도 보내지 않습니다. 다음에 첫 화면을 열면 지켜보는 질문이 위로 올라오고, 새 에디션에서 수가 바뀌었으면 '바뀌었어요'가 붙습니다. `/about#device`에서 지웁니다([e2e](tests/e2e/landing.spec.ts#L726-L761)).
- `/changes/`는 표시 페이지가 늘거나 준 질문을 두 에디션의 수와 함께 나열하고, `/rss.xml`은 에디션마다, 바뀐 질문마다 한 항목을 냅니다.

## 무엇을 보여 주나

화면의 숫자는 GenRank.com 답변과 인용 페이지를 바탕으로 이 사이트가 계산한 값이며 GenRank 점수가 아닙니다.

1. 성분표: 질문마다 인용 페이지 하나를 맞는 첫 줄 하나에 넣습니다. 협찬·제휴 표시가 있음 / 추천된 브랜드 쪽 페이지(이름 일치) / 제휴 링크만 있음 / 글자로 된 표시를 찾지 못함 / 열리지 않음 / 확인하지 않음(이유와 함께). 오래된 글과 거의 같은 문장 쌍은 따로 셉니다(`src/analysis/label-class.ts`).
2. 브랜드 줄: 답변에 나온 브랜드마다 그 이름이 나온 인용 페이지를 표시 있음, 이 브랜드 쪽, 다른 브랜드 쪽, 표시 못 찾음, 읽지 못함으로 셉니다. 이름이 나온 읽은 페이지가 2곳 이상이고 모두 표시가 있거나 그 브랜드 쪽(표시 1곳 이상)인 브랜드 줄은 1,487줄 중 7줄이고, 이 줄에는 표시가 그 브랜드의 협찬이라는 뜻은 아니라는 말을 붙입니다(`src/analysis/brand-support.ts`).
3. 내 확인 기록: 위에 적은 '표시 봤어요', '표시 못 봤어요' 기록입니다. 누른 버튼을 다시 누르면 지워지고, 접힌 나머지 페이지에서 누른 것은 따로 세며, 이 기기(localStorage)에만 저장하고 어디로도 보내지 않습니다([`src/components/page-seen.ts`](src/components/page-seen.ts), [e2e](tests/e2e/question-page.spec.ts#L491-L731)).
4. 거의 같은 문장: 답변 문장이 표시가 있는 페이지의 문장과 거의 같으면 두 문장을 나란히 놓고 그 페이지의 표시 문구와 유사도를 함께 보여 줍니다. 에디션의 이런 쌍은 `/copied/` 한 화면에 유사도 순으로 모읍니다(`src/pages/copied.astro`). AI 서비스별 쌍 수는 측정한 그대로 적고 순위를 매기지 않습니다.
5. 협찬 빼고 보기: 그런 문장과, 인용한 페이지가 모두 표시가 있는 답변에 줄을 긋고(지우지 않음), 같은 버튼이 인용 페이지 목록에서 표시 페이지를 접으며, 무엇이 가려지는지(문장, 답변, 페이지 수)를 먼저 알려 줍니다.
6. 표시 낱말: 표시가 있는 페이지를 인용한 답변마다 답변 글에 협찬·광고·제휴 같은 말이 있는지를 질문 화면의 답변 머리에 한 줄로 적고(`src/components/AnswerBlock.astro`), 질문 화면 밖에서도 셉니다. 첫 화면에서는 줄 그은 문장의 답변 이름 옆에 '협찬·광고·제휴 같은 말 없음'을 붙이고, 이번 에디션에서 찾은 것 줄에 카테고리 수(매트리스: 표시 페이지를 인용한 답변 25개 중 최소 20개)를 이어 씁니다(`src/components/landing-finding.ts`). `/about#answer-words`는 낱말 목록과 AI 서비스별 수(네이버 AI 브리핑 20개 중 최소 17개, Claude 15개 중 최소 6개 등)를 보여 주고, 첫 화면 설명과 공유 그림도 전체 수(85개 중 최소 60개)를 씁니다(`src/og/page-meta.ts`). 낱말을 글자로 찾을 뿐이라 답변의 뜻은 판단하지 않습니다(`src/components/answer-words.ts`).
7. 8주 기록: 질문 화면의 인용 페이지 목록에서 표시가 있는 페이지마다 최근 8주 중 같은 질문의 답변이 그 페이지를 인용한 주를 여덟 칸으로 채우고 '8주 중 N주 인용 · 답변 M개'를 적습니다. 예를 들어 '스프링 매트리스 좋은 브랜드 추천해 줘'에서 Claude는 표시가 있는 reviewpro.co.kr 페이지를 8주 모두 인용했습니다(`src/components/cited-weeks-view.ts`). 카테고리 화면에는 가장 많은 주에 인용된 표시 페이지 한 줄을 둡니다.
8. 같은 브랜드를 8주 내내 먼저 말한 AI: 질문 86개 중 37개에서 한 AI 서비스가 8주 내내 같은 브랜드를 먼저 말했고, 질문 화면은 그 서비스가 8주 동안 인용한 페이지 수(주소 기준)와 두 주 이상, 네 주 이상 인용한 페이지 수(최소)를 적습니다. 예: '모션베드 괜찮은 브랜드 추천해 줘'에서 구글 AI 개요는 템퍼를 8주 내내 먼저 말했고, 페이지 58곳(주소 기준)을 인용했으며 두 주 이상 인용한 곳은 최소 10곳입니다(`src/components/steady-view.ts`).
9. 함께 인용: 같은 질문에서 AI 두 곳 이상이 함께 인용한 페이지를 셉니다. 질문 86개에서 각각 센 인용 페이지 2,463곳 중 최소 107곳입니다(`src/analysis/agreement.ts`). 0곳은 손으로 확인한 질문에서만 0곳으로 쓰고(`src/components/data/shared-zero-checks.json`), 그 밖에는 '찾지 못했어요'로 씁니다.
10. GenRank.com을 인용한 답변: `/genrank-cited/`가 에디션별 수(11월 1일 0개에서 12월 20일 33개), 그중 GenRank.com 페이지가 첫 번째 인용인 답변(33개 중 26개), AI 서비스 여섯 곳을 합한 수(출처를 단 답변 488개 중 36개, 질문 86개 중 34개), GenRank.com을 이름으로 말한 답변 문장 4개를 보여 줍니다. 질문 화면의 답변과 카테고리 화면에도 한 줄씩 붙이고, 협찬 표시 수와 섞지 않습니다(`src/components/genrank-cited-view.ts`).

## 화면 캡처

실제 데이터(2026년 12월 20일 에디션) 빌드를 headless Chromium에서 찍었습니다. 휴대폰은 너비 390px(배율 2), 한 장만 320px입니다.

| 화면 | 휴대폰에서 정한 것 |
|---|---|
| <img src=".github/readme/phone-landing.png" alt="첫 화면 390px, 위에서부터: 머리띠와 메뉴 셋, 세 줄 제목 'AI가 추천한 두 브랜드, 협찬·제휴 표시가 있는 글과 자기 페이지를 빼면 남는 인용 페이지를 보세요', 누가 언제 쓰는지 두 줄, '무엇을 결제하려고 하나요?'와 한 줄의 칩 다섯 개(매트리스 고름), 질문 '가성비 좋은 매트리스는?', '인용 페이지 41곳 중 최소 11곳에 표시'와 blog.naver.com의 표시 문구, 남는 인용 페이지 '씰리 (Sealy) 2곳'과 '여백 에센셜 매트리스 0곳', 줄 그은 Claude 답변 문장과 news.jkn.co.kr의 표시 문구, '스프링 매트리스 질문에서는 AI 다섯 곳이 에이스침대를 말했지만, 두 곳 이상이 함께 인용한 페이지는 0곳이에요.', 출처와 에디션 줄, '결제 전에 할 일 5가지'와 '이 질문 지켜보기'" width="240"> | 칩마다 표시가 있는 인용 페이지가 하나 이상인 질문을 고르고, 표시 페이지와 거의 같은 답변 문장이 있는 질문을 먼저 골라 그 문장을 줄 그어 할 일 버튼 위에 둡니다. 출처와 에디션 줄은 모든 너비에서 할 일 버튼 바로 위입니다. 0곳은 손으로 확인한 질문에서만 0곳으로 쓰고, 그 밖에는 '찾지 못했어요'로 씁니다. |
| <img src=".github/readme/phone-landing-switch.png" alt="'협찬 빼고 보기'를 켠 뒤 390px, '가성비 좋은 매트리스는?': 제목 '이 질문의 답변 문장 최소 2개가 협찬·제휴 표시가 있는 페이지의 문장과 거의 같아요', 매트리스 답변 전체에서는 최소 6개라는 줄, 켰다는 상태 줄과 '답변에서 보기', 왼쪽 칸에 줄 그은 Claude 답변 문장(이 답변이 인용한 페이지 6곳 중 최소 5곳에 표시), 오른쪽 칸에 news.jkn.co.kr의 거의 같은 문장과 쿠팡 파트너스 표시 문구, 유사도 0.60, 출처 줄" width="240"> | 두 문장을 좌우로 나란히 두고 340px보다 좁을 때만 위아래로 놓습니다. 켜고 끌 때 문장 자리가 움직이지 않고, 줄 그은 문장도 읽을 수 있습니다. |
| <img src=".github/readme/phone-brands.png" alt="모션베드 질문의 브랜드 줄 390px: 브랜드 칩 '템퍼 AI 4곳이 말함'과 '일룸 AI 3곳이 말함', 템퍼 줄 '이름이 나온 읽은 인용 페이지 최소 6곳 · 협찬·제휴 표시 있음 최소 1 · 이 브랜드 쪽 2 · 글자로 된 표시를 못 찾은 곳 3'과 '읽지 못해 세지 못한 페이지 3곳 (위 6곳과 따로)', 못 찾은 페이지 셋의 제목 링크와 페이지마다 '표시 봤어요', '표시 못 봤어요' 버튼, '내 확인 · 먼저 볼 3곳 중 0곳 확인', 같은 형식의 일룸 줄(못 찾은 곳 2, '먼저 볼 2곳 중 0곳 확인'), 출처 줄" width="240"> | 고르기 전에는 AI 서비스가 가장 많이 말한 두 브랜드가 첫 HTML에 펼쳐져 있고, 표시를 못 찾은 페이지를 제목 링크로 셋까지 펼칩니다. 어느 브랜드가 낫다는 말은 하지 않습니다. 고른 브랜드는 주소(`#b=`)에 담깁니다. |
| <img src=".github/readme/phone-check-record.png" alt="버튼 하나를 누른 뒤 390px, 스프링 매트리스 질문의 에이스침대 줄: '이름이 나온 읽은 인용 페이지 최소 10곳 · 협찬·제휴 표시 있음 최소 1 · 이 브랜드 쪽 1 · 글자로 된 표시를 못 찾은 곳 8', 못 찾은 페이지 셋 가운데 첫 페이지의 '표시 봤어요'만 눌려 어둡게 칠해지고 체크 표시가 붙음, 접힌 '나머지 5곳 펼치기', 그 아래 다시 센 줄 '내 확인 · 먼저 볼 3곳 중 1곳 확인 · 표시 본 곳 1곳 · 못 본 곳 0곳'" width="240"> | 누른 버튼은 어둡게 칠하고 체크 표시를 붙이며, 같은 브랜드 줄 끝의 '먼저 볼 N곳 중 M곳 확인'을 바로 다시 셉니다. 먼저 볼 곳을 모두 누르면 '먼저 볼 N곳 확인 끝'이 되고, 접힌 페이지에서 누른 것은 따로 셉니다. 누른 것은 이 기기에만 남습니다. |
| <img src=".github/readme/phone-question-top.png" alt="질문 화면 위쪽 390px: 두 줄 경로, 제목 '가성비 좋은 밀키트 서비스는?', '음식 배달 및 밀키트 질문'과 '2026년 12월 20일 에디션', 출처 줄 'AI 답변 6개 · 인용 35번, 페이지 34곳', 원 질문 링크, '12월 13일 → 12월 20일 에디션 · 표시 페이지 최소 5곳 → 최소 4곳'과 더 보기, 화면 너비 버튼 '결제 전에 할 일 4가지', 지켜보기, 링크 복사, 라벨 이미지 저장, 협찬 성분표 시작(협찬·제휴 표시가 있음 최소 4곳 12%, 추천된 브랜드 쪽 페이지 최소 4곳 12%)" width="240"> | 질문, 바뀐 줄, 할 일 버튼을 성분표보다 위에 둡니다. 할 일 버튼만 화면 너비로 채워 다음 행동이 하나로 보입니다. 바뀐 줄은 휴대폰에서 한 줄 요약과 '더 보기'로 접고 960px부터 펼칩니다. |
| <img src=".github/readme/phone-question-steps.png" alt="'결제 전에 할 일' 390px, 밀키트 질문: 1 표시를 못 찾은 페이지부터 열어 보고 돌아와 '표시 봤어요'나 '표시 못 봤어요'를 눌러 두라는 문장과 브랜드 둘(프레시지 못 찾은 곳 3, 쿠팡 로켓프레시 못 찾은 곳 1)의 '이 브랜드의 못 찾은 곳만 출처 목록에 남기기' 버튼, 2 '협찬 빼고 보기' 버튼과 상태 줄(답변 1개 전체와 다른 답변의 문장 1개에 줄, 인용 페이지 4곳 접힘), 3 표시가 있는 페이지 sakamaka.kr와 거의 같은 문장(유사도 0.71)과 쿠팡 파트너스 표시 문구, 4 질문 글자 복사, 표시를 찾지 못한 출처만 모아 보기, 다시 묻기 링크 넷" width="240"> | 단계는 이 질문의 결과로 만들고, 1단계 문장과 상태 줄은 이 질문에서 실제로 바뀌는 것만 셉니다. 단계 안 버튼은 높이 44px입니다. |
| <img src=".github/readme/phone320-landing.png" alt="첫 화면 320px: 메뉴 둘, 네 줄 제목, 두 줄 설명, 한 줄의 칩 다섯 개, 질문 '가성비 좋은 매트리스는?', 두 줄 '인용 페이지 41곳 중 최소 11곳에 표시', blog.naver.com의 표시 문구, 남는 인용 페이지 둘(두 번째는 두 줄), 두 줄로 줄인 줄 그은 Claude 답변 문장과 그 아래 두 줄, 출처 줄 '출처: GenRank.com · 2026년 12월 20일 에디션 · 수치는 자체 계산'" width="240"> | 칩 다섯 개는 320px까지 한 줄이고, 메뉴의 '계산 방법'은 바닥글로 옮깁니다. 가로 스크롤은 없습니다. |

화면 상태 (390px):

| 상태 | e2e 검사 | 캡처 |
|---|---|---|
| 불러오는 중, 느림 | `tests/e2e/landing.spec.ts` "loading, then slow after three seconds, then results" | <img src=".github/readme/state-loading.png" alt="검색칸에 '매트리스', 그 아래 막대 셋과 '질문 목록을 불러오고 있어요.'" width="160"> <img src=".github/readme/state-slow.png" alt="검색칸에 '매트리스', 막대 셋과 '오래 걸리고 있어요. 아래 질문 목록에서 바로 고를 수 있어요.', 그 아래 '질문 목록으로 가기' 링크" width="160"> |
| 결과 없음 | `tests/e2e/landing.spec.ts` "empty for a word no question holds" | <img src=".github/readme/state-empty.png" alt="검색칸에 '없는낱말쀍', 그 낱말이 들어간 질문은 이번 에디션에 없다는 문장과 '질문 목록으로 가기' 링크" width="160"> |
| 불러오지 못함 | `tests/e2e/landing.spec.ts` "failed with a retry that recovers" | <img src=".github/readme/state-failed.png" alt="검색칸에 '매트리스', '질문 목록을 불러오지 못했어요. 아래 질문 목록은 그대로 쓸 수 있어요.'와 '다시 시도' 버튼" width="160"> |
| 스크립트 꺼짐 | `tests/e2e/landing.spec.ts` "with scripts off every state stays hidden and the no-script line shows" | <img src=".github/readme/state-noscript.png" alt="스크립트를 끈 첫 화면: 검색칸 '질문 86개에서 찾기 · 예: 토퍼'와 '스크립트가 꺼져 있어 검색을 쓸 수 없어요. 아래 질문 목록에서 골라 주세요.'" width="160"> |
| 에디션이 오래됨 | `tests/e2e/screen-states.spec.ts` "an edition past the stale threshold shows the band with the last good edition" | <img src=".github/readme/state-stale.png" alt="머리띠 아래 띠 '새 에디션 수집이 늦어지거나 실패했어요. 마지막으로 성공한 12월 20일 에디션(13일 전)을 보여 주고 있어요.', 그 아래 첫 화면 제목과 칩 다섯 개 (브라우저 시계를 2027년 1월 2일로 맞춰 찍음)" width="160"> |
| 같은 문장 없음 | `tests/e2e/screen-states.spec.ts` "a landing result without a pair on a disclosed page says so and lists its pages" | <img src=".github/readme/state-nopair.png" alt="학습지 칩의 결과 390px: 질문 '유아 학습지 추천해 줘', '인용 페이지 35곳 중 최소 7곳에 표시', 남는 인용 페이지 '빨간펜'(읽은 곳엔 이름 없음 · 못 읽은 곳 1)과 '웅진씽크빅 2곳', 출처 줄, '결제 전에 할 일 3가지'와 지켜보기, 제목 '이 질문의 답변에는 협찬·제휴 표시가 있는 페이지와 거의 같은 문장이 없어요', '대신 답변이 인용한 페이지 35곳 중 최소 7곳에 협찬·제휴 표시가 있어요', 블로그 두 곳의 제목과 원고료 제공 표시 문구, 질문 페이지에서 인용 페이지 7곳을 접는다는 줄, AI 서비스 여섯 곳의 함께 인용 그림(두 곳 이상이 함께 인용한 페이지는 찾지 못함)" width="160"> |
| 읽지 못한 페이지 | `tests/e2e/screen-states.spec.ts` "a question label counts the pages it could not read on their own rows" | <img src=".github/readme/state-notread.png" alt="가성비 좋은 밀키트 서비스는? 질문의 협찬 성분표, 인용 페이지 34곳: 표시 있음 최소 4곳 12%, 추천된 브랜드 쪽 최소 4곳 12%, 제휴 링크만 최소 1곳 3%, 글자로 된 표시를 찾지 못함 10곳 29%, 열리지 않음 6곳 18%, 확인하지 않음 9곳 26%(사이트가 수집을 막음 9곳), 오래된 글 최소 1곳 3%, 거의 같은 문장 최소 1쌍. 아래에 읽지 못한 페이지는 세지 않는다는 설명" width="160"> |

넓은 화면(1440px, GenRank.com 인용 화면만 1280px, 배율 1). 960px부터 성분표를 오른쪽에 둔 두 칸입니다.

<img src=".github/readme/desktop-landing.png" alt="첫 화면 1440px: 왼쪽에 제목, 칩 다섯 개, 질문 '가성비 좋은 매트리스는?', 남는 인용 페이지 둘, 줄 그은 Claude 답변 문장과 그 페이지의 표시 문구, 스프링 매트리스 질문의 함께 인용 0곳 문장, 출처와 에디션 줄, '결제 전에 할 일 5가지'와 '이 질문 지켜보기'. 오른쪽 칸에 같은 질문의 협찬 성분표(인용 페이지 41곳, 표시 있음 최소 11곳 27%, 글자로 된 표시를 찾지 못함 14곳 34%, 확인하지 않음 11곳 27%)" width="720">

<img src=".github/readme/desktop-question.png" alt="질문 화면 1440px: 왼쪽에 '가성비 좋은 밀키트 서비스는?' 제목, 출처 줄과 원 질문, 펼친 바뀐 줄 넷(표시 페이지 최소 5곳에서 최소 4곳, 표시 페이지를 인용한 답변 6개 중 최소 2개에서 최소 3개, 거의 같은 문장 0쌍에서 최소 1쌍, 읽지 못한 페이지 19곳에서 15곳), 버튼 넷, '결제 전에 할 일'과 '내 확인 기록 · 아직 누른 곳이 없어요 · 이 기기에만 저장', 브랜드 칩 둘. 오른쪽에 고정된 협찬 성분표(인용 페이지 34곳)" width="720">

<img src=".github/readme/desktop-genrank-cited.png" alt="/genrank-cited/ 1280px 위쪽: 제목 'GenRank.com 페이지를 인용한 답변', 12월 20일 네이버 AI 브리핑의 출처를 단 답변 86개 중 33개(11월 1일 0개), 에디션별 수 0, 0, 2, 12, 12, 27, 31, 33개, 33개 중 26개는 첫 번째 인용, AI 서비스 여섯 곳 합계 488개 중 36개와 질문 86개 중 34개, 네이버 AI탭 71개 중 3개, '답변 문장 4개'와 문장마다 질문 링크, '질문 34개' 목록 시작" width="640">

## 화면

| 화면 | 경로 | 파일 | 내용 |
|---|---|---|---|
| 첫 화면 | `/` | `src/pages/index.astro` | 결제할 것 칩 다섯 개와 칩마다의 결과, 같은 문장 모아 보기 링크, 질문 찾기, 성분표, 이번 에디션에서 찾은 것, 에디션 전체 수, 지켜보는 질문, 질문 목록 |
| 질문 | `/q/{질문}/` | `src/pages/q/[slug].astro` | 바뀐 줄, 성분표, 결제 전에 할 일, 브랜드 줄, 함께 인용, 8주 내내 먼저 말한 AI, 답변 문장과 표시 낱말 줄, 거의 같은 문장 쌍, 인용 페이지와 8주 기록, 지켜보기, 링크 복사, 라벨 이미지 저장 |
| 카테고리 | `/c/{카테고리}/` | `src/pages/c/[categoryKey].astro` | 블로그·커뮤니티 인용 페이지 중 표시가 있는 비율, 가장 많은 주에 인용된 표시 페이지, GenRank.com 인용 한 줄, 질문 목록 |
| 브랜드 | `/b/{브랜드}/{카테고리}/` | `src/pages/b/[entityId]/[categoryKey]/index.astro` | 그 브랜드가 답변에 나온 질문들과 각 질문의 성분표 수 |
| 같은 문장 | `/copied/` | `src/pages/copied.astro` | 표시가 있는 페이지와 거의 같은 답변 문장 쌍 전체, 유사도 순 |
| GenRank.com 인용 | `/genrank-cited/` | `src/pages/genrank-cited.astro` | GenRank.com 페이지를 인용한 답변 수, 에디션별 수, 이름을 말한 문장 |
| 바뀐 질문 | `/changes/` | `src/pages/changes/index.astro` | 지난 에디션과 수가 달라진 질문, 바뀐 폭이 큰 순서 |
| 피드 | `/rss.xml` | `src/pages/rss.xml.ts` | 에디션과 바뀐 질문 |
| 계산 방법 | `/about` | `src/pages/about.astro` | 성분표의 줄, 표시 규칙과 예시, 거의 같은 문장 찾기, 표시 낱말 목록, 8주 기록 읽는 법, 손으로 확인한 결과, 이 기기에 남기는 것, 고칠 곳 알려 주기 |
| 데이터 상태 | `/status` | `src/pages/status.astro` | 에디션 상태, 요청 기록(429, 503, 오래된 응답 수), 읽지 못한 페이지 수와 이유 |

경로 예시: https://binkan-note.pages.dev/q/home-mattresses-best-motion-bed/, https://binkan-note.pages.dev/c/products-home-mattresses/

## 주간 갱신

`.github/workflows/refresh.yml`이 월요일부터 토요일까지 매일 05:10(KST)에 돕니다. 예약 실행은 저장소 변수 `REFRESH_ENABLED`가 켜져 있을 때만, 수동 실행은 언제나 됩니다.

1. 수집(`npm run prefetch`): `/runs`로 새로 끝난 에디션을 보고, 남은 할당량에서 10%를 남긴 범위 안에서 필요한 요청만 계획합니다(`src/pipeline/plan.ts`). 오래된 캐시 응답(`X-GenRank-Stale`)으로는 그 주를 닫지 않습니다.
2. 닫힌 주: 필요한 응답(에디션, AI 이름, 카테고리 목록, 모든 질문의 답변)이 다 저장되어야 닫힙니다(`raw/{주}/bundle.json`의 sealed). 닫힌 주는 다시 요청하지 않고, 화면은 가장 최근의 닫힌 주만 씁니다. 저장은 공개하지 않는 `data` 브랜치(`raw/`, `ledger.jsonl`, `manifest.json`, `pageaudit/`, `derived/`)에 합니다.
3. 인용 페이지 읽기(`npm run pageaudit`): 저장소 변수 `PAGECHECK_ENABLED`가 켜져 있을 때 돌고, 끊겨도 다음 실행에서 이어 읽습니다. 12월 13일과 20일 에디션은 같은 명령을 별도 서버에서 돌렸습니다.
4. 배포: 'Decide whether to publish' 단계는 예약 실행이면 `raw/`가 바뀌었을 때만 배포 쪽 단계를 켭니다. 다시 계산(`npm run derive`, API 호출 없음), `astro build`, 실제 데이터 e2e(`--grep @data-smoke`), 키 모양 문자열 검사를 통과하면 Cloudflare Pages에 올리고, 그 뒤에만 `derived/`를 `data` 브랜치에 올립니다.
5. 실패: 수집과 인용 페이지 읽기는 실패해도 받은 것을 올리고, 계산, 빌드, 검사 중 하나가 실패하면 배포하지 않아 이전 사이트가 남습니다. `prefetchExitCode`가 실패를 정하면 마지막 단계 'Fail when prefetch needs attention'이 작업을 실패로 끝냅니다.

실제 데이터(저장소에 올리지 않는 `.env`에 `GENRANK_API_KEY`와 `SITE_URL`, 페이지 읽기의 user agent에 적는 주소):

```sh
set -a; . ./.env; set +a
npm run prefetch -- --data-dir ./data   # API 할당량을 씀
npm run pageaudit -- --data-dir ./data  # 인용 페이지 읽기
npm run derive -- --data-dir ./data     # 화면용 JSON, API 호출 없음
DATA_DIR=./data npm run build
```

## 두 번째 데이터: 인용 페이지 읽기

협찬·제휴 표시와 거의 같은 문장은 이 사이트가 답변에 인용된 페이지를 직접 열어 읽은 결과에서 나옵니다(`src/pipeline/pageaudit.ts`, 규칙은 `src/analysis/audit/`).

- 에디션마다 인용된 주소를 한 번씩 엽니다. robots.txt를 따르고, 한 사이트에 한 번에 한 요청, 요청 사이 3초, 10초 제한, 2MB 상한, HTML만 읽습니다. 네이버 카페, 인스타그램, GenRank.com 페이지는 열지 않습니다.
- 페이지 글은 저장하지 않고, 찾은 표시의 종류와 그 줄 하나(최대 120자, 전화번호와 이메일은 가림), 페이지 글에 이름이 나온 브랜드, 거의 같은 문장 쌍(한 답변과 한 페이지 사이에 최대 3쌍)만 남깁니다.
- 표시 규칙: 쿠팡 파트너스, 네이버 쇼핑·여행 커넥트, 체험단, 원고료, 수수료, 협찬, 업체 제공 같은 한국어 문구와 리뷰 플랫폼 배너를, 글 자체에 대한 말이거나 글의 처음이나 끝에 있을 때만 셉니다. 언론사 바닥글의 '원고료로 응원하기'는 뺍니다. 규칙과 예시는 `/about#rules`에 있습니다.
- 거의 같은 문장: 문장으로 나눠 공백을 뺀 글자 3개 묶음의 자카드 유사도가 0.5 이상인 쌍만, 그 답변이 인용한 페이지하고만 비교합니다. 누가 누구를 따라 썼는지는 말하지 않습니다.
- 정밀도 규칙: 같은 글을 가리키는 두 주소(유튜브 시작 시각만 다른 주소, 언어 경로만 다른 주소, 한 사이트에서 제목과 읽은 글이 같은 주소)는 한 페이지로 세고, 화면에는 답변이 인용한 주소를 그대로 둡니다(`src/analysis/audit/page-identity.ts`). 사이트 전체 바닥글의 쿠팡 파트너스 문구(아정당)와 글과 상관없는 쿠팡 배너에만 붙은 문구(틸노트의 한 작성자)는 그 페이지의 표시로 세지 않습니다(질문별 인용 페이지 목록에서 8줄, 배너의 제휴 링크는 '제휴 링크만 있음'으로 남음, `src/analysis/audit/disclosure-scope.ts`).
- 손으로 확인한 결과: 처음 규칙으로 표시를 찾은 페이지 30개 중 28개가 실제 표시였고(틀린 2개는 지금 규칙이 뺌), 찾지 못한 30개 중 4개에는 표시가 있었습니다(3개는 이미지). 12월 20일 에디션에서 표시를 찾은 페이지 40개를 따로 열어 보니 39개가 실제 표시였고, 그중 3개는 글과 상관없는 쿠팡 광고 배너에 대한 표시였습니다. 이 결과로 위 정밀도 규칙을 더했습니다. 한 번 뽑은 표본의 결과라 에디션 전체의 백분율로 적지 않습니다.

## 한계

- 표시가 있는 페이지 수는 최소입니다. 이미지로만 넣은 표시, 열리지 않은 페이지, 한국어가 아닌 페이지는 세지 못하고, 표기가 다른 브랜드 이름은 놓칠 수 있습니다.
- 표시가 있다는 것은 글쓴이가 협찬이나 제휴를 밝혔다는 뜻일 뿐, 글이 틀렸다거나 답변에 나온 브랜드의 협찬이라는 뜻이 아닙니다. 표시를 찾지 못한 페이지도 깨끗하다고 하지 않습니다.
- 표시 낱말은 글자로만 찾습니다. '제휴 카드'처럼 다른 뜻으로 쓰인 낱말도 들어간 것으로 세고, 그래서 '낱말이 없는 답변' 수는 실제보다 적을 수 있습니다.
- 8주 기록의 페이지는 주소로 셉니다. 한 페이지가 여러 주소로 인용되면 따로 잡혀 전체 수는 많아지고 여러 주 인용한 수는 적어질 수 있습니다. 협찬·제휴 표시는 최근 두 에디션에서만 페이지를 읽어 확인했습니다.
- 답변에 이름이 나온 순서나 횟수는 품질을 뜻하지 않습니다. 다시 묻기로 연 답변은 측정한 답변과 다를 수 있습니다. 이어서 비교해도 되는 방법론 버전은 `src/analysis/continuity.ts`에 있습니다.

## 검증

- 단위 테스트(`tests/unit`, `tests/client`, `tests/pipeline`, `tests/contracts`): 표시 규칙, 유사도 기준, 성분표 줄, 가리는 수, 표시 낱말, 8주 기록, 같은 글 주소 묶기, 지난 에디션 비교, robots.txt, 429·503·할당량·오래된 응답 처리.
- e2e(`tests/e2e`, headless Chromium): 모든 경로의 출처 표시와 에디션 날짜, 위 화면 상태, 320·360·390px 가로 넘침, 따로 선 버튼과 링크의 44px(`tests/e2e/tap-targets.spec.ts`), 화면을 열 때 밖으로 나가는 요청이 없는지.
- 화면 코드가 API 클라이언트(`src/genrank`)를 불러오면 린트가 실패합니다(`eslint.config.js`). CI(`.github/workflows/ci.yml`)는 키 없이 샘플 데이터로 검사합니다.

## 저장소 구성

| 폴더 | 내용 |
|---|---|
| `.github/` | CI(샘플 데이터 모드)와 주간 갱신 워크플로, 이 문서의 화면 캡처(`.github/readme/`) |
| `config/` | 다루는 12개 카테고리와 페이지 읽기 기준 |
| `fixtures/` | 잘라 낸 실제 응답 몇 개와 경계 사례용 합성 데이터 |
| `public/` | 정적 파일 |
| `scripts/` | `prefetch`, `pageaudit`, `derive` 실행 파일, 범위를 정할 때 한 번 쓴 API 조사 도구 `probe` |
| `src/contracts/` | 원본, 페이지 읽기 기록, 화면용 데이터의 타입과 Zod 검증 |
| `src/genrank/` | API 클라이언트, 요청 간격, 할당량 기록 |
| `src/analysis/` | 표시 규칙, 문장 나누기와 유사도, 성분표, 브랜드 줄, 8주 기록 계산 (입출력 없는 순수 함수) |
| `src/pipeline/` | 요청 계획, 원본 저장, 인용 페이지 읽기 |
| `src/og/` | 페이지별 공유 그림과 설명 |
| `src/pages/`, `src/components/`, `src/layouts/`, `src/styles/` | Astro 사이트 |
| `tests/` | Vitest 단위 테스트와 Playwright e2e |

조사 도구 `scripts/probe.ts`는 위 경로 외에 `/categories`, `/categories/{key}`, `/categories/{key}/matrix`, `/categories/{key}/citations`, `/sources`, `/methodology`, `/entities/search`도 읽었고, 수집과 화면 계산에는 쓰지 않습니다.

## AI 도구 사용

- 도구: Claude Code (모델 Claude Opus 5.5, Claude Fable 5.2), 브라우저 에이전트 Aside.
- 쓴 곳: 작업 계획과 분담, 코드와 테스트 작성, 화면 문구와 이 문서 작성, 화면 시안, 설계 검토와 코드 검토, 검토를 통과한 변경의 병합과 배포.
- 사람이 한 일: 제작자가 범위, 제품 방향, 데이터 사용 규칙을 정하고, 화면 시안과 배포된 사이트를 보고 방향을 고쳤습니다. 대회 제출은 제작자 계정으로 합니다.
- Aside는 제작자의 결정을 작업 쪽에 전달하고, 배포된 사이트를 브라우저로 확인하고, 제작자 계정의 제출 양식 입력을 돕습니다.
- 빌드와 화면에는 AI 모델을 부르는 단계가 없습니다. 협찬·제휴 표시, 거의 같은 문장, 표시 낱말은 정해진 규칙으로 찾습니다(`src/analysis/audit/`, `src/analysis/answer-sentences.ts`, `src/analysis/answer-disclosure.ts`).

## 데이터와 라이선스

- 출처: GenRank.com. 데이터 블록마다 출처 줄을, 모든 화면의 바닥글에 출처와 에디션을 적습니다. 이 사이트는 GenRank.com과 제휴하거나 보증받은 서비스가 아닙니다.
- 고른 12개 카테고리만 다룹니다. 답변 문장은 질문 화면, `/copied/`, `/genrank-cited/`의 HTML에만 최신 에디션의 것만 보여 주고, 공유 그림과 배포된 JSON에는 넣지 않으며, 원자료 내려받기는 없습니다.
- 페이지 주인은 공개 저장소의 GitHub 이슈로 고칠 곳을 알릴 수 있습니다. 저장소 안의 실제 데이터는 테스트용으로 잘라 낸 작은 응답뿐입니다.
- 코드 라이선스: MIT (`LICENSE`). GenRank.com 데이터는 GenRank.com의 것이며 이 라이선스에 포함되지 않습니다.
