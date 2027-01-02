# 협찬 성분표

2026년 12월 27일 에디션에서 '패키지 여행에 가장 좋은 여행사는?'에 Claude가 쓴 문장 "전국적인 네트워크와 다양한 패키지여행 상품을 보유하고 있어 선택의 폭이 넓습니다."는 답변이 인용한 goodinfo.leedolife.com 글에도 똑같이 있고, 그 글에는 "이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다."라는 표시가 있습니다. 이처럼 거의 같은 문장 쌍은 질문 8개에서 최소 13쌍이고 모두 Claude 답변입니다(유사도는 자체 계산, 출처: GenRank.com).

협찬 성분표는 AI가 추천한 브랜드로 결제하기 직전에, 답변이 인용한 글의 협찬·제휴 표시와 이런 문장 쌍을 보여 주고 글을 열어 표시를 직접 찾게 하는 정적 사이트입니다. 첫 화면은 이런 쌍으로 시작하고, 그 아래 성분표와 '표시 직접 찾아보기'가 바로 보입니다. GenRank.com API v2로 받아 둔 질문 93개의 답변과 직접 읽은 인용 페이지로 빌드하고, 화면은 API를 부르지 않습니다.

[binkan-note.pages.dev](https://binkan-note.pages.dev) · [저장소](https://github.com/byeolki/binkan-note-public)

이 사이트에서만 보이는 것(2026년 12월 27일 에디션, 자체 계산, 출처: GenRank.com):

1. 한 글에 다 있는 목록: 브랜드를 4곳 이상 꼽은 답변 407개 중 최소 71개는 꼽은 이름이 인용한 글 한 편에 다 있습니다. '고등학생 인강 사이트 어디가 좋아?'에 네이버 AI탭이 꼽은 4곳은 '고등 인강 추천 & 사이트 비교 총정리! 메가스터디·대성마이맥·이투스·EBSi 선택법' 한 편에 다 나옵니다(`/one-list/`).
2. 자기 사이트 인용: '허리가 안 좋은 사람에게 좋은 매트리스 브랜드는?'에 8주간 삼분의일 (3boon1)이 나온 답변 19개는 모두 삼분의일 (3boon1) 사이트를 인용했고, 인용 안 한 28개엔 없었습니다.
3. 추천이 시작된 주: 8주 모두 답한 AI 서비스별로 센 이름 2,716개 중 629개는 8주 안에 처음 꼽혔고, 그중 최소 201개는 이름이 나온 글도 같은 AI가 그 주에 처음 인용했습니다.
4. GenRank.com 인용: 출처를 단 네이버 AI 브리핑 답변 92개 중 47개가 GenRank.com 페이지를 인용했습니다(11월 8일 0개).
5. 표시 낱말 없음: 표시 페이지를 인용한 답변 79개 중 최소 58개에는 협찬·광고·제휴 같은 말이 없었습니다.

## 실행 방법

Node 26(`.nvmrc`). 키 없이 샘플 데이터로 빌드하고 검사합니다.

```sh
npm ci
npm run check     # 포맷, 린트, 타입, 단위 테스트
npm run build     # 샘플 데이터, API 키 필요 없음
npx playwright install chromium-headless-shell
npm run test:e2e  # 만든 dist/를 headless Chromium으로 검사
```

## GenRank API 경로

수집이 `src/genrank/client.ts`로 `https://www.genrank.com/api/v2` 아래 경로 9개를 부릅니다.

```text
/api/v2/runs?weeks=
/api/v2/models
/api/v2/categories/{key}/questions
/api/v2/categories/{key}/rankings?limit=
/api/v2/questions/results?slugs=
/api/v2/questions/{slug}/results?week=
/api/v2/entities/{id}
/api/v2/categories/{key}/history?weeks=&top=
/api/v2/categories/{key}/graph?domains=
```

질문, 브랜드, 카테고리 옆의 '원 질문', '원 브랜드', '원 카테고리'와 출처 줄의 GenRank.com이 해당 페이지를 엽니다. 브랜드 줄([L445-L449](src/components/LandingResult.astro#L445-L449)):

```astro
          {brands.brands.map((brand) => (
            <span class="fact__link">
              {brand.name} <GenrankDeepLink href={brand.genrankUrl} kind="brand" />
            </span>
          ))}
```

## 화면 근거

실제 데이터(12월 27일 에디션, 출처: GenRank.com), 390px. 값은 `src/styles/tokens.css` 토큰입니다.

| ![첫 화면: 거의 같은 문장 쌍, 칩, 성분표, 표시 직접 찾아보기](.github/readme/phone-landing.png) | ![돌아온 뒤 걸린 시간 48초와 찾던 문장](.github/readme/phone-find-returned.png) | ![질문 화면의 성분표 머리와 비율 줄](.github/readme/phone-question-top.png) |
|---|---|---|
| 제목 Pretendard 700 20px, 답변 문장 600 17px, 출처 줄 13px #5e5e5e, 아래 버튼 52px 바탕 #000 | 시간 줄 700 16px #000, 버튼 44px, 테두리 1.5px #000, 모서리 6px | 성분표 제목 Noto Serif KR 900, 질문 700 24px, 바탕 #fff |

### 반응형 서식

휴대폰이 기본이고 끊는 지점은 360px(`22.5em`), 960px(`60em`), 1280px(`80em`) 셋입니다([L25-L28](src/styles/tokens.css#L25-L28)). 360px 미만은 버튼과 칩 글자를 한 단계 줄입니다([L109-L113](src/styles/tokens.css#L109-L113)):

```css
@media (width < 22.5em) {
  :root {
    --step-control: 0.875rem;
  }
}
```

12월 27일 빌드 실측: 320·360·390px 가로 스크롤 없음, 누르는 곳 44px 이상, 첫 화면 CLS 0.0002.

### 페이지마다 다른 제목과 설명

화면마다 `meta()`의 설명과 주소별 공유 그림을 Base.astro에 넘깁니다([L214-L220](src/og/page-meta.ts#L214-L220)):

```ts
  return {
    route,
    description,
    imagePath: ogImagePath(route),
    imageAlt: `${card.title}: ${card.leads.join(' ')}${rows === undefined ? '' : ` (${rows})`}`,
    card,
  };
```

Base.astro의 공유 태그([L85-L87](src/layouts/Base.astro#L85-L87)):

```astro
    <meta property="og:title" content={pageTitle} />
    <meta property="og:description" content={meta.description} />
    <meta property="og:image" content={imageUrl} />
```

### 응답 저장과 다시 읽기

수집은 응답을 `data` 브랜치 `raw/{주}/`에 저장하고 실패는 기록만 합니다([L268-L275](src/pipeline/store-writer.ts#L268-L275)):

```ts
    if (outcome !== 'failed') this.writeEnvelope(file, key, result);
    const record: RawRequestRecord = {
      key,
      file: outcome === 'failed' ? null : file,
      outcome,
      meta: result.meta,
    };
    this.upsertRecord(week, slot, record);
```

갱신은 월~토 05:10(KST) 예약(`REFRESH_ENABLED`가 `'true'`일 때만)과 수동 실행입니다([L8-L11](.github/workflows/refresh.yml#L8-L11)):

```yaml
on:
  schedule:
    - cron: '10 20 * * 0-5'
  workflow_dispatch:
```

새 에디션은 `readRuns`로 확인하고, 예약 실행은 저장본이 바뀔 때만 배포합니다.

### API가 느리거나 실패할 때

화면은 API를 부르지 않습니다. 수집은 요청마다 20초 제한을 두고([L38](src/genrank/client.ts#L38)), 429와 503은 기다렸다 다시 묻고([L416-L427](src/genrank/client.ts#L416-L427)), 답 없음이나 503이 다섯 번 이어지면 멈춥니다([L310-L311](src/pipeline/prefetch.ts#L310-L311)). 그런 주는 닫지 않고 마지막으로 닫힌 에디션을 배포합니다. 에디션이 9일을 넘기면 모든 화면 위 띠가 '새 에디션 수집이 늦어지거나 실패했어요.'로 알립니다([L64-L66](src/components/edition-age.ts#L64-L66)):

```ts
  if (days === null || days <= STALE_AFTER_DAYS) return null;
  if (isFinalEdition(week, finalWeek)) return collectionEndedLine(week);
  return `${COLLECTION_LATE} 마지막으로 성공한 ${monthDay(week)} 에디션(${String(days)}일 전)을 보여 주고 있어요.`;
```

질문 찾기는 3초가 지나면 '오래 걸리고 있어요.', 맞는 질문이 없으면 '낱말이 들어간 질문은 이번 에디션에 없어요.', 8초 초과나 오류면 '질문 목록을 불러오지 못했어요.'와 '다시 시도' 버튼을 띄웁니다([L44-L93](src/components/QuestionSearch.astro#L44-L93)).

### 질문마다 따로 열리는 주소

질문 93개, 카테고리, 브랜드마다 `/q/`, `/c/`, `/b/` 주소가 따로 열립니다([L52-L57](src/pages/q/[slug].astro#L52-L57)):

```ts
export function getStaticPaths() {
  return (getAudit()?.questions ?? []).map((label) => ({
    params: { slug: label.questionSlug },
    props: { label },
  }));
}
```

### 느림, 결과 없음, 실패

질문 찾기는 목록이 3초(`SLOW_AFTER_MS`) 안에 오지 않으면 느림, 8초(`INDEX_TIMEOUT_MS`) 초과, HTTP 오류, 형식 오류면 실패입니다([L124-L129](src/components/search-client.ts#L124-L129), [L130-L141](src/components/search-client.ts#L130-L141)). 실패 블록([L86-L93](src/components/QuestionSearch.astro#L86-L93)):

```astro
    <div data-search-state="failed" hidden>
      <p class="state">질문 목록을 불러오지 못했어요. 아래 질문 목록은 그대로 쓸 수 있어요.</p>
      <p class="state">
        <button class="btn btn--tap" type="button" data-search-retry>
          다시 시도
        </button>
      </p>
    </div>
```

결과 없음 블록은 [L75-L85](src/components/QuestionSearch.astro#L75-L85)입니다. e2e: [불러오는 중과 느림](tests/e2e/landing.spec.ts#L110-L128), [실패와 다시 시도](tests/e2e/landing.spec.ts#L130-L140), [결과 없음](tests/e2e/landing.spec.ts#L142-L149). 캡처는 [화면 상태 캡처](#화면-상태-캡처)에 있습니다.

### 제목과 설명 예

Base.astro는 [`<title>`](src/layouts/Base.astro#L74)와 [description](src/layouts/Base.astro#L79)에 화면마다 받은 제목과 설명을 씁니다. 질문 화면은 제목에 그 질문 문장을 쓰고, [`questionLabelMeta`](src/og/page-meta.ts#L507-L529)가 그 질문의 설명과 공유 그림을 만듭니다. 카테고리(`categoryMeta`), 브랜드(`brandMeta`), `/about`, `/copied/` 같은 다른 화면도 각자의 함수가 있습니다. 질문 화면 설명은 질문 문장과 그 질문의 인용 페이지 수, 표시 수, 거의 같은 문장 쌍 수로 만듭니다([`src/og/page-meta.ts` L490-L497](src/og/page-meta.ts#L490-L497)):

```ts
  const fact = questionRowCounts({
    pagesCited: label.pagesCited,
    disclosed: disclosedPages(label.rows),
    pairs: label.copiedPairs,
  });
  const asked = `${SITE_NAME}: 「${label.questionText}」에 AI ${String(label.answers.length)}곳이 한 답변과 그 답변이 인용한 페이지`;
  const short = `${SITE_NAME}: 「${label.questionText}」`;
  const plain = [`${asked}, ${fact}. ${DERIVED_SUFFIX}`, `${short}, ${fact}. ${DERIVED_SUFFIX}`];
```

실제 빌드 설명(2026년 12월 27일 에디션): `/` "협찬 성분표: AI 답변이 출처로 단 글에서 협찬·제휴 표시를 직접 찾아보고 걸린 시간을 재요. 「50만원 이하 퀸사이즈 매트리스 추천해 줘」 질문의 인용 페이지 36곳 중 최소 7곳에 협찬·제휴 표시가 있어요(자체 계산). 출처: GenRank.com", `/q/affordable-mattresses-ko/` "협찬 성분표: 「가성비 좋은 매트리스는?」에 AI 6곳이 한 답변과 그 답변이 인용한 페이지, 인용 페이지 34곳 · 협찬·제휴 표시 최소 7곳 · 거의 같은 문장 최소 1쌍. 수치는 AI 답변과 인용 페이지로 한 자체 계산이에요." 검사: [단위](tests/unit/og-page-meta.test.ts#L505-L533), [e2e](tests/e2e/share-meta.spec.ts#L193-L295).

### 데이터 옆의 GenRank.com 링크

질문 화면 성분표 머리의 출처 줄은 답변 수와 인용 수 뒤에 '원 질문'을 둡니다(960px보다 좁으면 출처 줄 아래 48px 한 줄, [L55-L57](src/styles/blocks/deep-links.css#L55-L57)). [질문 화면 L143-L152](src/pages/q/[slug].astro#L143-L152):

```astro
              <p class="meta">
                <span class="src__in">
                  <span>출처: GenRank.com</span>
                  <span>AI 답변 {label.answers.length}개</span>
                  <span>{`인용 ${String(citations)}번, 페이지 ${String(label.pagesCited)}곳`}</span>
                  <span class="meta__gr">
                    <GenrankDeepLink href={label.genrankUrl} kind="question" />
                  </span>
                </span>
              </p>
```

링크 글자는 종류마다 하나입니다([`src/components/GenrankDeepLink.astro` L14-L18](src/components/GenrankDeepLink.astro#L14-L18)):

```ts
const TEXT: Readonly<Record<Props['kind'], string>> = {
  question: '원 질문',
  category: '원 카테고리',
  brand: '원 브랜드',
};
```

'원 질문'은 첫 화면 결과의 질문 제목 옆([LandingResult.astro](src/components/LandingResult.astro#L237), 960px보다 좁으면 [숨기고](src/styles/blocks/deep-links.css#L49-L51) 출처 줄의 GenRank.com이 같은 페이지를 엽니다), 질문 찾기 결과와 질문 목록의 줄마다, `/copied/`, `/changes/`, `/one-list/`의 항목마다 붙고, '원 브랜드'는 브랜드 이름 옆([BeforePaying.astro](src/components/BeforePaying.astro#L163))과 브랜드 화면 머리에, '원 카테고리'는 카테고리 이름 옆과 카테고리 화면 머리에 있습니다. 모두 새 탭으로 열립니다.

### 새 에디션 반영

예약 실행은 `REFRESH_ENABLED`가 `'true'`일 때만 돌아갑니다([L33](.github/workflows/refresh.yml#L33)). 새 에디션 확인은 [`readRuns`](src/pipeline/prefetch.ts#L325-L335)가 합니다. [Prefetch](.github/workflows/refresh.yml#L76-L83) 단계가 새 에디션 응답을 받고 [Commit raw data](.github/workflows/refresh.yml#L85-L117) 단계가 `data` 브랜치에 올리며, 아래 코드가 배포하기로 정하면 다시 계산, 빌드, e2e, 배포가 이어집니다([`.github/workflows/refresh.yml` L129-L137](.github/workflows/refresh.yml#L129-L137)):

```sh
          if [ ! -f "$DATA_DIR/manifest.json" ]; then
            echo "no manifest yet; nothing to derive or deploy"
            echo "publish=false" >> "$GITHUB_OUTPUT"
          elif [ "${{ github.event_name }}" = "schedule" ] && [ "${{ steps.raw.outputs.changed }}" != "true" ]; then
            echo "scheduled run without new raw data; nothing to publish"
            echo "publish=false" >> "$GITHUB_OUTPUT"
          else
            echo "publish=true" >> "$GITHUB_OUTPUT"
          fi
```

## 이번 에디션에서 찾은 것

2026년 12월 27일 에디션 전체(자체 계산, 출처: GenRank.com 답변과 이 사이트가 읽은 인용 페이지). 이미지로 된 표시와 읽지 못한 페이지는 세지 않으므로 '최소'가 붙은 수는 최소값입니다.

- 협찬·제휴 표시가 있는 페이지의 문장과 거의 같은 답변 문장은 최소 13쌍(질문 8개)이고 모두 Claude 답변입니다. 표시 여부와 상관없이 인용 페이지 문장과 거의 같은 쌍은 최소 131쌍이며 그중 109쌍이 Claude 답변입니다(유사도는 자체 계산).
- 질문별 브랜드 1,575개 중 12개는 이름이 나온 읽은 인용 페이지가 모두 표시 페이지이거나 그 브랜드 쪽 페이지였습니다(읽은 페이지만 센 자체 계산). 첫 화면은 AI 서비스가 가장 많이 말한 두 브랜드마다, 이름이 나오고 글자로 된 표시를 못 찾은 읽은 인용 페이지 수를 '남는 인용 페이지'로 적습니다.
- 인용이 있는 AI 답변 531개 중 최소 79개(14.9%)가 협찬·제휴 표시가 있는 페이지를 하나 이상 인용했습니다. 12월 20일 에디션은 488개 중 최소 85개였습니다.
- 카테고리별로는 매트리스가 47개 중 최소 22개로 가장 높고, 외식 프랜차이즈가 61개 중 최소 2개로 가장 낮습니다.
- 12월 20일 에디션과 비교하면 질문 93개 중 56개에서 표시 페이지나 그 페이지를 인용한 답변이 바뀌었고, 새로 인용된 표시 페이지는 최소 65곳입니다.

## 디자인

식품 포장의 영양정보 표처럼 검정 잉크와 흰 종이에 글자 회색(#5e5e5e)과 줄 회색(#d4d4d4)을 더하고, 본문 #222와 눌린 바탕 #f2f2f2만 그 사이에 두며 색조는 쓰지 않습니다. 강조는 굵기와 줄 두께로만 해서 어떤 색도 판정처럼 읽히지 않습니다. 명조(Noto Serif KR 900)는 사이트 이름과 성분표 제목에만 쓰고 나머지는 Pretendard입니다([L1-L33](src/styles/tokens.css#L1-L33)의 머리말).

어느 파일에 무엇이 있는지:

| 파일 | 내용 |
|---|---|
| `src/styles/tokens.css` | 색, 글꼴, 글자 단계, 간격, 누르는 높이, 이름 붙인 끊는 지점 |
| `src/styles/layout/landing.css` | 첫 화면의 휴대폰 순서(머리말)와 960px부터의 두 칸 |
| `src/styles/layout/question.css` | 질문 화면의 휴대폰 순서와 두 칸 |
| `src/styles/blocks/action-bar.css` | 휴대폰에서 화면 아래에 붙는 버튼 줄과 그 위의 이유 줄 |
| `src/styles/blocks/lead-pair.css` | 첫 화면의 문장 쌍 |
| `src/styles/blocks/sheet.css`, `src/styles/blocks/label.css` | 첫 화면과 질문 화면의 성분표 |
| `src/styles/global.css` | 위 파일들을 정한 순서로 불러오기만 함 |

색 토큰([L35-L41](src/styles/tokens.css#L35-L41)), 대비는 흰 바탕 기준:

```css
  --paper: #ffffff;
  --fold: #f2f2f2;
  --ink: #000000;
  --ink-body: #222222;
  --ink-meta: #5e5e5e;
  --hair: #d4d4d4;
  --on-ink: #ffffff;
```

| 토큰 | 값 | 쓰는 곳, 대비 |
|---|---|---|
| `--ink` | #000000 | 제목, 성분표 틀과 띠, 주 버튼 바탕, 21:1 |
| `--ink-body` | #222222 | 읽는 글, 15.91:1 |
| `--ink-meta` | #5e5e5e | 출처 줄, 버튼 줄 위 이유 줄, 6.48:1(회색 바탕 위 5.79:1) |
| `--hair` | #d4d4d4 | 흰 바탕의 1px 줄, 검정 머리띠와 바닥글의 글자(14.17:1) |
| `--fold` | #f2f2f2 | 눌린 버튼과 회색 칸의 바탕 |
| `--paper` | #ffffff | 바탕 |

글자 단계는 휴대폰 값을 먼저 쓰고 960px부터 다른 값을 따로 적습니다([L129-L161](src/styles/tokens.css#L129-L161)). 휴대폰 값([L49-L59](src/styles/tokens.css#L49-L59)):

```css
  /* Steps of the redrawn landing and question page (phone values). */
  --step-meta: 0.8125rem;
  --step-control: 0.9375rem;
  --step-body: 1rem;
  --step-row: 1rem;
  --step-lede: 1.0625rem;
  --step-h1: 1.25rem;
  --step-pct: 1.25rem;
  --step-h1-question: 1.5rem;
  --step-label-title: 1.75rem;
  --step-wordmark: 1.25rem;
```

| 토큰 | 휴대폰 | 960px부터 | 쓰는 곳 |
|---|---|---|---|
| `--step-meta` | 13px | 14px | 출처 줄, 버튼 줄 위 이유 줄 |
| `--step-control` | 15px(360px 미만 14px) | 16px | 칩, 버튼, 첫 화면 제목 아래 줄 |
| `--step-lede` | 17px | 20px | 문장 쌍의 답변 문장(600) |
| `--step-h1` | 20px | 28px | 첫 화면 제목(700) |
| `--step-h1-question` | 24px | 34px | 질문 화면의 질문(700) |
| `--step-label-title` | 28px | 40px | 성분표 제목(Noto Serif KR 900, 질문 화면은 성분표 너비의 9.6%로 28~40px) |

간격은 4, 8, 12, 16, 24, 32, 48px의 일곱 단계이고([L74-L80](src/styles/tokens.css#L74-L80)), 페이지 가장자리는 320px에서 16px, 360px부터 20px입니다([L115-L120](src/styles/tokens.css#L115-L120)). 누르는 높이와 모서리([L94-L97](src/styles/tokens.css#L94-L97)):

```css
  --target: 2.75rem;
  --bar-target: 3.25rem;
  --radius-control: 6px;
  --radius-label: 0;
```

버튼, 칩, 입력칸만 6px로 둥글게 해 누르는 것으로 읽히게 하고, 성분표와 줄은 인쇄물처럼 각집니다.

성분표는 식품등의 표시기준의 영양정보 기본형 비율(틀 2.2%, 머리띠 24%, 제목 42.5%, 줄 간격 10.4%)을 성분표 너비에 맞춰 그리고, 비율 열만 고정폭 숫자로 맞춥니다([L1-L7](src/styles/blocks/label.css#L1-L7)).

첫 화면 휴대폰 순서([L1-L20](src/styles/layout/landing.css#L1-L20)):

```css
/* ---- landing: the phone layout first ----
   One column, read in DOM order, at 320 to 959px:

     header band            wordmark, 질문 찾기
     h1 and who/when        two lines and two lines at 390
     lead pair plate        the first chip's near-same pair, its source line, the link to all pairs
                            (blocks/lead-pair.css)
     picker                 "무엇을 결제하려고 하나요?" with the search link, then five chips
     label sheet            title band, question, rows with shares, source (blocks/sheet.css)
     strip                  return visits only: 이 기기에 남긴 질문, rows from storage
                            (blocks/watched.css)
     action bar             why to come back, over 표시 직접 찾아보기 and 지켜보기 (다른 질문 찾기 on the
                            final edition), pinned at the bottom (blocks/action-bar.css)
     remaining pages        남는 인용 페이지 of the two brands, with the caution under them
     disclosure             할 일 n가지 더 보기, closed
     edition-wide count     표시가 있는 페이지를 인용한 AI 답변 N개 중 최소 M개, with its source line
     check, agreement, comparison, copied-pairs link, search, full label, finding, edition fact

   desk (960px and up) keeps the two columns: the result down the left, the full label heading the
   right. Values are the phone values from tokens.css; only the desk block changes them. */
```

버튼 줄은 스크립트 없이 `position: sticky`로 화면 아래에 붙고, 성분표 바로 아래 자기 자리가 화면에 들어오면 그 자리에 놓입니다. 그림자 대신 1px 검정 줄로 나눕니다([L23-L36](src/styles/blocks/action-bar.css#L23-L36)):

```css
  .action-bar {
    position: sticky;
    bottom: clamp(-100000px, min(100dvh - 30rem, 100vw - 20rem) * 100000, 0px);
    z-index: 1;
    display: flex;
    flex-wrap: wrap;
    align-items: stretch;
    gap: var(--space-2);
    margin-inline: calc(-1 * var(--edge-start)) calc(-1 * var(--edge-end));
    padding: var(--space-2) var(--edge-end) max(var(--space-2), env(safe-area-inset-bottom))
      var(--edge-start);
    border-top: var(--rule-ink);
    background: var(--paper);
  }
```

`src/` 스타일에는 `gradient`, `box-shadow`, `text-shadow`, `backdrop-filter`가 없고([검사](tests/unit/design-rules.test.ts#L54-L68), 화면 [검사](tests/e2e/design-rules.spec.ts#L1-L67)), 색은 `tokens.css`에만 쓰며 토큰 값에 색조가 없습니다([검사](tests/unit/design-rules.test.ts#L153-L190)). 화면에 이모지는 쓰지 않고([검사](tests/unit/design-rules.test.ts#L232-L245)), 옆줄은 1px 이하 무채색뿐입니다([검사](tests/unit/design-rules.test.ts#L247-L282)). 협찬 표시는 빨강 같은 상태 색 대신 문구 원문과 줄 긋기로 드러냅니다.

## 휴대폰 화면

첫 화면은 위에서부터 제목 두 줄, 누가 언제 쓰는지 두 줄, 문장 쌍, 칩 다섯 개, 첫 칩의 성분표 순이고, '표시 직접 찾아보기'와 '이 질문 지켜보기'(마지막 에디션에서는 '다른 질문 찾기')가 화면 아래 엄지 자리에 붙습니다([index.astro](src/pages/index.astro), [LandingResult.astro](src/components/LandingResult.astro)). 성분표 아래에는 두 브랜드의 '남는 인용 페이지', 접힌 '할 일 n가지 더 보기', 에디션 전체 수가 이어집니다. 결과는 첫 HTML에 있고 칩을 누르면 같은 자리에서 바뀝니다([e2e](tests/e2e/landing.spec.ts#L208-L227)).

- 찾아보기: 매트리스 칩에서 pricepick.shop 글을 새 탭에 열고, 돌아오면 성분표 아래에 다녀오는 데 걸린 시간과 찾던 문장을, 찾았어요를 누르면 그 글을 단 답변에 협찬·광고·제휴 같은 말이 있었는지와 다음 글을 보여 줍니다([e2e](tests/e2e/find.spec.ts#L229-L326)).
- 버튼 줄: 390x844에서는 스크롤 0부터 화면 아래에 붙고, 스크롤해 성분표 아래 자리에 오면 그 자리에 놓입니다([e2e](tests/e2e/landing.spec.ts#L1264-L1306)). 높이 688px(43em) 미만 화면과 높이 768px 미만의 320px 화면에서는 버튼 줄을 붙이지 않고 처음부터 성분표 아래 제자리에 두므로, 390x664에서는 스크롤 0일 때 화면 밖에 있습니다([L265-L308](src/styles/blocks/action-bar.css#L265-L308), [검증](#검증)의 표). 버튼 높이는 52px(`--bar-target`)입니다. 포커스된 링크가 버튼 줄에 가리지 않도록 스크롤 여백을 둡니다([L19-L21](src/styles/blocks/action-bar.css#L19-L21)).
- 누르는 높이: 버튼과 칩 44px(`--target`), 따로 선 GenRank.com 링크는 소수점 픽셀에서도 44px가 남도록 48px입니다([L32-L39](src/styles/blocks/deep-links.css#L32-L39)).
- 360px 미만(narrow): 버튼과 칩 글자를 14px로 줄여 두 버튼이 한 줄, 칩 다섯 개가 한 줄에 들어갑니다([L109-L113](src/styles/tokens.css#L109-L113), [L195-L199](src/styles/blocks/action-bar.css#L195-L199)).
- 높이 720px 미만: 이유 줄의 둘째 줄 자리를 비워 두지 않아 첫 화면에 한 줄을 더 씁니다([L134-L138](src/styles/blocks/action-bar.css#L134-L138)).
- 가로로 밀리지 않음: 320, 360, 390px에서 모든 화면이 접힌 내용을 펼쳐도 넘치지 않는지 [e2e](tests/e2e/question-page.spec.ts#L1136-L1162)가 검사합니다.

## 경로별 함수와 화면

주간 수집(`npm run prefetch`)이 `src/genrank/client.ts`의 함수로 아래 요청을 보내고, `npm run derive`가 `data` 브랜치에 저장한 응답을 화면용 JSON으로 바꿉니다.

| 요청 | 함수 | 화면에서 쓰는 곳 |
|---|---|---|
| `GET /api/v2/runs?weeks=` | `getRuns` | 에디션 날짜: 모든 화면의 출처 줄, `/status`, 다음 에디션 날짜 |
| `GET /api/v2/models` | `getModels` | AI 서비스 이름: 답변 머리, 브랜드 줄, 다시 묻기 링크 |
| `GET /api/v2/categories/{key}/questions` | `getCategoryQuestions` | 질문 문장: 첫 화면, 질문 찾기, `/c/`, `/q/` 제목 |
| `GET /api/v2/categories/{key}/rankings?limit=` | `getRankings` | 브랜드 화면(`/b/`)의 브랜드 목록 |
| `GET /api/v2/questions/results?slugs=` | `getQuestionResultsBulk` | 답변 원문과 인용 주소: 성분표, 답변 문장, 브랜드 줄, 할 일, 인용 페이지 읽기 |
| `GET /api/v2/questions/{slug}/results?week=` | `getQuestionResultsWeek` | 지난 에디션과 8주 기록: 바뀐 줄, `/changes/`, `/rss.xml`, 인용 주 칸, `/genrank-cited/` 에디션별 수 |
| `GET /api/v2/entities/{id}` | `getEntity` | 브랜드 이름과 별칭: 브랜드 줄, '원 브랜드' 링크, '추천된 브랜드 쪽 페이지' 줄 |
| `GET /api/v2/categories/{key}/history`, `.../graph` | `getHistory`, `getGraph` | 저장만 하고 화면에는 안 씀 |

## 기능별 코드

| 기능 | 파일과 함수 | 테스트 |
|---|---|---|
| 화면에서 끝내는 다음 행동 | 표시 직접 찾아보기 [FindAction.astro](src/components/FindAction.astro), [`findSources`](src/components/find-view.ts#L87-L101), [`awayClass`](src/components/find-record.ts#L199-L203), [`checkReturn`](src/components/find-client.ts#L321-L347), 확인 [`landingCheck`](src/components/landing-check.ts#L29-L95), [`remainingAfterCheck`](src/components/page-seen.ts#L260-L270), [BeforePaying.astro](src/components/BeforePaying.astro#L244-L444), [`brandStarts`](src/analysis/brand-starts.ts#L183-L209), [`landingStartSentence`](src/components/brand-since.ts#L79-L117), [`watchRows`](src/components/watch.ts#L292-L322), 다시 찾아올 이유 [`returnLine`](src/components/return-view.ts#L47-L70), [`findSlugs`](src/components/find-record.ts#L303-L312) | [찾기](tests/e2e/find.spec.ts#L229-L326), [확인](tests/e2e/landing.spec.ts#L2308-L2585), [지켜보기](tests/e2e/landing.spec.ts#L1790-L2102), [마지막 에디션](tests/e2e/landing.spec.ts#L1464-L1569) |

## 화면 상태

질문 찾기의 상태 블록은 모두 첫 HTML에 있고([QuestionSearch.astro](src/components/QuestionSearch.astro#L43-L97)), [`mountQuestionSearch`](src/components/search-client.ts#L87-L161)가 단계를 바꿉니다.

- 불러오는 중, 느림, 실패: 목록이 오기 전에는 막대 셋, 3초가 지나면 '오래 걸리고 있어요.'와 목록 링크, 8초가 지나거나 HTTP 오류나 형식이 다른 응답([Zod 검사](src/components/search-client.ts#L132))이면 '다시 시도' 버튼을 보입니다.
- 같은 문장 없음: 거의 같은 문장이 없는 칩은 그렇다고 쓰고, [`fallbackPages`](src/components/landing-result.ts#L423-L439)가 고른 표시 페이지(없으면 가장 많이 인용된 페이지)를 문구와 함께 놓습니다([LandingResult.astro](src/components/LandingResult.astro#L651-L688)).
- 읽지 못한 페이지: 성분표의 '열리지 않음', '확인하지 않음'과 이유별 줄은 [`factsLines`](src/components/label-view.ts#L99-L146), 그 수를 세지 않는다는 설명은 [`factsCaption`](src/components/label-view.ts#L153-L182), 브랜드 줄의 '읽지 못해 세지 못한 페이지 N곳'은 [`unreadLine`](src/components/question-top.ts#L187-L191)이 씁니다.
- 에디션이 오래됨: 빌드 때 더 새 에디션을 보았거나 9일(`STALE_AFTER_DAYS`)이 지났으면 띠를 HTML에 넣고([Base.astro](src/layouts/Base.astro#L114-L135)), 아니면 방문자 시계로 9일이 지나면 켭니다([`staleEditionLine`](src/components/edition-age.ts#L58-L67), [e2e](tests/e2e/screen-states.spec.ts#L81-L102)). 문구는 [API가 느리거나 실패할 때](#api가-느리거나-실패할-때)에 있습니다. 보이는 에디션의 주가 [`FINAL_EDITION_WEEK`](src/config/collection.ts)와 같으면 두 띠 모두 늦어짐 대신 이 사이트의 주간 수집을 그 에디션을 끝으로 마쳤다고 적고, `/status`의 상태 줄과 공유 그림은 에디션 나이와 상관없이 수집 종료라고 적습니다.
- 스크립트 꺼짐: `js` 클래스가 없으면 [script-only.css](src/styles/blocks/script-only.css#L4-L6)가 스크립트 버튼을 숨기고 검색을 못 쓴다고 적습니다. 질문 화면은 줄 긋기 없이 모든 문장을 보이고 그렇다고 적습니다([FilterToggle.astro](src/components/FilterToggle.astro#L70-L74)).
- 내 확인 기록과 저장 막힘: 누르면 [`mountPageSeen`](src/components/question-client.ts#L378-L441)이 버튼을 눌린 모양으로 하고 다시 셉니다. 저장이 막히면 확인 기록은 화면을 닫으면 사라진다고 적고([`questionSeenLine`](src/components/page-seen.ts#L170-L193)), 지켜보기는 쓸 수 없다고 말합니다([landing-client.ts](src/components/landing-client.ts#L333-L336)). 마지막 에디션의 버튼 줄도 기록이 남지 않는다고 적습니다.
- 수집 중 API 오류: [`runRequest`](src/genrank/client.ts#L407-L431)는 `429`에 `Retry-After`만큼, `503`에 점점 길게 기다려 다시 묻고, [`sealIfComplete`](src/pipeline/store-writer.ts#L287-L303)는 그런 응답이 남은 주를 닫지 않아 화면은 마지막 에디션에 머뭅니다. [`prefetchExitCode`](src/pipeline/prefetch.ts#L632-L648)는 작업을 실패로 남기고, `/status`는 [`summarizeLedger`](src/components/data-status.ts#L48-L73)가 센 수를 보입니다.

## 다시 찾아올 이유

첫 화면이 다시 열 이유로 무엇을 약속하는지는 [`return-view.ts`](src/components/return-view.ts) 한 곳이 정합니다. 다음 에디션은 실제로 만들 때만 약속하고, 마지막 에디션에서는 이 브라우저에 남은 기록과 다음 결제를 이유로 둡니다([L54-L69](src/components/return-view.ts#L54-L69)):

```ts
  if (finalWeek !== null && isFinalEdition(week, finalWeek)) {
    const last = `${monthDay(finalWeek)} 에디션이 마지막이에요`;
    return {
      mode: 'final',
      text: isStorageOpen
        ? `${last}. 찾아본 질문은 이 브라우저에 남아 다시 열면 성분표 아래에 보여요.`
        : `${last}. 이 브라우저는 저장이 막혀 있어 기록이 남지 않아요.`,
      noscriptText: last,
    };
  }
  const next = monthDay(watchedEdition(nextEdition, finalWeek));
  return {
    mode: 'watch',
    text: `지켜보면 ${next} 에디션에서 바뀌었는지 성분표 아래에 보여 줘요`,
    noscriptText: `다음 에디션 ${next}`,
  };
```

- 마지막 에디션 전: 버튼 줄 위 이유 줄이 '지켜보면 1월 3일 에디션에서 바뀌었는지 성분표 아래에 보여 줘요'라고 적습니다. 지켜본 질문은 다음 에디션 첫 화면 성분표 아래 줄에 두 브랜드가 또 꼽혔는지, 수가 바뀌었는지를 적습니다([`watchRows`](src/components/watch.ts#L292-L322), [e2e](tests/e2e/landing.spec.ts#L1965-L2004)).
- 마지막 에디션(1월 3일, 그 빌드는 [`FINAL_EDITION_WEEK`](src/config/collection.ts)를 그 주로 둡니다): 이유 줄은 '1월 3일 에디션이 마지막이에요. 찾아본 질문은 이 브라우저에 남아 다시 열면 성분표 아래에 보여요.'이고, 지켜보기 버튼 자리에 '다른 질문 찾기'가 섭니다. 지켜보기, 다음 에디션 날짜, 달력 파일은 나오지 않고, 그 전에 지켜본 질문은 이 에디션에서 한 번 답을 받습니다([e2e](tests/e2e/landing.spec.ts#L1523-L1568)).
- 내 기록: '찾았어요', '못 찾았어요', '표시 봤어요'를 누른 질문은 다시 열면 성분표 아래 줄에 '내 기록 · 찾은 표시 2곳'처럼 수와 함께 올라옵니다([`recordRowText`](src/components/return-view.ts#L88-L99), [`findSlugs`](src/components/find-record.ts#L303-L312), [e2e](tests/e2e/landing.spec.ts#L1630-L1691)). 이 기기(localStorage)에만 저장하고 어디로도 보내지 않으며, `/about#device`에서 지웁니다.
- 다음 결제 때: 질문 93개가 질문마다 따로 열리고, 첫 화면의 질문 찾기와 '다른 질문 찾기'로 바로 갑니다. `/changes/`와 `/rss.xml`은 지금까지의 에디션 사이에서 표시 페이지가 늘거나 준 질문을 나열합니다.

## 무엇을 보여 주나

화면의 숫자는 2026년 12월 27일 에디션의 GenRank.com 답변과 인용 페이지를 바탕으로 이 사이트가 계산한 값이며 GenRank 점수가 아닙니다(자체 계산, 출처: GenRank.com). 모든 숫자에는 '자체 계산'과 출처 줄이 붙고, 데이터 블록마다 원 페이지 링크('원 질문', '원 카테고리', '원 브랜드')가 있습니다. 공유 그림은 1200x630 PNG입니다(`src/pages/og/[...path].png.ts`).

1. 성분표: 질문마다 인용 페이지 하나를 맞는 첫 줄 하나에 넣습니다. 협찬·제휴 표시가 있음 / 추천된 브랜드 쪽 페이지(이름 일치) / 제휴 링크만 있음 / 글자로 된 표시를 찾지 못함 / 열리지 않음 / 확인하지 않음(이유와 함께). 오래된 글과 거의 같은 문장 쌍은 따로 셉니다(`src/analysis/label-class.ts`).
2. 브랜드 줄: 답변에 나온 브랜드마다 그 이름이 나온 인용 페이지를 표시 있음, 이 브랜드 쪽, 다른 브랜드 쪽, 표시 못 찾음, 읽지 못함으로 셉니다. 이름이 나온 읽은 페이지가 2곳 이상이고 모두 표시가 있거나 그 브랜드 쪽(표시 1곳 이상)인 브랜드 줄은 1,575줄 중 12줄이고, 이 줄에는 표시가 그 브랜드의 협찬이라는 뜻은 아니라는 말을 붙입니다(`src/analysis/brand-support.ts`).
3. 내 확인 기록: 위에 적은 '표시 봤어요', '표시 못 봤어요' 기록입니다. 누른 버튼을 다시 누르면 지워지고, 접힌 나머지 페이지에서 누른 것은 따로 세며, 이 기기(localStorage)에만 저장하고 어디로도 보내지 않습니다([`src/components/page-seen.ts`](src/components/page-seen.ts), [e2e](tests/e2e/question-page.spec.ts#L637-L883)).
4. 거의 같은 문장: 답변 문장이 표시가 있는 페이지의 문장과 거의 같으면 두 문장을 나란히 놓고 그 페이지의 표시 문구와 유사도를 함께 보여 줍니다. 에디션의 이런 쌍은 `/copied/` 한 화면에 유사도 순으로 모읍니다(`src/pages/copied.astro`). AI 서비스별 쌍 수는 측정한 그대로 적고 순위를 매기지 않습니다.
5. 협찬 빼고 보기: 그런 문장과, 인용한 페이지가 모두 표시가 있는 답변에 줄을 긋고(지우지 않음), 같은 버튼이 인용 페이지 목록에서 표시 페이지를 접으며, 무엇이 가려지는지(문장, 답변, 페이지 수)를 먼저 알려 줍니다.
6. 표시 낱말: 표시가 있는 페이지를 인용한 답변마다 답변 글에 협찬·광고·제휴 같은 말이 있는지를 질문 화면의 답변 머리에 한 줄로 적고(`src/components/AnswerBlock.astro`), 질문 화면 밖에서도 셉니다. 첫 화면에서는 거의 같은 문장 비교의 답변 이름 옆에 '협찬·광고·제휴 같은 말 없음'을 붙이고, 이번 에디션에서 찾은 것 줄에 카테고리 수(매트리스: 표시 페이지를 인용한 답변 22개 중 최소 16개)를 이어 씁니다(`src/components/landing-finding.ts`). `/about#answer-words`는 낱말 목록, 전체 수(79개 중 최소 58개)와 AI 서비스별 수(네이버 AI 브리핑 22개 중 최소 19개, Claude 18개 중 최소 11개 등)를 보여 줍니다(`src/pages/about.astro`). 낱말을 글자로 찾을 뿐이라 답변의 뜻은 판단하지 않습니다(`src/components/answer-words.ts`).
7. 8주 기록: 질문 화면의 인용 페이지 목록에서 표시가 있는 페이지마다 최근 8주 중 같은 질문의 답변이 그 페이지를 인용한 주를 여덟 칸으로 채우고 '8주 중 N주 인용 · 답변 M개'를 적습니다. 예를 들어 '스프링 매트리스 좋은 브랜드 추천해 줘'에서 Claude는 표시가 있는 reviewpro.co.kr 페이지를 8주 모두 인용했습니다(`src/components/cited-weeks-view.ts`). 카테고리 화면에는 가장 많은 주에 인용된 표시 페이지 한 줄을 둡니다.
8. 같은 브랜드를 8주 내내 먼저 말한 AI: 질문 93개 중 36개에서 한 AI 서비스가 8주 내내 같은 브랜드를 먼저 말했고, 질문 화면은 그 서비스가 8주 동안 인용한 페이지 수(주소 기준)와 두 주 이상, 네 주 이상 인용한 페이지 수(최소)를 적습니다. 예: '모션베드 괜찮은 브랜드 추천해 줘'에서 구글 AI 개요는 템퍼를 8주 내내 먼저 말했고, 페이지 54곳(주소 기준)을 인용했으며 두 주 이상 인용한 곳은 최소 10곳입니다(`src/components/steady-view.ts`).
9. 함께 인용: 같은 질문에서 AI 두 곳 이상이 함께 인용한 페이지를 셉니다. 질문 93개에서 각각 센 인용 페이지 2,551곳 중 최소 137곳입니다(`src/analysis/agreement.ts`). 0곳은 손으로 확인한 질문에서만 0곳으로 쓰고(`src/components/data/shared-zero-checks.json`), 그 밖에는 '찾지 못했어요'로 씁니다.
10. GenRank.com을 인용한 답변: `/genrank-cited/`가 에디션별 수(11월 8일 0개에서 12월 27일 47개), 그중 GenRank.com 페이지가 첫 번째 인용인 답변(47개 중 37개), AI 서비스 여섯 곳을 합한 수(출처를 단 답변 531개 중 56개, 질문 93개 중 50개), GenRank.com을 이름으로 말한 답변 문장 4개를 보여 줍니다. 질문 화면의 답변과 카테고리 화면에도 한 줄씩 붙이고, 협찬 표시 수와 섞지 않습니다(`src/components/genrank-cited-view.ts`).

## 화면 캡처

실제 데이터(2026년 12월 27일 에디션, 출처: GenRank.com, 수는 자체 계산) 빌드를 headless Chromium에서 찍었습니다. 휴대폰은 너비 390px(배율 2), 한 장만 320px입니다.

| 화면 | 휴대폰에서 정한 것 |
|---|---|
| [화면 근거](#화면-근거)의 첫 화면 | 칩 위에 첫 칩 질문의 문장 쌍을 두고, 칩마다 표시가 있는 인용 페이지가 하나 이상인 질문을 고릅니다. 문장 쌍과 성분표는 각자 출처: GenRank.com과 에디션을 적고, '표시 직접 찾아보기'가 있는 버튼 줄은 390x844에서 화면 아래에 붙고, 스크롤하면 성분표 아래 제자리에 놓입니다. |
| <img src=".github/readme/phone-landing-check.png" alt="390px 학습지 결과의 '남는 인용 페이지 확인' 여섯 곳 가운데 tilnote.io의 '표시 봤어요'만 눌려 검게 칠해지고, 아래 줄이 '먼저 볼 6곳 중 1곳 확인'과 '777영어학습지 6곳 → 5곳 (아직 안 누른 곳 5곳)'으로 바뀐 모습입니다." width="240"> | 첫 화면 결과 안에서 남는 인용 페이지를 열어 보고 누르면 그 자리에서 브랜드마다 남은 수를 다시 셉니다. 페이지 목록은 1px #d4d4d4 테두리이고, 누른 '표시 봤어요'는 #000 바탕에 흰 글자와 체크 표시로 바뀝니다. 누른 것은 이 기기에만 저장합니다. |
| <img src=".github/readme/return-strip-390.png" alt="390px 매트리스 결과의 협찬 성분표 아래에 '지켜보는 질문 · 12월 27일 에디션 · 지누스 그린티 하이브리드 매트리스 이번에도 꼽힘 (AI 2곳) · 자체 계산' 줄, 질문 '50만원 이하 퀸사이즈 매트리스 추천해 줘', '출처: GenRank.com · 2026년 12월 27일 에디션'이 보입니다." width="240"> | 12월 13일 에디션에 지누스 그린티 하이브리드 매트리스를 지켜보기로 저장해 둔 상태로 연 12월 27일 첫 화면을 조금 내린 모습입니다. 지켜본 브랜드가 이번에도 꼽혔는지를 성분표 바로 아래 한 줄에 적고, 질문 이름과 출처 줄을 붙입니다. |
| <img src=".github/readme/phone-find-idle.png" alt="390px 매트리스 결과의 협찬 성분표(인용 페이지 36곳 중 최소 7곳에 표시, 19%)와 출처 줄 아래, 성분표 밑 제자리에 놓인 '표시 직접 찾아보기'와 '이 질문 지켜보기' 버튼 줄이 보입니다." width="240"> <img src=".github/readme/phone-find-found.png" alt="'찾았어요'를 누른 뒤로, '48초 만에 찾았어요.', 이 글을 출처로 단 네이버 AI 브리핑 답변에는 협찬·광고·제휴 같은 말이 없었다는 줄, 같은 질문의 답변이 이 글을 최근 8주 중 7주 인용했다는 줄, 출처 줄, '다음 글 찾아보기 (7곳 중 2번째)'와 '기록 보내기', '내 기록 · 찾은 표시 1곳 · 가장 오래 걸린 글 48초 · 이 기기에만 저장돼요 · 지우기'가 보입니다." width="240"> | 버튼 줄의 '표시 직접 찾아보기'는 인용 페이지를 새 탭에 열고, 돌아오면 그 자리에 걸린 시간과 찾던 문장을 둡니다([화면 근거](#화면-근거)의 둘째 장). 찾았어요를 누르면 그 글을 단 답변에 협찬·광고·제휴 같은 말이 있었는지, 다음 글, 기록 보내기가 이어집니다. 걸린 시간은 브라우저 시계를 48초 빨리 감아 찍었습니다. |
| <img src=".github/readme/phone-landing-switch.png" alt="390px 매트리스 결과에서 '협찬 빼고 보기'를 켠 모습으로, 왼쪽 칸의 줄 그은 Claude 답변 문장과 오른쪽 칸의 reviewpro.co.kr 문장, 쿠팡파트너스 표시 문구, 유사도 0.89가 나란히 보입니다." width="240"> | 켜면 '켰어요. 이 문장에 줄을 그었어요.'라고 적고, 줄을 그은 문장도 글자는 읽히게 둡니다. 칸 아래에는 표시가 이 페이지의 것이고 문장에 나온 브랜드의 협찬이라는 뜻은 아니라고 적습니다. |
| <img src=".github/readme/phone-brands.png" alt="390px 모션베드 질문의 브랜드 줄로, 템퍼(AI 5곳)와 일룸(AI 4곳)마다 말한 AI, 8주 동안 꼽은 AI 줄, 센 인용 페이지 수, 표시를 못 찾은 페이지 셋과 페이지마다 '표시 봤어요', '표시 못 봤어요' 버튼이 보입니다." width="240"> | 고르기 전에는 AI 서비스가 가장 많이 말한 두 브랜드를 펼쳐 두고, 브랜드마다 표시를 못 찾은 페이지를 셋까지 보인 뒤 나머지는 '나머지 N곳 펼치기'로 접습니다. 어느 브랜드가 낫다는 말은 하지 않고, 고른 브랜드는 링크에 담긴다고 고르는 줄에 적습니다. |
| <img src=".github/readme/phone-check-record.png" alt="390px 매트리스 질문의 시몬스 줄로, 첫 페이지의 '표시 봤어요'만 눌려 검게 칠해지고 아래 줄이 '내 확인 · 먼저 볼 3곳 중 1곳 확인 · 표시 본 곳 1곳 · 못 본 곳 0곳'으로 바뀐 모습입니다." width="240"> | 누른 '표시 봤어요'는 #000 바탕에 흰 글자와 체크 표시로 바뀌고, 브랜드 줄 끝의 '내 확인' 줄을 바로 다시 셉니다. 먼저 볼 세 곳 밖의 여섯 곳은 '나머지 6곳 펼치기'로 접혀 있습니다. |
| [화면 근거](#화면-근거)의 질문 화면 | 성분표가 맨 위이고 그 머리에 질문, 에디션, 출처 줄, '원 질문'을 둡니다. 찾을 문장 한 줄과 '표시 직접 찾아보기', '할 일 N가지'가 화면 아래에 붙고, 바뀐 줄은 휴대폰에서 한 줄 요약과 '더 보기'로 접습니다([question.css](src/styles/layout/question.css#L1-L16)). |
| <img src=".github/readme/phone-question-steps.png" alt="390px 밀키트 질문의 '결제 전에 할 일' 세 단계로, 프레시지와 컬리의 '이 브랜드의 못 찾은 곳만 출처 목록에 남기기' 버튼, 줄을 채운 '협찬 빼고 보기', '질문 글자 복사'와 '표시를 찾지 못한 출처만 모아 보기' 버튼, 한 줄에 놓인 다시 묻기 링크 넷이 보입니다." width="240"> | 1단계는 브랜드마다 글자로 된 표시를 못 찾은 곳 수(프레시지 8, 컬리 2), 2단계는 표시를 찾은 3곳을 접는 '협찬 빼고 보기', 3단계는 질문 글자 복사, 표시를 못 찾은 출처만 모아 보기, 같은 질문을 다시 묻는 링크 넷입니다. 단계 안 버튼은 높이 44px(`--target`)입니다. |
| <img src=".github/readme/phone320-landing.png" alt="320px 첫 화면으로, 메뉴 둘(질문 찾기, 바뀐 질문), 두 줄 제목, 문장 쌍과 출처 줄, 한 줄의 칩 다섯 개, 협찬 성분표 머리와 매트리스 질문, 화면 아래 '지켜보면 1월 3일 에디션에서 바뀌었는지 성분표 아래에 보여 줘요' 줄과 버튼 줄이 보입니다." width="240"> | 320px에서도 칩 다섯 개가 한 줄이고, 머리띠 메뉴는 '질문 찾기'와 '바뀐 질문' 둘입니다(390px은 '계산 방법'까지 셋). |

### 화면 상태 캡처

너비 390px로 찍었습니다.

| 상태 | e2e 검사 | 캡처 |
|---|---|---|
| 불러오는 중, 느림 | `tests/e2e/landing.spec.ts` "loading, then slow after three seconds, then results" | <img src=".github/readme/state-loading.png" alt="검색칸에 '매트리스'를 넣은 뒤 막대 셋과 '질문 목록을 불러오고 있어요.'가 보이는 불러오는 중 상태입니다." width="160"> <img src=".github/readme/state-slow.png" alt="3초가 지나 '오래 걸리고 있어요. 아래 질문 목록에서 바로 고를 수 있어요.'와 '질문 목록으로 가기' 링크가 보이는 느림 상태입니다." width="160"> |
| 결과 없음 | `tests/e2e/landing.spec.ts` "empty for a word no question holds" | <img src=".github/readme/state-empty.png" alt="검색칸의 '없는낱말쀍'이 들어간 질문이 이번 에디션에 없다는 문장과 '질문 목록으로 가기' 링크가 보이는 결과 없음 상태입니다." width="160"> |
| 불러오지 못함 | `tests/e2e/landing.spec.ts` "failed with a retry that recovers" | <img src=".github/readme/state-failed.png" alt="'질문 목록을 불러오지 못했어요. 아래 질문 목록은 그대로 쓸 수 있어요.'와 '다시 시도' 버튼이 보이는 실패 상태입니다." width="160"> |
| 스크립트 꺼짐 | `tests/e2e/landing.spec.ts` "with scripts off every state stays hidden and the no-script line shows" | <img src=".github/readme/state-noscript.png" alt="스크립트를 끈 첫 화면에서 검색칸 아래 '스크립트가 꺼져 있어 검색을 쓸 수 없어요. 아래 질문 목록에서 골라 주세요.'가 보입니다." width="160"> |
| 에디션이 오래됨 | `tests/e2e/screen-states.spec.ts` "an edition past the stale threshold shows the band with the last good edition" | <img src=".github/readme/state-stale.png" alt="브라우저 시계를 2027년 1월 9일로 맞춘 첫 화면으로, 머리띠 아래 '새 에디션 수집이 늦어지거나 실패했어요. 마지막으로 성공한 12월 27일 에디션(13일 전)을 보여 주고 있어요.' 띠가 보입니다." width="160"> |
| 같은 문장 없음 | `tests/e2e/screen-states.spec.ts` "a landing result without a pair on a disclosed page says so and lists its pages" | <img src=".github/readme/state-nopair.png" alt="390px 학습지 칩의 결과로, 협찬 성분표(인용 페이지 35곳 중 최소 4곳에 표시, 11%)와 버튼 줄 아래 남는 인용 페이지(777영어학습지 6곳, 캐츠잉글리시 6곳), 접힌 '할 일 3가지 더 보기', 확인 블록 6곳, '이 질문의 답변에는 협찬·제휴 표시가 있는 페이지와 거의 같은 문장이 없어요' 아래 쿠팡파트너스 표시가 있는 youtube.com 두 곳과 접은 'AI 서비스별 인용 페이지 그림'이 보입니다." width="160"> |
| 읽지 못한 페이지 | `tests/e2e/screen-states.spec.ts` "a question label counts the pages it could not read on their own rows" | <img src=".github/readme/state-notread.png" alt="밀키트 질문의 협찬 성분표로, 인용 페이지 29곳 가운데 '열리지 않음 4곳'과 '확인하지 않음 5곳(사이트가 수집을 막음 3곳, 수집하지 않는 사이트 1곳, 웹 문서가 아님 1곳)'이 따로 줄에 있고 읽지 못한 페이지는 세지 않는다는 설명이 보입니다." width="160"> |

넓은 화면(첫 화면과 질문 화면 1440px, 나머지 둘 1280px, 배율 1). 960px부터 기준 글자를 키우지 않고 desk 값을 따로 적으며([L129-L161](src/styles/tokens.css#L129-L161)), 결과는 왼쪽, 성분표는 오른쪽 칸입니다([L117-L166](src/styles/layout/landing.css#L117-L166)). 질문 화면의 성분표는 스크롤해도 옆에 남고([L102-L106](src/styles/layout/question.css#L102-L106)), 휴대폰에서 접은 바뀐 줄과 출처 목록은 펼쳐 둡니다([question-client.ts](src/components/question-client.ts#L443-L449)).

<img src=".github/readme/desktop-landing.png" alt="1440px 첫 화면으로, 왼쪽에 제목, 문장 쌍, 칩 다섯 개, 매트리스 질문과 '원 질문' 링크, 출처 줄, '표시 직접 찾아보기'와 '이 질문 지켜보기' 버튼 줄, 남는 인용 페이지(지누스 그린티 하이브리드 매트리스는 읽은 곳엔 이름 없음, 웰퍼니쳐 (가구 브랜드)는 0곳), 접힌 '할 일 4가지 더 보기', 오른쪽에 '이 질문의 전체 성분표'(인용 페이지 36곳, 최소 7곳에 표시 19%)가 보입니다." width="720">

<img src=".github/readme/desktop-question.png" alt="1440px 밀키트 질문 화면으로, 왼쪽에 '표시 직접 찾아보기'와 '결제 전에 할 일 3가지', youtube.com 문장, 버튼 셋(이 질문 지켜보기, 링크 복사, 라벨 이미지 저장), 12월 20일에서 12월 27일로 바뀐 줄 넷, '결제 전에 할 일'과 브랜드 고르기(프레시지, 컬리), 오른쪽에 협찬 성분표(인용 페이지 29곳)가 보입니다." width="720">

<img src=".github/readme/desktop-genrank-cited.png" alt="1280px /genrank-cited/ 위쪽으로, 12월 27일 에디션에서 네이버 AI 브리핑의 출처를 단 답변 92개 가운데 47개가 GenRank.com 페이지를 인용했다는 첫 문장 아래 에디션별 수와 답변 문장 4개가 보입니다." width="640">

## 화면

| 화면 | 경로 | 파일 | 내용 |
|---|---|---|---|
| 첫 화면 | `/` | `src/pages/index.astro` | 첫 칩 질문의 거의 같은 문장 쌍과 모아 보기 링크, 결제할 것 칩 다섯 개와 칩마다의 성분표, 화면 아래에 붙는 버튼 줄, 두 브랜드의 남는 인용 페이지, 질문 찾기, 이번 에디션에서 찾은 것, 에디션 전체 수, 이 기기에 남긴 질문, 질문 목록 |
| 질문 | `/q/{질문}/` | `src/pages/q/[slug].astro` | 바뀐 줄, 성분표, 결제 전에 할 일, 브랜드 줄, 함께 인용, 8주 내내 먼저 말한 AI, 답변 문장과 표시 낱말 줄, 거의 같은 문장 쌍, 인용 페이지와 8주 기록, 지켜보기, 링크 복사, 라벨 이미지 저장 |
| 카테고리 | `/c/{카테고리}/` | `src/pages/c/[categoryKey].astro` | 블로그·커뮤니티 인용 페이지 중 표시가 있는 비율, 가장 많은 주에 인용된 표시 페이지, GenRank.com 인용 한 줄, 질문 목록 |
| 브랜드 | `/b/{브랜드}/{카테고리}/` | `src/pages/b/[entityId]/[categoryKey]/index.astro` | 그 브랜드가 답변에 나온 질문들과 각 질문의 성분표 수 |
| 같은 문장 | `/copied/` | `src/pages/copied.astro` | 표시가 있는 페이지와 거의 같은 답변 문장 쌍 전체, 유사도 순 |
| GenRank.com 인용 | `/genrank-cited/` | `src/pages/genrank-cited.astro` | GenRank.com 페이지를 인용한 답변 수, 에디션별 수, 이름을 말한 문장 |
| 한 글에 다 있는 목록 | `/one-list/` | `src/pages/one-list.astro` | 브랜드를 4곳 이상 꼽은 답변 가운데 꼽은 이름이 인용한 글 한 편에 모두 나오는 답변, 분야별 |
| 바뀐 질문 | `/changes/` | `src/pages/changes/index.astro` | 지난 에디션과 수가 달라진 질문, 바뀐 폭이 큰 순서 |
| 피드 | `/rss.xml` | `src/pages/rss.xml.ts` | 에디션과 바뀐 질문 |
| 사이트맵 | `/sitemap.xml`, `/sitemap-index.xml` | [`sitemap`](src/sitemap/sitemap.ts#L83-L107), [robots.txt](public/robots.txt) | 빌드한 화면 주소([단위](tests/unit/sitemap.test.ts), [e2e](tests/e2e/data-smoke.spec.ts#L1693-L1728)) |
| 계산 방법 | `/about` | `src/pages/about.astro` | 성분표의 줄, 표시 규칙과 예시, 거의 같은 문장 찾기, 표시 낱말 목록, 8주 기록 읽는 법, 손으로 확인한 결과, 이 기기에 남기는 것, 고칠 곳 알려 주기 |
| 데이터 상태 | `/status` | `src/pages/status.astro` | 에디션 상태, 요청 기록(429, 503, 오래된 응답 수), 읽지 못한 페이지 수와 이유 |

<img src=".github/readme/desktop-one-list.png" alt="1280px /one-list/ 위쪽으로, 최소 71개라는 첫 문장과 센 방법 아래 매트리스, 음식 배달 및 밀키트 사례가 글 제목 한 줄, 주소와 서비스 한 줄로 놓인 모습이 보입니다." width="640">

경로 예시: https://binkan-note.pages.dev/q/affordable-mattresses-ko/, https://binkan-note.pages.dev/q/home-mattresses-best-motion-bed/, https://binkan-note.pages.dev/c/products-home-mattresses/

## 주간 갱신

`.github/workflows/refresh.yml`에는 월요일부터 토요일까지 05:10(KST) 예약이 걸려 있습니다. 예약 실행은 저장소 변수 `REFRESH_ENABLED`가 `'true'`일 때만 시작하고, 수동 실행은 언제나 됩니다.

1. 수집(`npm run prefetch`): `/runs`로 새로 끝난 에디션을 보고, 남은 할당량에서 10%를 남긴 범위 안에서 필요한 요청만 계획합니다(`src/pipeline/plan.ts`). 오래된 캐시 응답(`X-GenRank-Stale`)으로는 그 주를 닫지 않습니다.
2. 닫힌 주: 필요한 응답(에디션, AI 이름, 카테고리 목록, 모든 질문의 답변)이 다 저장되어야 닫힙니다(`raw/{주}/bundle.json`의 sealed). 닫힌 주는 다시 요청하지 않고, 화면은 가장 최근의 닫힌 주만 씁니다. 저장은 공개하지 않는 `data` 브랜치(`raw/`, `ledger.jsonl`, `manifest.json`, `pageaudit/`, `derived/`)에 합니다.
3. 인용 페이지 읽기(`npm run pageaudit`): 저장소 변수 `PAGECHECK_ENABLED`가 켜져 있을 때 돌고, 끊겨도 다음 실행에서 이어 읽습니다. 12월 13일, 20일, 27일 에디션은 같은 명령을 별도 서버에서 돌렸습니다.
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
- 정밀도 규칙: 같은 글을 가리키는 두 주소(유튜브 시작 시각만 다른 주소, 언어 경로만 다른 주소, 한 사이트에서 제목과 읽은 글이 같은 주소)는 한 페이지로 세고, 화면에는 답변이 인용한 주소를 그대로 둡니다(`src/analysis/audit/page-identity.ts`). 사이트 전체 바닥글의 쿠팡 파트너스 문구(아정당)와 글과 상관없는 쿠팡 배너에만 붙은 문구(틸노트의 한 작성자)는 그 페이지의 표시로 세지 않습니다(질문별 인용 페이지 목록에서 9줄, 배너의 제휴 링크는 '제휴 링크만 있음'으로 남음, `src/analysis/audit/disclosure-scope.ts`).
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
- 화면 코드가 API 클라이언트(`src/genrank`)를 불러오면 린트가 실패합니다(`eslint.config.js`). CI(`.github/workflows/ci.yml`)는 키 없이 샘플 데이터로 검사합니다. 샘플 데이터 빌드는 화면에 '샘플 데이터 (실제 최신 데이터 아님)' 띠를 답니다.

아래 값은 12월 27일 에디션 빌드를 headless Chromium으로 잰 것입니다. 가로 넘침은 320, 360, 390, 430, 1440px에서 첫 화면, 질문 화면(`/q/affordable-mattresses-ko/`), 카테고리 화면, `/about/` 모두 없었습니다(문서 너비 = 화면 너비). 390x844에서 가장 작은 누르는 곳은 첫 화면 44.75px('본문으로 건너뛰기'), 질문 화면 44px이고, 첫 화면 CLS는 0.0002입니다. 빌드마다 [e2e](tests/e2e/tap-targets.spec.ts#L245-L261)가 320, 360, 390px에서 따로 선 버튼과 링크가 44px 이상인지(소수점 픽셀 반올림으로 0.5px까지 허용), [e2e](tests/e2e/landing.spec.ts#L1331-L1335)가 칩마다 버튼 줄이 844px 안에서 끝나는지 검사합니다.

| 화면 | 문서 너비 | 첫 화면 버튼 줄(스크롤 0) |
|---|---|---|
| 320x568 | 320px | 902.1px부터, 화면 밖 성분표 아래 자리 |
| 360x640 | 360px | 901.9px부터, 화면 밖 성분표 아래 자리 |
| 375x667 | 375px | 889.9px부터, 화면 밖 성분표 아래 자리 |
| 390x664 | 390px | 889.9px부터, 화면 밖 성분표 아래 자리 |
| 360x800(지켜보기를 누른 뒤) | 360px | 686.6~800px, 화면 아래에 붙음 |
| 390x844 | 390px | 730.6~844px, 화면 아래에 붙음 |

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
- 사람이 한 일: 제작자가 범위, 제품 방향, 데이터 사용 규칙을 정하고, 화면 시안과 배포된 사이트를 보고 방향을 고쳤습니다. 제출은 제작자 계정으로 합니다.
- Aside는 제작자의 결정을 작업 쪽에 전달하고, 배포된 사이트를 브라우저로 확인하고, 제작자 계정의 제출 양식 입력을 돕습니다.
- 빌드와 화면에는 AI 모델을 부르는 단계가 없습니다. 협찬·제휴 표시, 거의 같은 문장, 표시 낱말은 정해진 규칙으로 찾습니다(`src/analysis/audit/`, `src/analysis/answer-sentences.ts`, `src/analysis/answer-disclosure.ts`).

## 데이터와 라이선스

- 출처: GenRank.com. 데이터 블록마다 출처 줄을, 모든 화면의 바닥글에 출처와 에디션을 적습니다. 이 사이트는 GenRank.com과 제휴하거나 보증받은 서비스가 아닙니다.
- 고른 12개 카테고리만 다룹니다. 답변 문장은 첫 화면(칩마다 한 쌍), 질문 화면, `/copied/`, `/genrank-cited/`의 HTML에만 최신 에디션의 것만 보여 주고, 공유 그림과 배포된 JSON에는 넣지 않으며, 원자료 내려받기는 없습니다.
- 페이지 주인은 공개 저장소의 GitHub 이슈로 고칠 곳을 알릴 수 있습니다. 저장소 안의 실제 데이터는 테스트용으로 잘라 낸 작은 응답뿐입니다.
- 코드 라이선스: MIT (`LICENSE`). GenRank.com 데이터는 GenRank.com의 것이며 이 라이선스에 포함되지 않습니다.
