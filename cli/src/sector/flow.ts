import { kstDate, kstMinuteOfDay } from '../../../src/lib/time/kst';
import type { Bar10 } from '../naverMarket';

export const STEP = 15 * 60_000;
const BAR = 600_000;
const MAX_GAP = 30 * 60_000;

export interface FlowParams {
  /** 장 시작 대비 분야 상승률 하한(%) */
  minRisePct: number;
  /** 직전 15분보다 오른 종목의 비율 하한 */
  minBreadth: number;
  /** 장 시작 대비 이만큼(%) 넘게 오른 종목은 쫓아 사지 않는다 */
  maxChasePct: number;
  stopPct: number;
  takePct: number;
  maxEntriesPerDay: number;
  positionPct: number;
}
export const DEFAULT_PARAMS: FlowParams = { minRisePct: 0.5, minBreadth: 0.5, maxChasePct: 5, stopPct: 2, takePct: 5, maxEntriesPerDay: 3, positionPct: 10 };

export interface Point { t: number; ret: number }
export interface SectorPoint extends Point { n: number; up: number }

/**
 * 그날 10분봉을 15분 경계(09:15, 09:30, …)로 보간한 장 시작 대비 누적 수익률(비율).
 * 기준가는 그날 첫 10분봉 종가다. 봉이 30분 넘게 비면 그 구간은 건너뛴다.
 */
export function cumulative15(bars: Bar10[], date: string, now: number): Point[] {
  const day = bars.filter((b) => kstDate(b.end) === date && b.end - BAR <= now && b.close > 0).sort((a, b) => a.end - b.end);
  if (day.length < 2) return [];
  const base = day[0].close, first = day[0].end, last = day.at(-1)!.end;
  const midnight = first - kstMinuteOfDay(first) * 60_000;
  const out: Point[] = [];
  for (let m = 555; m <= 930; m += 15) {
    const t = midnight + m * 60_000;
    if (t <= first || t > last || t > now) continue;
    const j = day.findIndex((b) => b.end >= t);
    const hi = day[j], lo = day[j - 1] ?? hi;
    if (hi.end - lo.end > MAX_GAP) continue;
    const price = hi.end === lo.end ? hi.close : lo.close + (hi.close - lo.close) * ((t - lo.end) / (hi.end - lo.end));
    out.push({ t, ret: price / base - 1 });
  }
  return out;
}

export interface SymbolFlow { code: string; name: string; points: Point[]; price: number }
export interface SectorFlow { name: string; points: SectorPoint[]; symbols: SymbolFlow[] }

export function symbolFlow(code: string, name: string, bars: Bar10[], date: string, now: number): SymbolFlow | null {
  const points = cumulative15(bars, date, now);
  const last = bars.filter((b) => b.end - BAR <= now).sort((a, b) => a.end - b.end).at(-1);
  // 마지막 봉이 30분 넘게 묵었으면 현재가로 쓰지 않는다(거래정지·조회 지연).
  if (!last || now - (last.end - BAR) > MAX_GAP || kstDate(last.end) !== date) return null;
  return { code, name, points, price: last.close };
}

/** 종목 수익률을 같은 비중으로 평균낸 분야 흐름. 절반 미만의 종목만 값이 있는 경계는 버린다. */
export function sectorFlow(name: string, symbols: SymbolFlow[]): SectorFlow {
  const times = [...new Set(symbols.flatMap((s) => s.points.map((p) => p.t)))].sort((a, b) => a - b);
  const need = Math.max(1, Math.ceil(symbols.length / 2));
  const points: SectorPoint[] = [];
  for (const t of times) {
    const rets = symbols.flatMap((s) => { const p = s.points.find((x) => x.t === t); return p ? [p.ret] : []; });
    if (rets.length < need) continue;
    const up = symbols.filter((s) => {
      const a = s.points.find((x) => x.t === t), b = s.points.find((x) => x.t === t - STEP);
      return a && b && a.ret > b.ret;
    }).length;
    points.push({ t, ret: rets.reduce((x, y) => x + y, 0) / rets.length, n: symbols.length, up });
  }
  return { name, points, symbols };
}

export interface Verdict { ok: boolean; why: string }
const pct = (v: number) => `${(v * 100).toFixed(2)}%`;

/** 분야 지수가 15분봉 2개 연속 올랐고, 장 시작 대비 하한 이상이며, 코스피 대용보다 강하고, 오르는 종목이 절반 이상이면 진입. */
export function entrySignal(flow: SectorFlow, bench: Point[], p: FlowParams): Verdict {
  const [a, b, c] = flow.points.slice(-3).reverse();
  if (!a || !b || !c || a.t - b.t !== STEP || b.t - c.t !== STEP) return { ok: false, why: '15분봉이 3개 이어지지 않았어요' };
  if (!(a.ret > b.ret && b.ret > c.ret)) return { ok: false, why: '2개 연속 상승이 아니에요' };
  if (a.ret < p.minRisePct / 100) return { ok: false, why: `장 시작 대비 ${pct(a.ret)}로 하한(${p.minRisePct}%) 아래예요` };
  const ref = bench.find((x) => x.t === a.t);
  if (!ref) return { ok: false, why: '기준 지수 값이 없어요' };
  if (a.ret <= ref.ret) return { ok: false, why: `기준 지수(${pct(ref.ret)})보다 약해요` };
  if (a.up / a.n < p.minBreadth) return { ok: false, why: `오르는 종목이 ${a.up}/${a.n}로 적어요` };
  return { ok: true, why: `분야 ${pct(a.ret)}, 기준 ${pct(ref.ret)}, 상승 종목 ${a.up}/${a.n}` };
}

/** 분야 지수가 15분봉 2개 연속 내리면 청산. */
export function exitSignal(flow: SectorFlow): Verdict {
  const [a, b, c] = flow.points.slice(-3).reverse();
  if (!a || !b || !c || a.t - b.t !== STEP || b.t - c.t !== STEP) return { ok: false, why: '' };
  return a.ret < b.ret && b.ret < c.ret ? { ok: true, why: '분야 흐름이 15분봉 2개 연속 내렸어요' } : { ok: false, why: '' };
}

/** 직전 15분에 오른 종목 중 장 시작 대비 상승이 하한 이하인 것 가운데 가장 덜 오른 종목(대표주 목록 순서가 앞선 것이 우선). */
export function pickLeader(flow: SectorFlow, p: FlowParams): SymbolFlow | null {
  const t = flow.points.at(-1)?.t;
  if (t === undefined) return null;
  const rows = flow.symbols.flatMap((s, i) => {
    const a = s.points.find((x) => x.t === t), b = s.points.find((x) => x.t === t - STEP);
    return a && b && a.ret > b.ret && a.ret <= p.maxChasePct / 100 ? [{ s, i, ret: a.ret }] : [];
  });
  rows.sort((x, y) => x.ret - y.ret || x.i - y.i);
  return rows[0]?.s ?? null;
}
