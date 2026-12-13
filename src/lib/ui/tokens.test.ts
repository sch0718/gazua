// @vitest-environment node
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { blockProblems, composite, contrast, mergeTokenBlocks, readTokenBlocks, tokenValue } from '@sch0718/token-check';
import { describe, expect, it } from 'vitest';
import { BENCH_STYLES, INDEX_STYLES } from './screen/curveStyles';

// 범용 토큰(@sch0718/ui-svelte) 다음에 가즈아 전용 토큰을 불러온다(main.ts와 같은 순서).
const require = createRequire(import.meta.url);
const files = [
  readFileSync(require.resolve('@sch0718/ui-svelte/tokens.css'), 'utf8'),
  readFileSync(new URL('./tokens.css', import.meta.url), 'utf8'),
];
const css = files.join('\n');
// token-check 0.1.0은 @import 직후의 :root를 읽지 못한다(scripts/motion/kit.mjs와 같은 우회).
const blocks = mergeTokenBlocks(...files.map((file) => readTokenBlocks(file.replace(/@import[^;]*;/g, ''))));
const { light, darkAuto, darkFixed } = blocks;

/** 같은 선택자 블록을 두 파일에서 모두 찾아 이어 붙인다. */
const block = (selector: string) => {
  const parts: string[] = [];
  for (let i = css.indexOf(`${selector} {`); i >= 0; i = css.indexOf(`${selector} {`, i + 1)) {
    parts.push(css.slice(i, css.indexOf('}', i)));
  }
  expect(parts.length, selector).toBeGreaterThan(0);
  return parts.join('\n');
};

/** 글로벌 색 관례에서 덮어쓰는 토큰을 읽는다. */
const globalColors = (selector: string) => Object.fromEntries(
  [...block(selector).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]),
);

