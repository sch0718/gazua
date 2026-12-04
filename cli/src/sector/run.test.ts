import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { kstEpoch } from '../../../src/lib/time/kst';
import { run } from '../main';
import { TOOLS } from '../mcp/tools';
import { cleanupDirs, fakeFetch, makeIo } from '../testing';
import { BENCH_CODE } from './run';

afterEach(cleanupDirs);
const DATE = '2026-12-04';
const at = (hhmm: string) => kstEpoch(DATE, `${hhmm}:00`);
const stamp = (ms: number) => new Date(ms + 9 * 3600_000).toISOString().replace(/[-:T]/g, '').slice(0, 14);

/** 09:00부터 10분 봉 count개. slope는 봉마다 오르는 비율 */
const week = (slope: number, count: number, base = 100_000) => ({
  zoneId: 'Asia/Seoul',
  priceInfos: { d: Array.from({ length: count }, (_, i) => ({ localDateTime: stamp(at('09:00') + i * 600_000), currentPrice: base * (1 + slope * i) })) },
});

/** 반도체 종목만 오르고 나머지는 보합 */
function market(count: number, risers = new Set(['005930', '000660', '042700']), slope = 0.0015) {
  return fakeFetch((c) => {
    const code = /\/item\/(\d+)/.exec(c.url.pathname)?.[1];
    if (!code) return undefined;
    if (code === BENCH_CODE) return { body: week(0, count) };
    return { body: week(risers.has(code) ? slope + [...risers].indexOf(code) * 0.0001 : 0, count) };
  });
}

it('장 시간이 아니면 아무것도 조회하지 않는다', async () => {
  const f = market(6);
  const t = makeIo({ fetch: f, now: at('08:00') });
  expect(await run(['sector'], t.io)).toBe(0);
  expect(t.result().data).toEqual({ skipped: 'hours' });
  expect(f.calls).toHaveLength(0);
});

it('오르는 분야의 덜 오른 대표주를 가상 매수하고 신호를 기록하며, 같은 날 같은 분야는 다시 사지 않는다', async () => {
  const t = makeIo({ fetch: market(6), now: at('09:50') });
  expect(await run(['sector'], t.io)).toBe(0);
  const data = t.result().data;
  expect(data.buys).toHaveLength(1);
  expect(data.buys[0]).toMatchObject({ sector: '반도체', symbol: '005930' });
  expect(data.buys[0].qty * data.buys[0].price).toBeLessThanOrEqual(1_000_000);
  expect(readFileSync(join(t.dir, 'sector-signals.jsonl'), 'utf8').trim().split('\n')).toHaveLength(1);
  const t2 = makeIo({ fetch: market(6), now: at('09:51'), dir: t.dir });
  await run(['sector'], t2.io);
  expect(t2.result().data.buys).toHaveLength(0);
  expect(JSON.parse(readFileSync(join(t.dir, 'sector-dry.json'), 'utf8')).positions).toHaveLength(1);
});

it('손절선을 밟으면 가상 매도하고 report가 합계를 낸다', async () => {
  const t = makeIo({ fetch: market(6, new Set()), now: at('09:50') });
  writeFileSync(join(t.dir, 'sector-dry.json'), JSON.stringify({
    version: 1, date: DATE, entries: 1, usedSectors: ['반도체'], closed: [],
    positions: [{ sector: '반도체', symbol: '005930', name: '삼성전자', qty: 5, buyPrice: 104_000, boughtAt: at('09:30') }],
  }));
  await run(['sector'], t.io);
  const sell = t.result().data.sells[0];
  expect(sell).toMatchObject({ symbol: '005930', reason: '손절 −2%' });
  expect(sell.pnl).toBeLessThan(0);
  const r = makeIo({ dir: t.dir, now: at('16:00') });
  await run(['sector', 'report'], r.io);
  expect(r.result().data).toMatchObject({ trades: 1, wins: 0, open: [] });
});

it('15:00에는 남은 포지션을 모두 정리한다', async () => {
  const t = makeIo({ fetch: market(36, new Set()), now: at('15:00') });
  writeFileSync(join(t.dir, 'sector-dry.json'), JSON.stringify({
    version: 1, date: DATE, entries: 1, usedSectors: ['반도체'], closed: [],
    positions: [{ sector: '반도체', symbol: '005930', name: '삼성전자', qty: 5, buyPrice: 100_000, boughtAt: at('10:00') }],
  }));
  await run(['sector'], t.io);
  expect(t.result().data.sells[0].reason).toBe('15:00 정리');
});

it('잘못된 인자는 네트워크보다 먼저 거절하고, MCP에는 내보내지 않는다', async () => {
  const f = fakeFetch(() => { throw new Error('호출하면 안 돼요'); });
  for (const argv of [['sector', '--yes'], ['sector', '남은인자']]) {
    const t = makeIo({ fetch: f, now: at('10:00') });
    await run(argv, t.io);
    expect(t.result().error.code).toBe('invalid-args');
  }
  expect(f.calls).toHaveLength(0);
  expect(TOOLS.some((x) => x.name === 'sector')).toBe(false);
  expect(existsSync(join(makeIo().dir, 'sector-dry.json'))).toBe(false);
});
