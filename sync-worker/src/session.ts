// 기기 세션은 @sch0718/firebase-session이 맡는다(D1 users·sessions, 30일 슬라이딩 만료, 기기별·전체 철회).
// 가즈아는 세션 헤더 이름과 환경값만 넘긴다. 헤더 이름은 설치된 PWA가 보내는 값이라 바꾸지 않는다.
import { sessionAuthFromEnv, type AuthContext } from '@sch0718/firebase-session/worker';
import type { SyncDeps, SyncEnv } from './env';
import { allowMember } from './members';

export type { AuthContext } from '@sch0718/firebase-session/worker';

export const SESSION_HEADER = 'X-Gazua-Session';

// 요청마다 만든다. env(ALLOWED_EMAILS 등)를 그때그때 읽는다.
export const sessions = (env: SyncEnv, deps: SyncDeps) =>
  sessionAuthFromEnv(env, deps, {
    sessionHeader: SESSION_HEADER,
    redirectUris: env.SOCIAL_REDIRECT_URIS,
    // 고정 목록 밖 계정은 멤버 표로 판단하고, 가입 요청이면 초대 코드로 멤버가 된다
    isAllowed: allowMember(env, deps),
  });

export const authenticate = (req: Request, env: SyncEnv, deps: SyncDeps): Promise<AuthContext> =>
  sessions(env, deps).authenticate(req);
