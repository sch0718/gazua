import type { D1Database, SessionDeps } from '@sch0718/firebase-session/worker';

export interface SyncEnv {
  DB: D1Database;
  /** 콤마로 구분한 허용 출처(정확히 일치). */
  ALLOWED_ORIGINS: string;
  /** Firebase 프로젝트 ID. 토큰의 aud·iss를 이것으로 검사한다. */
  FIREBASE_PROJECT_ID: string;
  /** 콤마로 구분한 허용 이메일(secret). 비어 있으면 아무도 들어오지 못한다. */
  ALLOWED_EMAILS?: string;
  /** 콤마로 구분한 허용 공급자 계정(secret). 비면 모두 거절한다. */
  ALLOWED_ACCOUNTS?: string;
  /** 카카오 로그인 클라이언트 ID(secret). ID만 있어도 켜진다. */
  KAKAO_CLIENT_ID?: string;
  /** 카카오 로그인 클라이언트 시크릿(secret). 공급자에서 켰을 때만 필요하다. */
  KAKAO_CLIENT_SECRET?: string;
  /** 네이버 로그인 클라이언트 ID(secret). 시크릿과 함께 있어야 켜진다. */
  NAVER_CLIENT_ID?: string;
  /** 네이버 로그인 클라이언트 시크릿(secret). */
  NAVER_CLIENT_SECRET?: string;
  /** 콤마로 구분한 콜백 주소(var). 정확히 일치해야 하고 비면 모두 거절한다. */
  SOCIAL_REDIRECT_URIS?: string;
  /** CLI 요청 IP를 해시하는 솔트(secret, 32바이트 무작위). 없으면 POST /v1/cli/device가 503 cli-disabled. */
  CLI_IP_SALT?: string;
  /** 공용 초대 코드(secret). 32자 미만이거나 없으면 초대 가입을 닫는다. 바꾸면 새 가입만 막히고 기존 멤버는 그대로다. */
  INVITE_CODE?: string;
  /** 내보내지 않은 멤버 수 상한(var, 기본 20). 관리자는 세지 않는다. */
  MEMBER_LIMIT?: string;
}

export type SyncDeps = SessionDeps;

export const DAY = 24 * 60 * 60 * 1000;
