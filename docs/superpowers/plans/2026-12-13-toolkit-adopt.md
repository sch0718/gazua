# toolkit 2단계: gazua가 공용 패키지를 쓰게 바꾸기 (설계+계획)

근거: toolkit `docs/superpowers/specs/2026-12-13-toolkit-common-design.md`, 인계 메모 `toolkit-handoff.md`(gazua 절)·`survey.md`(2단계). CSP 통합은 gazua 자체 정리(쓰는 저장소가 하나라 toolkit에 넣지 않음).

전제: 사용자 1명, 무료 운영. 동작과 API 계약은 그대로 두고, 패키지에 이미 있는 것을 로컬 사본 대신 쓴다. 패키지를 다시 감싸지 않는다.

## 1. 버전 올림

| 패키지 | 전 → 후 | 위치 | 깨지는 변경 |
|---|---|---|---|
| `@sch0718/firebase-session` | 0.5.0 → 0.7.0 | 루트 devDeps, `sync-worker` deps | 없음. 응답에 `user.name`이 더해지고, 네이버는 이름·이메일이 없으면 프로필을 한 번 더 조회한다(실패해도 로그인은 됨). 앱은 `unverifiedEmail`을 표시명으로 쓰므로 네이버 표시가 나아질 수 있다. 더해지기만 하므로 받아들인다 |
| `@sch0718/app-update` | 0.1.0 → 0.3.0 | 루트 deps | 없음(`watchAppUpdate` 옵션 같음, `watchVersion` 추가) |
| `@sch0718/vite-app` | 0.1.1 → 0.3.0 | 루트 devDeps | 없음(`./version` 추가) |
| `@sch0718/motion-kit` | 0.1.0 → 0.2.0 | 루트 devDeps | 없음(`helpDocs` 추가) |
| `@sch0718/token-check` | 새로 0.1.0 | 루트 devDeps | — |

`pnpm install`로 잠금 파일을 갱신한다. `token-check`는 공개 패키지라 Actions 접근 권한을 따로 주지 않아도 된다. CI의 `pnpm install --frozen-lockfile` 통과를 완료 조건으로 본다.

## 2. sync-worker 도우미

경로는 모두 `sync-worker/` 아래다.

- `src/env.ts`: `SyncDeps`를 패키지 `SessionDeps`로 바꾼다(`export type SyncDeps = SessionDeps`). 차이: `socialFetch?` → `fetch`(필수). `SyncEnv`는 그대로(gazua 전용 변수가 많음).
- `src/worker.ts`: 모듈 최상위 `const deps = defaultDeps();`, `fetch: (req, env) => handle(req, env, deps)`. `googleCerts`·`socialKeys` 직접 호출을 지운다.
- `src/session.ts`: `sessions = (env, deps) => sessionAuthFromEnv(env, deps, { sessionHeader: SESSION_HEADER, redirectUris: env.SOCIAL_REDIRECT_URIS, isAllowed: allowMember(env, deps) })`. `socialLoginOptions` 직접 조립을 지운다. 차이: `FIREBASE_PROJECT_ID`·`ALLOWED_EMAILS` 앞뒤 공백을 지운다(무해).
- `src/handler.ts` `guard`: `HttpError`·`CertsUnavailableError` 분기와 500 응답을 아래로 바꾼다.
  ```ts
  } catch (e) {
    const hint = e instanceof Error && e.message.startsWith('@sch0718/firebase-session:') ? ` ${e.message}` : '';
    return errorResponse(e, (name) => deps.log(`${req.method} ${pattern()} internal ${name}${hint}`));
  }
  ``` 상태 코드는 지금과 같다(HttpError 그대로, 인증서 503 `certs-unavailable`, 그 밖 500 `internal`). 그래서 앱·CLI는 고칠 곳이 없고 API 계약도 그대로다. 로그 줄 형식도 같다(이름이 없는 값만 `error` → `UnknownError`).
- 시험 도구 `test/harness.ts`·`devEntry.ts`·`devSocialEntry.ts`·`social.test.ts`: `socialFetch` → `fetch`. 소셜을 안 쓰는 시험은 `fetch: () => { throw … }`나 전역 `fetch`.

## 3. 토큰 읽기 → `@sch0718/token-check`

