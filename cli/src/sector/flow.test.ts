import { expect, it } from 'vitest';
import { kstEpoch } from '../../../src/lib/time/kst';
import type { Bar10 } from '../naverMarket';
import { cumulative15, DEFAULT_PARAMS, entrySignal, exitSignal, pickLeader, sectorFlow, symbolFlow, STEP } from './flow';

const DATE = '2026-12-04';
const at = (hhmm: string) => kstEpoch(DATE, `${hhmm}:00`);
/** 09:10부터 10분마다 닫히는 봉. prices[i]는 i번째 봉 종가 */
const bars = (prices: number[]): Bar10[] => prices.map((close, i) => ({ end: at('09:10') + i * 600_000, close }));
const NOW = at('10:00');

it('10분봉 종가를 15분 경계로 보간하고 첫 봉 종가를 기준으로 삼는다', () => {
  const pts = cumulative15(bars([100, 110, 120]), DATE, at('09:31'));
  expect(pts.map((p) => p.t)).toEqual([at('09:15'), at('09:30')]);
  expect(pts[0].ret).toBeCloseTo(0.05, 6);
  expect(pts[1].ret).toBeCloseTo(0.2 - 0.0, 1); // 09:30 종가 120 → +20%
});

it('봉이 30분 넘게 비면 그 경계는 건너뛴다', () => {
  const b = [...bars([100, 101]), { end: at('10:00'), close: 105 }];
  expect(cumulative15(b, DATE, NOW).map((p) => p.t)).not.toContain(at('09:45'));
});

const rising = (slope: number, n = 6) => bars(Array.from({ length: n }, (_, i) => 100 * (1 + slope * i)));
const flow = (slopes: number[]) => sectorFlow('반도체', slopes.flatMap((s, i) => symbolFlow(`00000${i}`, `종목${i}`, rising(s), DATE, NOW) ?? []));
const bench = (slope: number) => cumulative15(rising(slope), DATE, NOW);

it('분야가 2개 연속 오르고 기준보다 강하며 오르는 종목이 많으면 진입 신호', () => {
  const f = flow([0.002, 0.0025, 0.003]);
  expect(entrySignal(f, bench(0), DEFAULT_PARAMS)).toMatchObject({ ok: true });
});

it('기준 지수가 더 세거나 상승 폭이 모자라면 신호가 없다', () => {
  expect(entrySignal(flow([0.002, 0.0025, 0.003]), bench(0.01), DEFAULT_PARAMS).ok).toBe(false);
  expect(entrySignal(flow([0.0005, 0.0005, 0.0005]), bench(0), DEFAULT_PARAMS).why).toContain('하한');
});

it('오르는 종목이 절반 미만이면 신호가 없다', () => {
  const f = flow([0.003, -0.001, -0.001, -0.001]);
  expect(entrySignal(f, bench(-0.01), { ...DEFAULT_PARAMS, minRisePct: -100 }).why).toMatch(/상승 종목|2개 연속/);
});

it('직전 15분에 오른 종목 중 가장 덜 오른 것을 고르고 너무 오른 종목은 뺀다', () => {
  const f = flow([0.004, 0.002, 0.02]);
  expect(pickLeader(f, DEFAULT_PARAMS)?.code).toBe('000001');
  expect(pickLeader(flow([0.02]), DEFAULT_PARAMS)).toBeNull();
});

it('분야가 2개 연속 내리면 청산 신호', () => {
  const down = sectorFlow('반도체', [symbolFlow('000000', 'a', bars([100, 101, 102, 101, 99, 97, 95]), DATE, at('10:10'))!]);
  expect(exitSignal(down).ok).toBe(true);
  expect(exitSignal(flow([0.002, 0.002, 0.002])).ok).toBe(false);
});

it('15분 경계 간격이 STEP이다', () => {
  expect(STEP).toBe(900_000);
});