describe('tokens.css', () => {
  it('테마 토큰은 세 블록에 모두 있고 두 다크 블록의 값은 같다', () => {
    expect(blockProblems(blocks, /^(font|fs-|r-|gutter|touch|ease|dur-|sp-|bar-h|focus-ring)/)).toEqual([]);
  });

  it('uses the spec 8.2 palette values', () => {
    expect(tokenValue(light, 'bg')).toBe('#f6f7f9');
    expect(tokenValue(light, 'accent')).toBe('#5b47e0');
    expect(tokenValue(light, 'up')).toBe('#d4202f'); // 스펙 8.2의 #e02e3c에서 AA 대비를 맞추려고 조정
    expect(tokenValue(darkFixed, 'bg')).toBe('#0e0f11');
    expect(tokenValue(darkFixed, 'accent')).toBe('#a093ff'); // 스펙 8.2의 #8b7bff에서 AA 대비를 맞추려고 조정
    expect(tokenValue(darkFixed, 'down')).toBe('#4c8dff');
  });

  it('uses the spec 8.3 series colors (slot 1→8)', () => {
    const series = (b: typeof light) => Array.from({ length: 8 }, (_, i) => tokenValue(b, `s${i + 1}`));
    expect(series(light)).toEqual(['#eb6834', '#1baf7a', '#4a3aa7', '#eda100', '#e87ba4', '#008300', '#2a78d6', '#e34948']);
    expect(series(darkFixed)).toEqual(['#d95926', '#199e70', '#9085e9', '#c98500', '#d55181', '#008300', '#3987e5', '#e66767']);
    expect(series(darkAuto)).toEqual(series(darkFixed));
  });

  it('html and body turn off the browser’s own pull-to-refresh (the app has its own)', () => {
    expect(block('html,\nbody')).toContain('overscroll-behavior-y: contain');
  });

  it('placeholder uses --t3 (AA on every surface) instead of the browser default (#757575, 4.3:1 on --bg)', () => {
    const rule = block('::placeholder');
    expect(rule).toMatch(/color:\s*var\(--t3\)/);
    expect(rule).toMatch(/opacity:\s*1/);
  });

  it('swaps up/down under .global-colors', () => {
    expect(tokenValue(globalColors(':root.global-colors'), 'up')).toBe('#0a7d0a');
  });

  describe('text contrast (WCAG AA 4.5:1) on bg, surface and surface 2', () => {
    const SURFACES = ['bg', 'surface', 'surface2'];

    it.each([
      ['light', light],
      ['dark (data-theme)', darkFixed],
    ] as const)('%s: the series slots used for thin comparison curves (s3, s6, s7) clear 3:1 on bg', (_, b) => {
      for (const slot of ['s3', 's6', 's7']) expect(contrast(tokenValue(b, slot), tokenValue(b, 'bg')), slot).toBeGreaterThanOrEqual(3);
    });

    it.each([
      ['light', light, ':root.global-colors'],
      ['dark (data-theme)', darkFixed, ":root.global-colors[data-theme='dark']"],
    ] as const)('%s: 선정 기준 결과의 지수·ETF 선은 bg 위 3:1이고, ETF 선은 두 관례 모두 등락색·지수 선 색과 다르다', (_, b, globalSel) => {
      const name = (c: readonly [string, string]) => c[0].slice(2);
      const global = { ...b, ...globalColors(globalSel) };
      const indexColors = INDEX_STYLES.map((c) => tokenValue(b, name(c)));
      for (const c of [...INDEX_STYLES, ...BENCH_STYLES.map((x) => x.color)]) {
        expect(contrast(tokenValue(b, name(c)), tokenValue(b, 'bg')), c[0]).toBeGreaterThanOrEqual(3);
        expect(contrast(tokenValue(global, name(c)), tokenValue(b, 'bg')), `${c[0]} global`).toBeGreaterThanOrEqual(3);
      }
      for (const { color } of BENCH_STYLES) {
        const kr = tokenValue(b, name(color));
        const gl = tokenValue(global, name(color));
        // 한국 관례: 빨강▲·파랑▼(--up·--down과 그 계열 --s8·--s7)
        expect([tokenValue(b, 'up'), tokenValue(b, 'down'), tokenValue(b, 's7'), tokenValue(b, 's8'), ...indexColors], `${color[0]} kr`).not.toContain(kr);
        // 글로벌 관례: 초록▲·빨강▼(--up·--down과 그 계열 --s6·--s8)
        expect([tokenValue(global, 'up'), tokenValue(global, 'down'), tokenValue(b, 's6'), tokenValue(b, 's8'), ...indexColors], `${color[0]} global`).not.toContain(gl);
        expect(tokenValue(light, name(color)), `${color[0]} fallback`).toBe(color[1]);
      }
      // ETF 선끼리도 색이 다르다
      expect(new Set(BENCH_STYLES.map(({ color }) => tokenValue(b, name(color)))).size).toBe(BENCH_STYLES.length);
      expect(new Set(BENCH_STYLES.map(({ color }) => tokenValue(global, name(color)))).size).toBe(BENCH_STYLES.length);
    });

    it.each([
      ['light', light],
      ['dark (system)', darkAuto],
      ['dark (data-theme)', darkFixed],
    ] as const)('%s: text tokens and kr up/down', (_, b) => {
      for (const bg of SURFACES) {
        for (const fg of ['t2', 't3', 'ok', 'warn', 'err', 'accent', 'up', 'down']) {
          expect(contrast(tokenValue(b, fg), tokenValue(b, bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });

    it.each([
      ['light', light, ':root.global-colors'],
      ['dark', darkFixed, ":root.global-colors:not([data-theme='light'])"],
    ] as const)('%s: global-colors up/down', (_, theme, selector) => {
      const g = globalColors(selector);
      for (const bg of SURFACES) {
        for (const fg of ['up', 'down']) {
          expect(contrast(tokenValue(g, fg), tokenValue(theme, bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });

    it.each([
      ['light', light],
      ['dark (system)', darkAuto],
      ['dark (data-theme)', darkFixed],
    ] as const)('%s: 자산 곡선 비교 종목 선(--line-bench)은 --bg 위 3:1 이상(그래픽)', (_, b) => {
      expect(contrast(tokenValue(b, 'line-bench'), tokenValue(b, 'bg'))).toBeGreaterThanOrEqual(3);
      expect(contrast(tokenValue(b, 'line-bench'), tokenValue(b, 'surface'))).toBeGreaterThanOrEqual(3);
    });

    it('카드 안 세그먼트: 라이트는 기본 모양(트랙 --surface2·선택 --surface), 다크는 트랙 --bg·선택 --surface2', () => {
      expect([light['seg-card-track'], light['seg-card-on']]).toEqual(['var(--surface2)', 'var(--surface)']);
      for (const dark of [darkAuto, darkFixed]) {
        expect([dark['seg-card-track'], dark['seg-card-on']]).toEqual(['var(--bg)', 'var(--surface2)']);
      }
      // 선택 항목과 트랙의 차이가 기본 세그먼트보다 작아지지 않는다(라이트 1.13, 다크 1.19)
      expect(contrast(tokenValue(light, 'surface'), tokenValue(light, 'surface2'))).toBeGreaterThan(1.1);
      expect(contrast(tokenValue(darkFixed, 'surface2'), tokenValue(darkFixed, 'bg'))).toBeGreaterThan(1.15);
    });

    it.each([
      ['light', light],
      ['dark (system)', darkAuto],
      ['dark (data-theme)', darkFixed],
    ] as const)('%s: 토글(비텍스트 3:1) — 켬 손잡이·트랙, 끔 손잡이·트랙', (_, b) => {
      // 켬: 손잡이 --on-accent 대 트랙 --accent. 끔: 손잡이 #fff 대 트랙 --t3, 트랙 --t3 대 면
      expect(contrast(tokenValue(b, 'on-accent'), tokenValue(b, 'accent')), 'on-accent on accent').toBeGreaterThanOrEqual(3);
      expect(contrast('#ffffff', tokenValue(b, 't3')), 'thumb on off-track').toBeGreaterThanOrEqual(3);
      for (const bg of SURFACES) expect(contrast(tokenValue(b, 't3'), tokenValue(b, bg)), `off-track on ${bg}`).toBeGreaterThanOrEqual(3);
    });

    it.each([
      ['light', light, 0.1],
      ['dark', darkFixed, 0.14],
    ] as const)('%s: accent text on its own tint (NXT badge) over every surface', (_, b, alpha) => {
      const accent = tokenValue(b, 'accent');
      const alphaHex = Math.round(alpha * 255).toString(16).padStart(2, '0');
      for (const bg of SURFACES) {
        const tint = composite(accent + alphaHex, tokenValue(b, bg));
        expect(contrast(accent, tint), `accent on accent-soft over ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    });
  });
});
