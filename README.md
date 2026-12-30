# 협찬 성분표

AI가 추천한 브랜드로 결제하기 직전에, 그 답변이 출처로 단 글을 열어 협찬·제휴 표시 문장을 직접 찾아보고 다녀오는 데 걸린 시간을 재는 정적 사이트입니다. GenRank.com API v2로 받아 둔 질문 93개의 AI 답변과 이 사이트가 읽은 인용 페이지로 빌드하고, 화면을 열 때 GenRank API를 부르지 않습니다.

[binkan-note.pages.dev](https://binkan-note.pages.dev) · [저장소](https://github.com/byeolki/binkan-note-public)

이 사이트에서만 보이는 것(2026년 12월 27일 에디션, 자체 계산, 출처: GenRank.com):

1. 자기 사이트를 인용한 답변: '허리가 안 좋은 사람에게 좋은 매트리스 브랜드는?'에 8주간 삼분의일 (3boon1)이 나온 답변 19개는 모두 삼분의일 (3boon1) 사이트를 인용했고, 인용 안 한 28개엔 없었습니다(질문 화면).
2. 추천이 시작된 주: 8주 모두 답한 AI 서비스별로 센 이름 2,716개 중 629개는 8주 안에 처음 꼽혔고, 그중 최소 201개는 이름이 나온 글도 같은 AI가 그 주에 처음 인용했습니다(`/about#since`).
3. 한 글에 다 있는 목록: 브랜드를 4곳 이상 꼽은 답변 407개 중 최소 71개는 꼽은 이름이 인용한 글 한 편에 다 있습니다. '고등학생 인강 사이트 어디가 좋아?'에 네이버 AI탭이 꼽은 4곳은 '고등 인강 추천 & 사이트 비교 총정리! 메가스터디·대성마이맥·이투스·EBSi 선택법' 한 편에 다 나옵니다(`/one-list/`).
4. 협찬 표시 페이지와 거의 같은 문장: '패키지 여행에 가장 좋은 여행사는?'의 Claude 답변 한 문장은 goodinfo.leedolife.com 문장과 유사도 1.00이고 그 페이지엔 쿠팡 파트너스 표시가 있습니다(이런 쌍 최소 13쌍, 질문 8개, `/copied/`).
5. 표시 낱말 없는 답변: 표시 페이지를 인용한 답변 79개 중 최소 58개에는 협찬·광고·제휴 같은 말이 없었습니다(`/about#answer-words`).
6. GenRank.com을 인용한 답변(`/genrank-cited/`): 출처를 단 네이버 AI 브리핑 답변 92개 중 47개가 GenRank.com 페이지를 인용했습니다(11월 8일 0개).

## 실행 방법

Node 26(`.nvmrc`). 키 없이 저장소의 샘플 데이터로 빌드하고 검사합니다(화면에 샘플 띠, 실제 데이터는 [주간 갱신](#주간-갱신)).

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

질문, 브랜드, 카테고리 옆에는 그 GenRank.com 페이지 링크('원 질문', '원 브랜드', '원 카테고리')가 있고 그 블록 출처 줄의 GenRank.com도 그 페이지를 엽니다. 브랜드 줄([L357-L362](src/components/LandingResult.astro#L357-L362)):

```astro
                  {brands.brands.map((brand) => (
                    <span class="fact__link">
                      {brand.name}
                      <GenrankDeepLink href={brand.genrankUrl} kind="brand" />
                    </span>
                  ))}
```

### 반응형 서식

휴대폰은 한 열(`minmax(0, 1fr)`), 960px부터는 14열을 첫 화면 결과와 성분표로 나누고([L3269-L3281](src/styles/global.css#L3269-L3281)) 1280px 전까지는 7열씩입니다([L3283-L3291](src/styles/global.css#L3283-L3291)):

```css
@media (60em <= width < 80em) {
  .first__left {
    grid-column: 1 / 8;
  }

  .first__right {
    grid-column: 8 / 15;
  }
}
```

960px보다 좁으면 찾아보기 버튼이 첫 줄을, 지켜보기 버튼(`flex: 1 1 100%`)이 다음 줄을 채웁니다([L6742-L6745](src/styles/global.css#L6742-L6745)):

```css
  .actions .find__open {
    flex: 1 1 100%;
    font-size: var(--text);
  }
```

글자는 16px에서 1.2배(11.11~39.81px, [L35-L42](src/styles/global.css#L35-L42)), 간격은 16px부터 1.44배(16~47.78px, [L53-L56](src/styles/global.css#L53-L56)) 단계입니다.

### 페이지마다 다른 제목과 설명

화면마다 메타 함수 값을 Base.astro에 넘기고([L114](src/pages/q/[slug].astro#L114)), `meta()`가 설명과 주소별 공유 그림을 묶습니다([L214-L220](src/og/page-meta.ts#L214-L220)):

```ts
  return {
    route,
    description,
    imagePath: ogImagePath(route),
    imageAlt: `${card.title}: ${card.leads.join(' ')}${rows === undefined ? '' : ` (${rows})`}`,
    card,
  };
```

Base.astro는 [`<title>`](src/layouts/Base.astro#L74), [description](src/layouts/Base.astro#L79)과 공유 태그를 씁니다([L85-L87](src/layouts/Base.astro#L85-L87)):

```astro
    <meta property="og:title" content={pageTitle} />
    <meta property="og:description" content={meta.description} />
    <meta property="og:image" content={imageUrl} />
```

### 응답 저장과 새 에디션 다시 읽기

수집은 응답을 `data` 브랜치의 `raw/{주}/`에 JSON으로 저장해 `bundle.json`에 적고, 실패는 기록만 남깁니다(`storeResponse`, [L268-L275](src/pipeline/store-writer.ts#L268-L275)):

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

갱신은 월~토 05:10(KST) 예약과 수동 실행입니다([L8-L11](.github/workflows/refresh.yml#L8-L11)):

```yaml
on:
  schedule:
    - cron: '10 20 * * 0-5'
  workflow_dispatch:
```

예약 실행은 `REFRESH_ENABLED`가 `'true'`일 때만 돌아갑니다([L33](.github/workflows/refresh.yml#L33)). 수집은 [`readRuns`](src/pipeline/prefetch.ts#L325-L335)로 새 에디션이 나왔는지 확인해 받고, 저장본이 바뀌면 저장본만 다시 읽어 계산하고 배포합니다.

### 질문마다 따로 열리는 주소

빌드는 질문마다 `/q/{질문}/` 화면을 만들어 질문 93개에 주소 93개가 생기고, `/c/{카테고리}/`와 `/b/{브랜드}/{카테고리}/`도 따로 열립니다([L52-L57](src/pages/q/[slug].astro#L52-L57)):

```ts
export function getStaticPaths() {
  return (getAudit()?.questions ?? []).map((label) => ({
    params: { slug: label.questionSlug },
    props: { label },
  }));
}
```

### 느림, 결과 없음, 실패

검색 상태 블록은 모두 첫 HTML에 있습니다([전체](src/components/QuestionSearch.astro#L43-L97)). 목록이 3초(`SLOW_AFTER_MS`) 안에 오지 않으면 느림입니다([L131-L136](src/components/search-client.ts#L131-L136)):

```ts
    const slowTimer = setTimeout(() => {
      if (phase === 'loading') {
        phase = 'slow';
        render();
      }
    }, SLOW_AFTER_MS);
```

8초(`INDEX_TIMEOUT_MS`) 초과, HTTP 오류, 다른 형식의 응답이면 실패입니다([L137-L144](src/components/search-client.ts#L137-L144)):

```ts
    fetchIndexJson(path)
      .then((body) => {
        index = QuestionSearchIndexSchema.parse(body);
        phase = 'ready';
      })
      .catch(() => {
        phase = 'failed';
      })
```

실패 블록([L86-L93](src/components/QuestionSearch.astro#L86-L93)):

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

결과 없음 블록([`QuestionSearch.astro` L75-L85](src/components/QuestionSearch.astro#L75-L85)):

```astro
    <div data-search-state="empty" hidden>
      <p class="state">
        ‘<b data-search-word></b>’ 낱말이 들어간 질문은 이번 에디션에 없어요. 낱말을 줄여 보거나
        아래 질문 목록에서 골라 주세요.
      </p>
      <p class="state">
        <a class="state__go" href={listHref}>
          질문 목록으로 가기
        </a>
      </p>
    </div>
```

e2e: [불러오는 중과 느림](tests/e2e/landing.spec.ts#L105-L123), [실패와 다시 시도](tests/e2e/landing.spec.ts#L125-L135), [결과 없음](tests/e2e/landing.spec.ts#L137-L144). 캡처는 [화면 상태 캡처](#화면-상태-캡처)에 있습니다.

### 제목과 설명 예

질문 화면은 제목에 그 질문 문장을 쓰고, [`questionLabelMeta`](src/og/page-meta.ts#L507-L529)가 그 질문의 설명과 공유 그림을 만듭니다. 카테고리(`categoryMeta`), 브랜드(`brandMeta`), `/about`, `/copied/` 같은 다른 화면도 각자의 함수가 있습니다. 질문 화면 설명은 질문 문장과 그 질문의 인용 페이지 수, 표시 수, 거의 같은 문장 쌍 수로 만듭니다([`src/og/page-meta.ts` L490-L497](src/og/page-meta.ts#L490-L497)):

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

질문 화면 머리의 출처 줄은 답변 수와 인용 수 뒤에 '원 질문'을 둡니다(960px보다 좁으면 출처 줄 아래 한 줄, [L5205-L5207](src/styles/global.css#L5205-L5207)). [질문 화면 L130-L139](src/pages/q/[slug].astro#L130-L139):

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

'원 질문'은 첫 화면 결과의 질문 제목 옆([LandingResult.astro](src/components/LandingResult.astro#L189), 960px보다 좁으면 [숨기고](src/styles/global.css#L5197-L5201) 출처 줄의 GenRank.com이 같은 페이지를 엽니다), 질문 찾기 결과와 질문 목록의 줄마다, `/copied/`, `/changes/`, `/one-list/`의 항목마다 붙고, '원 브랜드'는 브랜드 이름 옆([BeforePaying.astro](src/components/BeforePaying.astro#L163))과 브랜드 화면 머리에, '원 카테고리'는 카테고리 이름 옆과 카테고리 화면 머리에 있습니다. 모두 새 탭으로 열립니다.

### 새 에디션 반영

새 에디션 확인은 [`readRuns`](src/pipeline/prefetch.ts#L325-L335)가 합니다. [Prefetch](.github/workflows/refresh.yml#L76-L83) 단계가 새 에디션 응답을 받고 [Commit raw data](.github/workflows/refresh.yml#L85-L117) 단계가 `data` 브랜치에 올리며, 아래 코드가 배포하기로 정하면 다시 계산, 빌드, e2e, 배포가 이어집니다([`.github/workflows/refresh.yml` L129-L137](.github/workflows/refresh.yml#L129-L137)):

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

- 인용이 있는 AI 답변 531개 중 최소 79개(14.9%)가 협찬·제휴 표시가 있는 페이지를 하나 이상 인용했습니다. 12월 20일 에디션은 488개 중 최소 85개였습니다.
- 카테고리별로는 매트리스가 47개 중 최소 22개로 가장 높고, 외식 프랜차이즈가 61개 중 최소 2개로 가장 낮습니다.
- 답변 문장이 인용 페이지 문장과 거의 같은 쌍은 최소 131쌍이고, 그중 최소 13쌍(질문 8개)은 표시가 있는 페이지의 문장입니다.
- 12월 20일 에디션과 비교하면 질문 93개 중 56개에서 표시 페이지나 그 페이지를 인용한 답변이 바뀌었고, 새로 인용된 표시 페이지는 최소 65곳입니다.

## 디자인

잉크 한 색, 링크와 버튼의 파랑 한 색, 회색 막대만 쓰고, 1px 가는 줄과 표, 검은 틀의 성분표로 나눕니다([설명](src/styles/global.css#L1-L8), [토큰](src/styles/global.css#L58-L71), [가는 줄](src/styles/global.css#L73-L74)). `src/`에는 `gradient`, `box-shadow`, `text-shadow`, `backdrop-filter`가 없고([검사](tests/unit/design-rules.test.ts#L44-L58), 화면 [검사](tests/e2e/design-rules.spec.ts#L1-L67)), `global.css`와 `public/` SVG에서 채널 차가 25를 넘는 색은 그 파랑 하나이고, 토큰 밖에 쓴 색은 검정, 흰색, 회색 9가지입니다([검사](tests/unit/design-rules.test.ts#L60-L236), [목록과 이유](tests/unit/design-rules.test.ts#L147-L161)). 화면에 이모지는 쓰지 않고([검사](tests/unit/design-rules.test.ts#L238-L263)), 옆줄은 1px 회색뿐입니다([검사](tests/unit/design-rules.test.ts#L265-L298)). 협찬 표시는 빨강 같은 상태 색 대신 문구 원문과 줄 긋기로 드러냅니다.

- 성분표: 식품의 영양정보 표 비율(틀 2.2%, 머리띠 24%, 줄 간격 10.4%)로 그려 사는 사람이 이미 읽을 줄 아는 모양입니다([L462-L468](src/styles/global.css#L462-L468)). 비율 열은 고정폭 숫자로 오른쪽 정렬합니다([L625-L631](src/styles/global.css#L625-L631)).

토큰 표: 390px 값(960px부터 1.2배), 대비는 바탕 #f9fafa 기준입니다.

| 토큰 | 값 | 쓰는 곳 | 코드 |
|---|---|---|---|
| `--font-sans` | Pretendard Variable(대체 글꼴 Apple SD Gothic Neo, Malgun Gothic) | 본문, 성분표, 버튼 | [L10-L30](src/styles/global.css#L10-L30), [L76-L79](src/styles/global.css#L76-L79) |
| `--font-hed` | Noto Serif KR 900 | 사이트 이름, 화면 제목, 960px부터 첫 화면이 아닌 페이지의 제목 아래 줄, 8주 내내 먼저 말한 브랜드 이름 | [L678-L686](src/styles/global.css#L678-L686) |
| `--small`, `--table` | 13.33px, 줄 간격 1.44 | 출처 줄, 보조 버튼, 표 | [L44-L49](src/styles/global.css#L44-L49), [L103-L112](src/styles/global.css#L103-L112) |
| `--text` | 16px, 줄 간격 1.6(긴 글), 1.44(한 줄) | 읽는 글 | [L2967-L2971](src/styles/global.css#L2967-L2971), [L3977-L3981](src/styles/global.css#L3977-L3981) |
| h1 | 명조 23.04px(첫 화면, `--scale2`), 33.18px(다른 화면), 줄 간격 1.2(질문 화면 제목 1.1) | 첫 화면은 390px에서 세 줄 | [L3293-L3303](src/styles/global.css#L3293-L3303), [L1449-L1457](src/styles/global.css#L1449-L1457) |
| 결과 질문 | 700, 19.2px, 줄 간격 1.2 | 첫 화면 결과 | [L3744-L3750](src/styles/global.css#L3744-L3750) |
| `--scale-2`…`--scale5` | 1.2배: 11.11, 13.33, 16, 19.2, 23.04, 27.65, 33.18, 39.81px | 바닥글 12px, 14px와 성분표 제목, 줄 밖 모든 글자 | [L35-L42](src/styles/global.css#L35-L42) |
| `--spacing-2`…`--spacing3` | 4.63, 9.26px, 16px부터 1.44배: 16, 23.04, 33.18, 47.78px | 블록 사이 | [L51-L56](src/styles/global.css#L51-L56) |
| 가장자리 | 24px, 768px부터 48px(960px부터 57.6px), 1408px부터 가운데 70.16rem | | [L165-L180](src/styles/global.css#L165-L180) |

| 색 | 값 | 역할, 대비 |
|---|---|---|
| `--gray-80` | #303030 | 본문 글, 질문 화면 제목, 12.62:1 |
| `--gray-90` | #1b1b1b | 첫 화면 제목, 결과 질문, 눌린 칩 바탕, 16.47:1 |
| `--gray-60` | #5e5e5e | 보조 설명, 6.20:1 |
| `--text-meta` | #707070 | 작은 보조 글, 4.74:1(줄무늬 위 4.54:1, 흰색 위 4.95:1). 처음 고른 #777777은 4.28:1 |
| `--blue-70` | #006997 | 링크와 주 버튼, 5.79:1, 버튼 흰 글자 6.06:1 |
| `--gray-40` | #919191 | 목록 표지, 화살표, 테두리, 꺼진 칩, 3.01:1(낱말 글자에는 안 씀) |
| `--gray-10`, `--gray-20`, `--cool-10`, `--cool-30` | #e2e2e2, #c6c6c6, #dee3e6, #9eadb6 | 1px 줄, 막대, 머리띠 메뉴 글자(#c6c6c6, 검정 위 12.29:1) |
| `--color-bg`, `--color-zebra` | #f9fafa, #f5f5f5 | 바탕, 표 줄무늬 |
| 머리띠, 바닥글 | #fff/#000, #92908b/#111110 | 머리띠와 성분표 띠 21:1, 바닥글 5.92:1 |

색 코드: 토큰 [L58-L71](src/styles/global.css#L58-L71), 주 버튼 [L455-L460](src/styles/global.css#L455-L460), 머리띠 [L235-L238](src/styles/global.css#L235-L238), 바닥글 [L1383-L1388](src/styles/global.css#L1383-L1388).

끊는 지점: 340, 360, 376, 400, 480px은 [휴대폰 화면](#휴대폰-화면)에, 768, 1408px은 가장자리 줄에 코드가 있고, 그 밖은 600([L3346](src/styles/global.css#L3346)), 960(두 칸, [L83](src/styles/global.css#L83)), 1088([L3316](src/styles/global.css#L3316)), 1248([L1746](src/styles/global.css#L1746)), 1280px([L1015](src/styles/global.css#L1015))입니다.

## 휴대폰 화면

첫 화면의 '표시 직접 찾아보기'는 매트리스 칩에서 pricepick.shop 글을 새 탭에 열고, 돌아오면 다녀오는 데 걸린 시간을, 찾았어요를 누르면 그 글을 단 네이버 AI 브리핑 답변에 협찬·광고·제휴 같은 말이 없었다는 것을 보여 줍니다([e2e](tests/e2e/find.spec.ts#L217-L306)).

960px보다 좁으면 한 칸이고([토큰](src/styles/global.css#L32-L81)), 첫 화면은 제목, 칩, 첫 칩의 결과, 질문 찾기, 성분표 순입니다([index.astro](src/pages/index.astro#L165-L208)). 결과는 첫 HTML에 펼쳐져 있고 칩을 누르면 같은 자리에서 바뀝니다([e2e](tests/e2e/landing.spec.ts#L203-L236)). 결과 안은 질문, 표시 수와 찾은 표시 문구 한 줄, 질문 93개 전체의 표시 낱말 줄, 출처 줄, 줄을 채운 '표시 직접 찾아보기', 지켜보기 버튼과 지켜보면 알려 줄 것, 접힌 요약 한 줄, (열어 볼 곳이 있으면) 확인 블록 순입니다([LandingResult.astro](src/components/LandingResult.astro#L184-L458)). 두 브랜드와 주의 줄(자기 사이트를 인용한 답변 줄이 있으면 그 아래), '결제 전에 할 일', 꼽힌 이름 줄, 지난 에디션과 비교한 줄, 링크 복사 버튼은 그 요약을 열어야 보입니다([L289-L418](src/components/LandingResult.astro#L289-L418)). 잰 값은 [검증](#검증) 끝의 표에 있습니다.

- 모든 휴대폰 너비: 첫 화면 제목은 390px에서 세 줄, 결과 질문은 두 줄까지 보입니다([L4620-L4630](src/styles/global.css#L4620-L4630)). 검색 입력 글자는 16px라 휴대폰 브라우저가 확대하지 않습니다([L3547-L3560](src/styles/global.css#L3547-L3560)).
- 누르는 높이 44px: 버튼([L4808-L4846](src/styles/global.css#L4808-L4846)), 칩([L3434-L3455](src/styles/global.css#L3434-L3455)), 접힌 요약과 그 안의 할 일 링크([L4694-L4704](src/styles/global.css#L4694-L4704), [L4745-L4751](src/styles/global.css#L4745-L4751)), 두 브랜드 링크([L3811-L3821](src/styles/global.css#L3811-L3821)), 접은 그림의 요약 줄([L4087-L4102](src/styles/global.css#L4087-L4102)), 검색 결과마다 두 줄([L3648-L3675](src/styles/global.css#L3648-L3675)), 질문 화면의 버튼 줄([L5425-L5437](src/styles/global.css#L5425-L5437))과 바뀐 줄 요약([L5339-L5349](src/styles/global.css#L5339-L5349)), 다시 묻기 링크([L1512-L1548](src/styles/global.css#L1512-L1548)).
- 가로로 밀리지 않음: 본문은 낱말 단위로 줄을 바꾸고 긴 낱말, 브랜드 이름, 경로 끝의 질문은 끊고([L103-L112](src/styles/global.css#L103-L112), [L3951-L3953](src/styles/global.css#L3951-L3953), [L305-L310](src/styles/global.css#L305-L310)), 480px보다 좁으면 경로가 여러 줄로 내려갑니다([L314-L319](src/styles/global.css#L314-L319)). 옆으로 넘기는 것은 `/about`, `/status`의 넓은 표 상자뿐입니다([L3052-L3055](src/styles/global.css#L3052-L3055)). 320, 360, 390px에서 모든 화면이 접힌 내용을 펼쳐도 넘치지 않는지 [e2e](tests/e2e/question-page.spec.ts#L1131-L1157)가 검사합니다.
- 390px: 칩 다섯 개가 한 줄입니다. 요약을 열면 '남는 인용 페이지'와 두 브랜드는 들어가면 한 줄(44px), 아니면 두 브랜드가 함께 아랫줄로 가고 설명은 각 브랜드 아래입니다([L3890-L3959](src/styles/global.css#L3890-L3959)). 답변 문장과 페이지 문장은 좌우 두 칸입니다.
- 360px: 376px보다 좁으면 칩 사이와 안쪽 여백을 줄여 다섯 개를 한 줄에 두고([L3472-L3483](src/styles/global.css#L3472-L3483)), 누가 언제 쓰는지 줄을 13.33px로 줄이고([L3338-L3343](src/styles/global.css#L3338-L3343)), 함께 인용 그림의 눈금 설명 앞부분을 뺍니다([L4250-L4262](src/styles/global.css#L4250-L4262)). 400px까지는 메뉴 링크 여백을 줄여 세 링크를 한 줄에 44px로 둡니다([L5307-L5322](src/styles/global.css#L5307-L5322)).
- 320px: 360px보다 좁으면 칩 간격을 더 줄이고([L3485-L3493](src/styles/global.css#L3485-L3493)), 메뉴의 '계산 방법'은 바닥글로만 두고([L5300-L5305](src/styles/global.css#L5300-L5305)), 340px보다 좁으면 두 문장 칸을 위아래로 놓습니다([L5010-L5021](src/styles/global.css#L5010-L5021)).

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
| 화면에서 끝내는 다음 행동 | 표시 직접 찾아보기 [FindAction.astro](src/components/FindAction.astro), [`findSources`](src/components/find-view.ts#L87-L101), [`awayClass`](src/components/find-record.ts#L199-L203), [`checkReturn`](src/components/find-client.ts#L315-L341), 확인 [`landingCheck`](src/components/landing-check.ts#L29-L95), [`remainingAfterCheck`](src/components/page-seen.ts#L261-L271), [BeforePaying.astro](src/components/BeforePaying.astro#L244-L444), [`brandStarts`](src/analysis/brand-starts.ts#L183-L209), [`landingStartSentence`](src/components/brand-since.ts#L79-L117), [`watchRows`](src/components/watch.ts#L292-L322) | [찾기](tests/e2e/find.spec.ts#L217-L306), [확인](tests/e2e/landing.spec.ts#L1934-L1973), [지켜보기](tests/e2e/landing.spec.ts#L1450-L1577) |

## 화면 상태

질문 찾기의 상태 블록은 모두 첫 HTML에 있고([QuestionSearch.astro](src/components/QuestionSearch.astro#L43-L97)), [`mountQuestionSearch`](src/components/search-client.ts#L94-L168)가 단계를 바꿉니다.

- 불러오는 중, 느림, 실패: 목록이 오기 전에는 막대 셋, 3초가 지나면 '오래 걸리고 있어요.'와 목록 링크, 8초가 지나거나 HTTP 오류나 형식이 다른 응답([Zod 검사](src/components/search-client.ts#L137-L141))이면 '다시 시도' 버튼을 보입니다.
- 같은 문장 없음: 거의 같은 문장이 없는 칩은 그렇다고 쓰고, [`fallbackPages`](src/components/landing-result.ts#L423-L439)가 고른 표시 페이지(없으면 가장 많이 인용된 페이지)를 문구와 함께 놓습니다([LandingResult.astro](src/components/LandingResult.astro#L543-L580)).
- 읽지 못한 페이지: 성분표의 '열리지 않음', '확인하지 않음'과 이유별 줄은 [`factsLines`](src/components/label-view.ts#L99-L146), 그 수를 세지 않는다는 설명은 [`factsCaption`](src/components/label-view.ts#L153-L182), 브랜드 줄의 '읽지 못해 세지 못한 페이지 N곳'은 [`unreadLine`](src/components/question-top.ts#L187-L191)이 씁니다.
- 에디션이 오래됨: 빌드 때 더 새 에디션을 보았거나 9일(`STALE_AFTER_DAYS`)이 지났으면 띠를 HTML에 넣고([Base.astro](src/layouts/Base.astro#L113-L134)), 아니면 방문자 시계로 9일이 지나면 켭니다. 보이는 에디션의 주가 [`FINAL_EDITION_WEEK`](src/config/collection.ts)와 같으면 두 띠 모두 늦어짐 대신 이 사이트의 주간 수집을 그 에디션을 끝으로 마쳤다고 적고, `/status`의 상태 줄과 공유 그림은 에디션 나이와 상관없이 수집 종료라고 적습니다.
- 스크립트 꺼짐: `js` 클래스가 없으면 [global.css](src/styles/global.css#L5263-L5272)가 스크립트 버튼을 숨기고 검색을 못 쓴다고 적습니다. 질문 화면은 줄 긋기 없이 모든 문장을 보이고 그렇다고 적습니다([FilterToggle.astro](src/components/FilterToggle.astro#L70-L74)).
- 내 확인 기록과 저장 막힘: 누르면 [`mountPageSeen`](src/components/question-client.ts#L378-L441)이 버튼을 눌린 모양으로 하고 다시 셉니다. 저장이 막히면 확인 기록은 화면을 닫으면 사라진다고 적고([`questionSeenLine`](src/components/page-seen.ts#L167-L194)), 지켜보기는 쓸 수 없다고 말합니다([landing-client.ts](src/components/landing-client.ts#L237-L240)).
- 수집 중 API 오류: [`runRequest`](src/genrank/client.ts#L407-L431)는 `429`에 `Retry-After`만큼, `503`에 점점 길게 기다려 다시 묻고, [`sealIfComplete`](src/pipeline/store-writer.ts#L287-L303)는 그런 응답이 남은 주를 닫지 않아 화면은 마지막 에디션에 머뭅니다. [`prefetchExitCode`](src/pipeline/prefetch.ts#L632-L648)는 작업을 실패로 남기고, `/status`는 [`summarizeLedger`](src/components/data-status.ts#L48-L73)가 센 수를 보입니다.

## 다시 찾아올 이유

- '이 질문 지켜보기'는 이 기기(localStorage)에만 저장하고 어디로도 보내지 않습니다. 다음에 첫 화면을 열면 지켜보는 질문이 위로 올라오고, 새 에디션에서 두 브랜드가 또 꼽혔는지 적고, 브랜드 없이 저장한 질문은 수가 바뀌면 '바뀌었어요'를 붙입니다. `/about#device`에서 지웁니다([e2e](tests/e2e/landing.spec.ts#L1450-L1505)).
- `/changes/`는 표시 페이지가 늘거나 준 질문을 두 에디션의 수와 함께 나열하고, `/rss.xml`은 에디션마다, 바뀐 질문마다 한 항목을 냅니다.

## 무엇을 보여 주나

화면의 숫자는 GenRank.com 답변과 인용 페이지를 바탕으로 이 사이트가 계산한 값이며 GenRank 점수가 아닙니다. 모든 숫자에는 '자체 계산'과 출처 줄이 붙고, 데이터 블록마다 원 페이지 링크('원 질문', '원 카테고리', '원 브랜드')가 있습니다. 공유 그림은 1200x630 PNG입니다(`src/pages/og/[...path].png.ts`).

1. 성분표: 질문마다 인용 페이지 하나를 맞는 첫 줄 하나에 넣습니다. 협찬·제휴 표시가 있음 / 추천된 브랜드 쪽 페이지(이름 일치) / 제휴 링크만 있음 / 글자로 된 표시를 찾지 못함 / 열리지 않음 / 확인하지 않음(이유와 함께). 오래된 글과 거의 같은 문장 쌍은 따로 셉니다(`src/analysis/label-class.ts`).
2. 브랜드 줄: 답변에 나온 브랜드마다 그 이름이 나온 인용 페이지를 표시 있음, 이 브랜드 쪽, 다른 브랜드 쪽, 표시 못 찾음, 읽지 못함으로 셉니다. 이름이 나온 읽은 페이지가 2곳 이상이고 모두 표시가 있거나 그 브랜드 쪽(표시 1곳 이상)인 브랜드 줄은 1,575줄 중 12줄이고, 이 줄에는 표시가 그 브랜드의 협찬이라는 뜻은 아니라는 말을 붙입니다(`src/analysis/brand-support.ts`).
3. 내 확인 기록: 위에 적은 '표시 봤어요', '표시 못 봤어요' 기록입니다. 누른 버튼을 다시 누르면 지워지고, 접힌 나머지 페이지에서 누른 것은 따로 세며, 이 기기(localStorage)에만 저장하고 어디로도 보내지 않습니다([`src/components/page-seen.ts`](src/components/page-seen.ts), [e2e](tests/e2e/question-page.spec.ts#L632-L878)).
4. 거의 같은 문장: 답변 문장이 표시가 있는 페이지의 문장과 거의 같으면 두 문장을 나란히 놓고 그 페이지의 표시 문구와 유사도를 함께 보여 줍니다. 에디션의 이런 쌍은 `/copied/` 한 화면에 유사도 순으로 모읍니다(`src/pages/copied.astro`). AI 서비스별 쌍 수는 측정한 그대로 적고 순위를 매기지 않습니다.
5. 협찬 빼고 보기: 그런 문장과, 인용한 페이지가 모두 표시가 있는 답변에 줄을 긋고(지우지 않음), 같은 버튼이 인용 페이지 목록에서 표시 페이지를 접으며, 무엇이 가려지는지(문장, 답변, 페이지 수)를 먼저 알려 줍니다.
6. 표시 낱말: 표시가 있는 페이지를 인용한 답변마다 답변 글에 협찬·광고·제휴 같은 말이 있는지를 질문 화면의 답변 머리에 한 줄로 적고(`src/components/AnswerBlock.astro`), 질문 화면 밖에서도 셉니다. 첫 화면에서는 거의 같은 문장 비교의 답변 이름 옆에 '협찬·광고·제휴 같은 말 없음'을 붙이고, 이번 에디션에서 찾은 것 줄에 카테고리 수(매트리스: 표시 페이지를 인용한 답변 22개 중 최소 16개)를 이어 씁니다(`src/components/landing-finding.ts`). `/about#answer-words`는 낱말 목록, 전체 수(79개 중 최소 58개)와 AI 서비스별 수(네이버 AI 브리핑 22개 중 최소 19개, Claude 18개 중 최소 11개 등)를 보여 줍니다(`src/pages/about.astro`). 낱말을 글자로 찾을 뿐이라 답변의 뜻은 판단하지 않습니다(`src/components/answer-words.ts`).
7. 8주 기록: 질문 화면의 인용 페이지 목록에서 표시가 있는 페이지마다 최근 8주 중 같은 질문의 답변이 그 페이지를 인용한 주를 여덟 칸으로 채우고 '8주 중 N주 인용 · 답변 M개'를 적습니다. 예를 들어 '스프링 매트리스 좋은 브랜드 추천해 줘'에서 Claude는 표시가 있는 reviewpro.co.kr 페이지를 8주 모두 인용했습니다(`src/components/cited-weeks-view.ts`). 카테고리 화면에는 가장 많은 주에 인용된 표시 페이지 한 줄을 둡니다.
8. 같은 브랜드를 8주 내내 먼저 말한 AI: 질문 93개 중 36개에서 한 AI 서비스가 8주 내내 같은 브랜드를 먼저 말했고, 질문 화면은 그 서비스가 8주 동안 인용한 페이지 수(주소 기준)와 두 주 이상, 네 주 이상 인용한 페이지 수(최소)를 적습니다. 예: '모션베드 괜찮은 브랜드 추천해 줘'에서 구글 AI 개요는 템퍼를 8주 내내 먼저 말했고, 페이지 54곳(주소 기준)을 인용했으며 두 주 이상 인용한 곳은 최소 10곳입니다(`src/components/steady-view.ts`).
9. 함께 인용: 같은 질문에서 AI 두 곳 이상이 함께 인용한 페이지를 셉니다. 질문 93개에서 각각 센 인용 페이지 2,551곳 중 최소 137곳입니다(`src/analysis/agreement.ts`). 0곳은 손으로 확인한 질문에서만 0곳으로 쓰고(`src/components/data/shared-zero-checks.json`), 그 밖에는 '찾지 못했어요'로 씁니다.
10. GenRank.com을 인용한 답변: `/genrank-cited/`가 에디션별 수(11월 8일 0개에서 12월 27일 47개), 그중 GenRank.com 페이지가 첫 번째 인용인 답변(47개 중 37개), AI 서비스 여섯 곳을 합한 수(출처를 단 답변 531개 중 56개, 질문 93개 중 50개), GenRank.com을 이름으로 말한 답변 문장 4개를 보여 줍니다. 질문 화면의 답변과 카테고리 화면에도 한 줄씩 붙이고, 협찬 표시 수와 섞지 않습니다(`src/components/genrank-cited-view.ts`).

## 화면 캡처

실제 데이터(2026년 12월 27일 에디션, 출처: GenRank.com, 수는 자체 계산) 빌드를 headless Chromium에서 찍었습니다. 휴대폰은 너비 390px(배율 2), 한 장만 320px입니다.

| 첫 화면 | 확인 블록 | 질문 화면 위쪽 |
|---|---|---|
| ![390px 첫 화면으로, 매트리스 질문의 '36곳 중 최소 7곳에 표시', pricepick.shop 문장, 질문 93개 전체의 '답변 79개 중 최소 58개' 줄, 출처 줄, 줄을 채운 '표시 직접 찾아보기' 버튼, 지켜보기 버튼과 지켜보면 알려 줄 것, 접힌 '두 브랜드와 할 일 4가지 더 보기'가 보입니다.](.github/readme/phone-landing.png) | ![390px 학습지 확인 블록에서 tilnote.io의 '표시 봤어요'를 누르자 777영어학습지가 6곳에서 5곳으로 다시 세어졌습니다.](.github/readme/phone-landing-check.png) | ![390px 밀키트 질문 위쪽으로, 경로, 제목, 출처 줄, 바뀐 줄 요약, '표시 직접 찾아보기'와 '할 일 3가지', youtube.com 문장, 버튼 셋과 성분표 위쪽이 보입니다.](.github/readme/phone-question-top.png) |
| 첫 화면(390px): 제목은 Noto Serif KR 900, 23.04px로 세 줄, 결과 질문은 Pretendard 700, 19.2px, 출처 줄은 13.33px 회색 #5e5e5e입니다. 파랑은 '표시 직접 찾아보기' 버튼과 링크의 #006997 한 색입니다. | 확인 블록(390px): 페이지 목록은 흰 바탕에 1px #e2e2e2 테두리, 페이지 글은 Pretendard 16px(줄 간격 1.44)이고, 누른 '표시 봤어요'는 #1b1b1b 바탕에 흰 글자와 체크 표시로 바뀝니다. | 질문 화면 위쪽(390px): 제목은 Noto Serif KR 900 33.18px, 경로는 13.33px(첫 칸 '질문 목록'만 명조 16px), 본문 바탕은 #f9fafa입니다. |

| 화면 | 휴대폰에서 정한 것 |
|---|---|
| 위 첫 화면 캡처 | 칩마다 표시가 있는 인용 페이지가 하나 이상인 질문을 고르고, 표시 페이지와 거의 같은 답변 문장이 있는 질문을 먼저 고르며, 찾은 표시 문구 한 줄을 버튼 줄 위에 둡니다. 출처와 에디션 줄은 모든 너비에서 버튼 줄 바로 위이고, 나머지는 접힌 요약 하나에 넣습니다. 0곳은 손으로 확인한 질문에서만 0곳으로 쓰고, 그 밖에는 '찾지 못했어요'로 씁니다. |
| 위 확인 블록 캡처 | 결과의 접힌 요약 바로 아래에서 남는 인용 페이지를 열고 누르면 그 자리에서 브랜드마다 다시 셉니다. 기록은 질문 화면과 같습니다. |
| <img src=".github/readme/phone-landing-watch.png" alt="390px 첫 화면 맨 위에 지켜보는 매트리스 질문 줄이 '베스트슬립 이번에도 꼽힘 (AI 2곳) · 이케아 답변 글에만 나옴 · 자체 계산'과 질문 링크, 출처 줄로 보이고 그 아래 칩과 결과가 이어집니다." width="240"> | 12월 13일 에디션에 두 브랜드를 지켜보기로 저장해 둔 상태로 연 12월 27일 첫 화면입니다. 브랜드마다 이번에도 꼽혔는지, 답변 글에만 나오는지, 그 이름으로는 없는지를 맨 위에 적고, 저장은 이 기기에만 합니다. |
| <img src=".github/readme/phone-find-idle.png" alt="390px 매트리스 결과로, 제목, 표시 수, pricepick.shop 문장, 질문 93개 전체의 표시 낱말 줄, 출처 줄 아래 줄을 채운 '표시 직접 찾아보기', 지켜보기 버튼, 지켜보면 알려 줄 것, 접힌 '두 브랜드와 할 일 4가지 더 보기'가 보입니다." width="240"> <img src=".github/readme/phone-find-returned.png" alt="48초 뒤 돌아온 같은 결과로, 문장 한 줄, 질문 93개 전체의 표시 낱말 줄, 출처 줄 아래 '다녀오는 데 48초 걸렸어요', 찾던 문장 '이 포스팅은 네이버 쇼핑 커넥트 활동의 일환으로, 판매 발생 시 수수료를 제공받습니다.', 'pricepick.shop · 12월 27일 에디션에 읽은 문장', '찾았어요', '못 찾았어요', '다시 열기'와 걸린 시간에 글이 뜨는 시간과 읽은 시간이 들어 있다는 줄이 보입니다." width="240"> <img src=".github/readme/phone-find-found.png" alt="'찾았어요'를 누른 뒤로, '48초 만에 찾았어요.', 이 글을 출처로 단 네이버 AI 브리핑 답변에는 협찬·광고·제휴 같은 말이 없었다는 줄, 같은 질문의 답변이 최근 8주 중 7주 인용했다는 줄, 출처 줄, '다음 글 찾아보기 (7곳 중 2번째)'와 '기록 보내기', '내 기록 · 찾은 표시 1곳 · 가장 오래 걸린 글 48초 · 이 기기에만 저장돼요 · 지우기'가 보입니다." width="240"> | 버튼 줄의 '표시 직접 찾아보기'는 인용 페이지를 새 탭에 열고, 돌아오면 그 자리에 걸린 시간과 찾던 문장을 둡니다. 찾았어요를 누르면 그 글을 단 답변의 낱말, 다음 글, 기록 보내기가 이어집니다. 걸린 시간은 브라우저 시계를 48초 앞당겨 찍었습니다. |
| <img src=".github/readme/phone-landing-switch.png" alt="390px 첫 화면에서 '협찬 빼고 보기'를 켠 모습으로, 왼쪽 칸의 줄 그은 Claude 답변 문장과 오른쪽 칸의 reviewpro.co.kr 문장, 쿠팡파트너스 표시 문구, 유사도 0.89가 나란히 보입니다." width="240"> | 두 문장을 좌우로 나란히 두고 340px보다 좁을 때만 위아래로 놓습니다. 켜고 끌 때 문장 자리가 움직이지 않고, 줄 그은 문장도 읽을 수 있습니다. |
| <img src=".github/readme/phone-brands.png" alt="390px 모션베드 질문의 브랜드 줄로, 템퍼(AI 5곳)와 일룸(AI 4곳)마다 말한 AI, 8주 동안 꼽은 AI 줄, 센 인용 페이지 수, 표시를 못 찾은 페이지 셋과 페이지마다 '표시 봤어요', '표시 못 봤어요' 버튼이 보입니다." width="240"> | 고르기 전에는 AI 서비스가 가장 많이 말한 두 브랜드가 첫 HTML에 펼쳐져 있고, 표시를 못 찾은 페이지를 제목 링크로 셋까지 펼칩니다. 어느 브랜드가 낫다는 말은 하지 않습니다. 고른 브랜드는 주소(`#b=`)에 담깁니다. |
| <img src=".github/readme/phone-check-record.png" alt="390px 스프링 매트리스 질문의 시몬스 줄로, 첫 페이지의 '표시 봤어요'만 눌려 어둡게 칠해지고 아래 줄이 '먼저 볼 3곳 중 1곳 확인 · 표시 본 곳 1곳 · 못 본 곳 0곳'으로 바뀐 모습입니다." width="240"> | 누른 버튼은 어둡게 칠하고 체크 표시를 붙이며, 같은 브랜드 줄 끝의 '먼저 볼 N곳 중 M곳 확인'을 바로 다시 셉니다. 먼저 볼 곳을 모두 누르면 '먼저 볼 N곳 확인 끝'이 되고, 접힌 페이지에서 누른 것은 따로 셉니다. 누른 것은 이 기기에만 남습니다. |
| 위 질문 화면 위쪽 캡처 | 질문, 바뀐 줄, 버튼 줄을 성분표보다 위에 둡니다. 표시를 찾아볼 글이 있으면 '표시 직접 찾아보기'가 첫 줄을 채우고 옆에 '할 일 N가지'를 두며, 없으면 할 일 버튼만 화면 너비로 채웁니다. 바뀐 줄은 휴대폰에서 한 줄 요약과 '더 보기'로 접고 960px부터 펼칩니다. |
| <img src=".github/readme/phone-question-steps.png" alt="390px 밀키트 질문의 '결제 전에 할 일' 세 단계로, 프레시지와 컬리의 남기기 버튼, 줄을 채운 '협찬 빼고 보기', 질문 복사와 모아 보기 버튼, 한 줄에 놓인 다시 묻기 링크 넷이 보입니다." width="240"> | 단계는 이 질문의 결과로 만들고, 1단계 문장과 상태 줄은 이 질문에서 실제로 바뀌는 것만 셉니다. 단계 안 버튼은 높이 44px입니다. |
| <img src=".github/readme/phone320-landing.png" alt="320px 첫 화면으로, 메뉴 둘, 네 줄 제목, 한 줄의 칩 다섯 개, 매트리스 결과의 표시 수, pricepick.shop 문장, 질문 93개 전체의 표시 낱말 줄, 출처 줄, 줄을 채운 '표시 직접 찾아보기', 지켜보기 버튼과 지켜보면 알려 줄 것의 네 줄 중 세 줄이 보입니다." width="240"> | 칩 다섯 개는 320px까지 한 줄이고, 메뉴의 '계산 방법'은 바닥글로 옮깁니다. 가로 스크롤은 없습니다. |

### 화면 상태 캡처

너비 390px로 찍었습니다.

| 상태 | e2e 검사 | 캡처 |
|---|---|---|
| 불러오는 중, 느림 | `tests/e2e/landing.spec.ts` "loading, then slow after three seconds, then results" | <img src=".github/readme/state-loading.png" alt="검색칸에 '매트리스'를 넣은 뒤 막대 셋과 '질문 목록을 불러오고 있어요.'가 보이는 불러오는 중 상태입니다." width="160"> <img src=".github/readme/state-slow.png" alt="3초가 지나 '오래 걸리고 있어요. 아래 질문 목록에서 바로 고를 수 있어요.'와 '질문 목록으로 가기' 링크가 보이는 느림 상태입니다." width="160"> |
| 결과 없음 | `tests/e2e/landing.spec.ts` "empty for a word no question holds" | <img src=".github/readme/state-empty.png" alt="검색칸의 '없는낱말쀍'이 들어간 질문이 이번 에디션에 없다는 문장과 '질문 목록으로 가기' 링크가 보이는 결과 없음 상태입니다." width="160"> |
| 불러오지 못함 | `tests/e2e/landing.spec.ts` "failed with a retry that recovers" | <img src=".github/readme/state-failed.png" alt="'질문 목록을 불러오지 못했어요. 아래 질문 목록은 그대로 쓸 수 있어요.'와 '다시 시도' 버튼이 보이는 실패 상태입니다." width="160"> |
| 스크립트 꺼짐 | `tests/e2e/landing.spec.ts` "with scripts off every state stays hidden and the no-script line shows" | <img src=".github/readme/state-noscript.png" alt="스크립트를 끈 첫 화면에서 검색칸 아래 '스크립트가 꺼져 있어 검색을 쓸 수 없어요. 아래 질문 목록에서 골라 주세요.'가 보입니다." width="160"> |
| 에디션이 오래됨 | `tests/e2e/screen-states.spec.ts` "an edition past the stale threshold shows the band with the last good edition" | <img src=".github/readme/state-stale.png" alt="브라우저 시계를 2027년 1월 9일로 맞춘 첫 화면으로, 머리띠 아래 '새 에디션 수집이 늦어지거나 실패했어요. 마지막으로 성공한 12월 27일 에디션(13일 전)을 보여 주고 있어요.' 띠가 보입니다." width="160"> |
| 같은 문장 없음 | `tests/e2e/screen-states.spec.ts` "a landing result without a pair on a disclosed page says so and lists its pages" | <img src=".github/readme/state-nopair.png" alt="390px 학습지 칩의 결과로, 버튼 줄 아래 지켜보면 알려 줄 것, 접힌 '두 브랜드와 할 일 3가지 더 보기', 확인 블록 6곳, '이 질문의 답변에는 협찬·제휴 표시가 있는 페이지와 거의 같은 문장이 없어요' 아래 쿠팡파트너스 표시가 있는 youtube.com 두 곳과 접은 'AI 서비스별 인용 페이지 그림'이 보입니다." width="160"> |
| 읽지 못한 페이지 | `tests/e2e/screen-states.spec.ts` "a question label counts the pages it could not read on their own rows" | <img src=".github/readme/state-notread.png" alt="밀키트 질문의 협찬 성분표로, 인용 페이지 29곳 가운데 '열리지 않음 4곳'과 '확인하지 않음 5곳(사이트가 수집을 막음 3곳, 수집하지 않는 사이트 1곳, 웹 문서가 아님 1곳)'이 따로 줄에 있고 읽지 못한 페이지는 세지 않는다는 설명이 보입니다." width="160"> |

넓은 화면(1440px, GenRank.com 인용 화면만 1280px, 배율 1). 960px부터 기준 글자를 120%로 올려 표 글자가 16px이 되고([L83-L89](src/styles/global.css#L83-L89)), 결과는 왼쪽, 성분표는 오른쪽 칸입니다([L3269-L3291](src/styles/global.css#L3269-L3291)). 질문 화면의 성분표는 스크롤해도 옆에 남고([L5439-L5446](src/styles/global.css#L5439-L5446)), 휴대폰에서 접은 바뀐 줄과 출처 목록은 펼쳐 둡니다([question-client.ts](src/components/question-client.ts#L443-L449)).

<img src=".github/readme/desktop-landing.png" alt="1440px 첫 화면으로, 왼쪽에 제목, 칩 다섯 개, 매트리스 질문과 '원 질문' 링크, 질문 93개 전체의 표시 낱말 줄, 출처 줄, '표시 직접 찾아보기'와 '이 질문 지켜보기' 버튼 줄과 그 아래 지켜보면 알려 줄 것, 접힌 '두 브랜드와 할 일 4가지 더 보기', 거의 같은 문장 비교의 시작, 오른쪽에 같은 질문의 협찬 성분표(인용 페이지 36곳)가 보입니다." width="720">

<img src=".github/readme/desktop-question.png" alt="1440px 밀키트 질문 화면으로, 왼쪽에 제목, 펼친 바뀐 줄 넷, '표시 직접 찾아보기'와 '결제 전에 할 일 3가지', youtube.com 문장, 버튼 셋, '결제 전에 할 일'의 시작, 오른쪽에 고정된 협찬 성분표(인용 페이지 29곳)가 보입니다." width="720">

<img src=".github/readme/desktop-genrank-cited.png" alt="1280px /genrank-cited/ 위쪽으로, 12월 27일 에디션에서 네이버 AI 브리핑의 출처를 단 답변 92개 가운데 47개가 GenRank.com 페이지를 인용했다는 첫 문장 아래 에디션별 수와 답변 문장 4개가 보입니다." width="640">

## 화면

| 화면 | 경로 | 파일 | 내용 |
|---|---|---|---|
| 첫 화면 | `/` | `src/pages/index.astro` | 결제할 것 칩 다섯 개와 칩마다의 결과, 같은 문장 모아 보기 링크, 질문 찾기, 성분표, 이번 에디션에서 찾은 것, 에디션 전체 수, 지켜보는 질문, 질문 목록 |
| 질문 | `/q/{질문}/` | `src/pages/q/[slug].astro` | 바뀐 줄, 성분표, 결제 전에 할 일, 브랜드 줄, 함께 인용, 8주 내내 먼저 말한 AI, 답변 문장과 표시 낱말 줄, 거의 같은 문장 쌍, 인용 페이지와 8주 기록, 지켜보기, 링크 복사, 라벨 이미지 저장 |
| 카테고리 | `/c/{카테고리}/` | `src/pages/c/[categoryKey].astro` | 블로그·커뮤니티 인용 페이지 중 표시가 있는 비율, 가장 많은 주에 인용된 표시 페이지, GenRank.com 인용 한 줄, 질문 목록 |
| 브랜드 | `/b/{브랜드}/{카테고리}/` | `src/pages/b/[entityId]/[categoryKey]/index.astro` | 그 브랜드가 답변에 나온 질문들과 각 질문의 성분표 수 |
| 같은 문장 | `/copied/` | `src/pages/copied.astro` | 표시가 있는 페이지와 거의 같은 답변 문장 쌍 전체, 유사도 순 |
| GenRank.com 인용 | `/genrank-cited/` | `src/pages/genrank-cited.astro` | GenRank.com 페이지를 인용한 답변 수, 에디션별 수, 이름을 말한 문장 |
| 한 글에 다 있는 목록 | `/one-list/` | `src/pages/one-list.astro` | 브랜드를 4곳 이상 꼽은 답변 가운데 꼽은 이름이 인용한 글 한 편에 모두 나오는 답변, 분야별 |
| 바뀐 질문 | `/changes/` | `src/pages/changes/index.astro` | 지난 에디션과 수가 달라진 질문, 바뀐 폭이 큰 순서 |
| 피드 | `/rss.xml` | `src/pages/rss.xml.ts` | 에디션과 바뀐 질문 |
| 사이트맵 | `/sitemap.xml`, `/sitemap-index.xml` | [`sitemap`](src/sitemap/sitemap.ts#L83-L107), [robots.txt](public/robots.txt) | 빌드한 화면 주소([단위](tests/unit/sitemap.test.ts), [e2e](tests/e2e/data-smoke.spec.ts#L1421-L1456)) |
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
- 화면 코드가 API 클라이언트(`src/genrank`)를 불러오면 린트가 실패합니다(`eslint.config.js`). CI(`.github/workflows/ci.yml`)는 키 없이 샘플 데이터로 검사합니다.

아래 표는 12월 27일 에디션 빌드를 headless Chromium, 높이 844px로 잰 값입니다(첫 화면은 칩 다섯 개를 하나씩, 질문 화면은 밀키트, 누르는 곳은 문장 밖의 링크와 버튼). 0.25px 단위라 소수점 픽셀에 걸린 44px 상자는 43.5px나 43.75px로 나오고, [e2e](tests/e2e/tap-targets.spec.ts#L243-L261)는 320, 390px에서 0.5px까지 허용합니다. 첫 화면의 버튼 첫 줄은 줄을 채운 찾아보기 버튼 하나이고 지켜보기 버튼은 그 아랫줄이며, 표의 첫 화면 값은 칩 다섯 개 중 가장 아래 값입니다. 1440px(높이 900px)에서는 두 버튼이 한 줄이고 그 줄은 603px에서 끝납니다. [e2e](tests/e2e/landing.spec.ts#L1237-L1241)가 844px 안을, [e2e](tests/e2e/data-smoke.spec.ts#L1084-L1142)가 한 글 목록 문장의 줄 수를 검사합니다.

| 너비 | 가로 넘침(문서/화면) | 가장 작은 누르는 곳의 높이(첫 화면) | 버튼 첫 줄 아래 끝, 844px 안(첫 화면, 질문) | 한 글 목록 문장(여행, 인강) |
|---|---|---|---|---|
| 320px | 없음(320/320) | 43.5px | 674px, 492px | 네 줄씩 |
| 360px | 없음(360/360) | 43.5px | 674px, 492px | 세 줄씩 |
| 390px | 없음(390/390) | 43.5px | 608px, 492px | 세 줄씩 |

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
