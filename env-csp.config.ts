import { KAKAO_SDK_URL } from '@sch0718/kakao-share';
import type { Plugin } from 'vite';

/** Google Identity Services 토큰 모델(팝업)은 script-src만 더한다. frame-src·style-src는 One Tap·로그인 버튼용이라 넣지 않는다. */
export const DRIVE_SCRIPT_SOURCES = ['https://accounts.google.com/gsi/client'];
/** 카카오톡 공유 SDK의 출처. 카드 업로드(https://kapi.kakao.com)는 지금 connect-src 'self' https: 안이다. 나중에 connect-src를 좁히면 https://kapi.kakao.com을 넣어야 한다. */
export const KAKAO_SCRIPT_SOURCES = [new URL(KAKAO_SDK_URL).origin];

export function scriptCsp(html: string, sources: readonly string[], enabled: boolean): string {
  if (!enabled) return html;
  const script = "script-src 'self'";
  if (!html.includes(script)) throw new Error(`index.html CSP has no "${script}"`);
  return html.replace(script, `${script} ${sources.join(' ')}`);
}

export function envScriptCsp(name: string, envKey: string, sources: readonly string[]): Plugin {
  let enabled = false;
  return {
    name,
    configResolved(c) {
      const v = c.env[envKey];
      enabled = typeof v === 'string' && v.trim() !== '';
    },
    transformIndexHtml: (html) => scriptCsp(html, sources, enabled),
  };
}

/** vite.config.ts가 쓰는 환경변수 키와 출처의 짝. 시험이 이 함수가 돌려준 플러그인을 그대로 확인한다. */
export const envCspPlugins = (): Plugin[] => [
  envScriptCsp('gazua-drive-csp', 'VITE_GOOGLE_DRIVE_CLIENT_ID', DRIVE_SCRIPT_SOURCES),
  envScriptCsp('gazua-kakao-csp', 'VITE_KAKAO_JS_KEY', KAKAO_SCRIPT_SOURCES),
];