- 주의: `readTokenBlocks`의 라이트 정규식은 `:root` 앞이 글 처음이나 `}`여야 한다. `src/lib/ui/tokens.css`는 첫 줄이 `@import …;`라 라이트 블록을 놓친다. 그래서 읽을 때 `css.replace(/@import[^;]*;/g, '')`로 `@import`를 지운 뒤 넘긴다(모션 빌드와 토큰 시험 둘 다). 파일은 `'utf8'`로 읽는다. toolkit 쪽 문제는 노트에 적는다.
- `scripts/motion/kit.mjs` `loadTheme`: 손으로 짠 `block()`을 지우고 `mergeTokenBlocks(...paths.map(p => readTokenBlocks(readFileSync(p, 'utf8').replace(/@import[^;]*;/g, ''))))`. 라이트 = `light`, 다크 = `{ ...light, ...darkFixed }`(지금과 같은 뜻). `pick`(gazua 색 이름 고르기)은 남긴다.
- `src/lib/ui/tokens.test.ts`: 
  - 「세 블록 이름이 같다」·「다크 두 블록 값이 같다」 → `expect(blockProblems(blocks, /^(font|fs-|r-|gutter|touch|ease|dur-|sp-|bar-h|focus-ring)/)).toEqual([])`.
  - 손으로 짠 `rgb`·`lum`·`ratio`·`over`·`token` → 패키지 `contrast`·`composite`·`tokenValue`. `over(color, alpha, bg)`는 `composite(color + 알파 두 자리 16진수, bg)`로 바꾼다.
  - `.global-colors` 블록은 원문에서 그 선택자 블록을 찾아 `--이름: 값` 맵으로 읽는 작은 도우미로 읽고, 값은 `tokenValue`로 꺼낸다.
  - 세그먼트 시험(`var(--surface2)` 같은 원문 비교)은 `blocks.light['seg-card-track']`처럼 맵의 원문 값을 그대로 비교한다.
  - 팔레트 값·시리즈 색 시험은 `tokenValue`로 값을 읽어 비교한다.
  - `:root.global-colors…`, `html, body`, `::placeholder`는 token-check가 읽지 않는 블록이라 원문 문자열에서 찾는 작은 도우미 하나만 남긴다.
  - 시험이 지키는 기준(4.5:1, 3:1 등)은 하나도 빼지 않는다.

## 4. 도움말 글 → `helpDocs`

`scripts/motion/help.mjs`의 `picture`·`renderHelpMarkdown`·`renderHelpIndex`·`renderHelpContent`를 지우고
`const docs = helpDocs({ appName: '가즈아', cmd: 'corepack pnpm build:motion', docsBase: 'https://github.com/sch0718/gazua/blob/main/docs/' })`를
`renderHelpMarkdown = docs.markdown` 등으로 내보낸다(`build-motion.mjs` import는 그대로). `plain`은 그림 함수가 쓰면 남긴다.
검증: 3단계 직후와 4단계 직후 각각 `corepack pnpm build:motion` 뒤 `git status --short -- docs/readme public/help/img docs/help src/lib/help/content.ts`가 비어야 한다(3단계는 SVG, 4단계는 글이 같은지 본다).

## 5. CSP 두 벌 → 하나

`drive-csp.config.ts`·`kakao-csp.config.ts`를 `env-csp.config.ts` 하나로 합친다.
의사 코드(타입은 strict에 맞게 채운다):
```
scriptCsp(html: string, sources: readonly string[], enabled: boolean): string   // 지금 driveCsp/kakaoCsp 본문
envScriptCsp(name: string, envKey: string, sources: readonly string[]): Plugin   // 지금 *CspPlugin 본문
DRIVE_SCRIPT_SOURCES, KAKAO_SCRIPT_SOURCES                                        // 지금 값 그대로
```
`vite.config.ts`는 `envScriptCsp('gazua-drive-csp', 'VITE_GOOGLE_DRIVE_CLIENT_ID', DRIVE_SCRIPT_SOURCES)`, `envScriptCsp('gazua-kakao-csp', 'VITE_KAKAO_JS_KEY', KAKAO_SCRIPT_SOURCES)`. 시험 두 파일도 `env-csp.config.test.ts` 하나로 합친다(같은 경우만, 겹치는 것은 뺀다). Drive+Kakao 조합, Kakao 공백 키, Firebase 조합 등 지금 시험하는 경우는 모두 남긴다. `tsconfig.json:6`과 `vitest.config.ts:10`의 include도 새 파일 이름으로 고친다. 검증: `corepack pnpm test env-csp.config.test.ts`.

## 6. 성능

1단계 전에 지금 잠금 파일로 `corepack pnpm build`를 돌려 `dist/assets` 합계(원본·gzip)를 적고, 끝난 뒤 같은 환경변수로 다시 잰다. Worker는 `corepack pnpm --filter sync-worker exec wrangler deploy --dry-run --outdir <경로>`로 전후 크기를 따로 잰다. 앱 묶음은 app-update와 firebase-session 소셜 클라이언트 변경만큼 바뀔 수 있다.

## 7. 문서

`README.md`, `AGENTS.md`/`CLAUDE.md`, `docs/development.md`, `sync-worker/README.md`에서 지운 파일 이름(`drive-csp.config.ts` 등)·버전·`socialFetch` 언급을 찾아 틀린 곳만 고친다. 도움말(`docs/help`)은 4번 검증으로 확인한다.

## 순서와 검증

0. (이 세션) 변경 전 앱·Worker 크기 측정.
1→2→3→4→5 순서로 고친다(Codex). 1단계 끝에 이 세션이 `pnpm install`을 돌린다.
끝나면 이 세션이 `check`, `test`, `--filter sync-worker test`·`check`, `build:motion` 비교, `build`와 크기 측정, 7단계 문서 점검을 한다.
배포: 상태 코드와 응답 필드는 그대로이고 더해지기만 해서 순서 제약은 없다. 병합 뒤 `corepack pnpm --filter sync-worker run deploy`(`run` 필수, 없으면 pnpm 내장 deploy가 돈다)를 한 번 돌린다. 돌리기 전 `sync-worker/wrangler.toml`의 운영 D1 바인딩과 `FIREBASE_PROJECT_ID`를 확인한다. 로그인이 없으면 사람에게 넘긴다.
