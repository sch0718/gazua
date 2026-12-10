import { afterEach, expect, it } from 'vitest';
import { addDays } from '../../../src/lib/time/kst';
import { cleanupDirs, fakeFetch, makeIo } from '../testing';
import { regimeOf, todayRegime } from './regime';

afterEach(cleanupDirs);
const series = <T>(n: number, step: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => step(i));

it('120일선을 못 쓰면 시황을 정하지 않는다', () => {
  expect(regimeOf(series(120, () => 100))).toBeNull();
  expect(regimeOf(series(121, () => 100))).toBe('range');
});
it('120일선 위·60일 +5% 이상은 상승, 아래·−5% 이하는 하락, 나머지는 횡보다', () => {
  expect(regimeOf(series(200, (i) => 100 + i * 0.2))).toBe('up');
  expect(regimeOf(series(200, (i) => 200 - i * 0.2))).toBe('down');
  expect(regimeOf(series(200, (i) => 100 + (i % 2)))).toBe('range');
});
it('10거래일 −8% 이하이거나 변동이 크고 고점에서 8% 넘게 밀리면 급락이다', () => {
  expect(regimeOf([...series(190, (i) => 100 + i * 0.2), ...series(10, (i) => 138 - (i + 1) * 1.2)])).toBe('crash');
  const swings = series(200, (i) => 100 + i * 0.2);
  for (let i = 180; i < 200; i++) swings[i] = i % 2 ? 122 : 128;
  swings[199] = 118;
  expect(regimeOf(swings)).toBe('crash');
});
it('전일 종가까지만 쓰고 하루에 한 번만 받는다', async () => {
  const today = '2026-11-13';
  // 오늘 봉(급락)을 섞어도 어제까지의 상승으로 판정한다.
  const bars = [...series(200, (i) => ({ localDate: addDays(today, i - 200).replaceAll('-', ''), openPrice: 100 + i, closePrice: 100 + i })),
    { localDate: today.replaceAll('-', ''), openPrice: 100, closePrice: 100 }];
  const f = fakeFetch(() => ({ body: bars }));
  const t = makeIo({ fetch: f });
  const ctx = { dir: t.dir, fetch: t.io.fetch, sleep: t.io.sleep };
  expect(await todayRegime(ctx, today)).toBe('up');
  expect(await todayRegime(ctx, today)).toBe('up');
  expect(f.calls).toHaveLength(1);
  expect(f.calls[0].url.pathname).toBe('/chart/domestic/index/KOSPI/day');
});
it('봉이 모자라면 저장하지 않고 다음에 다시 받는다', async () => {
  const f = fakeFetch(() => ({ body: [] }));
  const t = makeIo({ fetch: f });
  const ctx = { dir: t.dir, fetch: t.io.fetch, sleep: t.io.sleep };
  expect(await todayRegime(ctx, '2026-11-13')).toBeNull();
  expect(await todayRegime(ctx, '2026-11-13')).toBeNull();
  expect(f.calls).toHaveLength(2);
});
