import { readFileSync } from 'node:fs';
import { applyFirebaseCsp } from '@sch0718/firebase-session/vite';
import { describe, expect, it } from 'vitest';
import { DRIVE_SCRIPT_SOURCES, envCspPlugins, KAKAO_SCRIPT_SOURCES, scriptCsp } from './env-csp.config';

const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const directive = (doc: string, name: string) => new RegExp(`${name} ([^;"]*)`).exec(doc)?.[1].trim().split(/\s+/) ?? null;

describe('환경 변수로 켜는 스크립트 CSP', () => {
  it.each([
    ['gazua-drive-csp', 'VITE_GOOGLE_DRIVE_CLIENT_ID', 'https://accounts.google.com/gsi/client'],
    ['gazua-kakao-csp', 'VITE_KAKAO_JS_KEY', 'https://t1.kakaocdn.net'],
  ] as const)('%s는 빌드와 개발 서버에서 해당 변수에 값이 있을 때만 스크립트 출처를 더한다', (name, envKey, expected) => {
    const plugin = envCspPlugins().find((p) => p.name === name)!;
    expect(plugin).toBeDefined();
    expect(plugin.apply).toBeUndefined();
    const run = (env: Record<string, string>) => {
      (plugin.configResolved as (c: unknown) => void)({ env });
      return (plugin.transformIndexHtml as (h: string) => string)(html);
    };
    expect(run({})).toBe(html);
    expect(run({ [envKey]: '  ' })).toBe(html);
    const out = run({ [envKey]: 'key' });
    expect(directive(out, 'script-src')).toEqual(["'self'", expected]);
    expect(directive(out, 'frame-src')).toBeNull();
    expect(directive(out, 'connect-src')).toEqual(["'self'", 'https:']);
    expect(directive(out, 'default-src')).toEqual(["'self'"]);
  });

  it('Drive와 카카오 스크립트 출처를 함께 쓸 수 있다', () => {
    const out = scriptCsp(scriptCsp(html, KAKAO_SCRIPT_SOURCES, true), DRIVE_SCRIPT_SOURCES, true);
    expect(directive(out, 'script-src')).toEqual(["'self'", 'https://accounts.google.com/gsi/client', 'https://t1.kakaocdn.net']);
  });

  it('카카오와 Firebase 스크립트 출처를 함께 쓸 수 있다', () => {
    const out = scriptCsp(applyFirebaseCsp(html, 'gazua-test.firebaseapp.com'), KAKAO_SCRIPT_SOURCES, true);
    expect(directive(out, 'script-src')).toEqual(["'self'", 'https://t1.kakaocdn.net', 'https://apis.google.com']);
  });
});
