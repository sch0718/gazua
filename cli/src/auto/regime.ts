import { join } from 'node:path';
import { REGIMES, type Regime } from '../../../src/lib/sim/templates';
import { readJsonFile, writeJsonFile } from '../config';
import type { Ctx } from '../context';
import { NAVER, naverGet, parseDayBars } from '../naverMarket';

const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
export const regimeTitle = (regime: Regime): string => REGIMES.find((r) => r.id === regime)!.title;

/** docs/regime-presets.md의 시황 구분 규칙. closes는 판정 시점까지의 KOSPI 종가(오름차순)이고, 120일선을 쓰려면 121개가 필요하다. */
export function regimeOf(closes: number[]): Regime | null {
  const i = closes.length - 1;
  if (i < 120 || closes.some((c) => !(c > 0))) return null;
  const returns = closes.slice(i - 20).map((c, j, a) => (j ? c / a[j - 1] - 1 : 0)).slice(1);
  const avg = mean(returns);
  const volatility = Math.sqrt(mean(returns.map((r) => (r - avg) ** 2)));
  const fromHigh = closes[i] / Math.max(...closes.slice(i - 59)) - 1;
  const r10 = closes[i] / closes[i - 10] - 1, r60 = closes[i] / closes[i - 60] - 1;
  const ma120 = mean(closes.slice(i - 119));
  if ((volatility >= 0.02 && fromHigh <= -0.08) || r10 <= -0.08) return 'crash';
  if (closes[i] > ma120 && r60 >= 0.05) return 'up';
  if (closes[i] < ma120 && r60 <= -0.05) return 'down';
  return 'range';
}

const valid = (value: unknown): value is Regime => REGIMES.some((r) => r.id === value);
export const regimePath = (dir: string): string => join(dir, 'auto-regime.json');

/** 그날 저장해 둔 시황. 요약처럼 네트워크 없이 읽을 때 쓴다. */
export function savedRegime(dir: string, today: string): Regime | null {
  const saved = readJsonFile<{ date?: unknown; regime?: unknown }>(regimePath(dir));
  return saved?.date === today && valid(saved.regime) ? saved.regime : null;
}

/** 전일 종가까지로 오늘 시황을 정한다. 하루에 한 번만 받아 파일에 둔다. 못 정하면 null이고, 다음 실행에서 다시 시도한다. */
export async function todayRegime(ctx: Pick<Ctx, 'dir' | 'fetch' | 'sleep'>, today: string): Promise<Regime | null> {
  const saved = savedRegime(ctx.dir, today);
  if (saved) return saved;
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - 300 * 86_400_000).toISOString().slice(0, 10);
  const days = parseDayBars(await naverGet(ctx, NAVER.indexDay('KOSPI', from.replaceAll('-', '') + '0000', today.replaceAll('-', '') + '2359')));
  const regime = regimeOf(days.filter((b) => b.date < today).map((b) => b.close));
  if (regime) writeJsonFile(regimePath(ctx.dir), { date: today, regime });
  return regime;
}
