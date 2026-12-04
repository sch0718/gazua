import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { kstDate, kstMinuteOfDay, kstWeekday } from '../../../src/lib/time/kst';
import { tickDown, tickUp } from '../auto/tick';
import { writeJsonFile } from '../config';
import type { Ctx } from '../context';
import { CliError } from '../errors';
import { NAVER, naverGet, parseDomesticWeek, type Bar10 } from '../naverMarket';
import { cumulative15, DEFAULT_PARAMS, entrySignal, exitSignal, pickLeader, sectorFlow, symbolFlow, type FlowParams, type SectorFlow, type SymbolFlow } from './flow';

export interface SectorDef { name: string; symbols: { code: string; name: string }[] }
/** 분야별 대표주(시총 큰 순서 위주). ~/.config/gazua/sector.json의 { "sectors": [...] }로 바꿀 수 있다. */
export const DEFAULT_SECTORS: SectorDef[] = [
  { name: '반도체', symbols: [{ code: '005930', name: '삼성전자' }, { code: '000660', name: 'SK하이닉스' }, { code: '042700', name: '한미반도체' }] },
  { name: '2차전지', symbols: [{ code: '373220', name: 'LG에너지솔루션' }, { code: '006400', name: '삼성SDI' }, { code: '003670', name: '포스코퓨처엠' }, { code: '247540', name: '에코프로비엠' }] },
  { name: '바이오', symbols: [{ code: '207940', name: '삼성바이오로직스' }, { code: '068270', name: '셀트리온' }, { code: '196170', name: '알테오젠' }] },
  { name: '조선·방산', symbols: [{ code: '329180', name: 'HD현대중공업' }, { code: '012450', name: '한화에어로스페이스' }, { code: '042660', name: '한화오션' }, { code: '064350', name: '현대로템' }] },
  { name: '금융', symbols: [{ code: '105560', name: 'KB금융' }, { code: '055550', name: '신한지주' }, { code: '086790', name: '하나금융지주' }] },
  { name: '자동차', symbols: [{ code: '005380', name: '현대차' }, { code: '000270', name: '기아' }, { code: '012330', name: '현대모비스' }] },
  { name: '인터넷·게임', symbols: [{ code: '035420', name: 'NAVER' }, { code: '035720', name: '카카오' }, { code: '259960', name: '크래프톤' }] },
];
/** 코스피 대용(KODEX 200) */
export const BENCH_CODE = '069500';
export const MAX_SECTOR_SYMBOLS = 30;
const ENTRY_FROM = 585; // 09:45(15분봉 3개가 모이는 시각)
const ENTRY_UNTIL = 870; // 14:30
const FLAT_AT = 900; // 15:00 전량 정리

export interface SectorPosition { sector: string; symbol: string; name: string; qty: number; buyPrice: number; boughtAt: number }
export interface SectorClosed extends SectorPosition { sellPrice: number; soldAt: number; reason: string; pnl: number; pnlPct: number }
export interface SectorLedger {
  version: 1;
  date: string;
  entries: number;
  usedSectors: string[];
  lastBoundary?: number;
  positions: SectorPosition[];
  closed: SectorClosed[];
}
const emptyLedger = (date: string): SectorLedger => ({ version: 1, date, entries: 0, usedSectors: [], positions: [], closed: [] });
const ledgerPath = (dir: string) => join(dir, 'sector-dry.json');
const signalsPath = (dir: string) => join(dir, 'sector-signals.jsonl');

function readLedger(dir: string, date: string): SectorLedger {
  let raw: string;
  try { raw = readFileSync(ledgerPath(dir), 'utf8'); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return emptyLedger(date);
    throw new CliError('invalid-args', `분야 단타 원장을 읽을 수 없어요: ${ledgerPath(dir)}`);
  }
  let value: SectorLedger;
  try { value = JSON.parse(raw) as SectorLedger; } catch { throw new CliError('invalid-args', `분야 단타 원장을 읽을 수 없어요: ${ledgerPath(dir)}`); }
  if (value?.version !== 1 || !Array.isArray(value.positions) || !Array.isArray(value.closed) || !Array.isArray(value.usedSectors)) {
    throw new CliError('invalid-args', `분야 단타 원장을 읽을 수 없어요: ${ledgerPath(dir)}`);
  }
  return value.date === date ? value : { ...value, date, entries: 0, usedSectors: [], lastBoundary: undefined };
}

function readSectors(dir: string): SectorDef[] {
  let raw: string;
  try { raw = readFileSync(join(dir, 'sector.json'), 'utf8'); } catch { return DEFAULT_SECTORS; }
  try {
    const sectors = (JSON.parse(raw) as { sectors?: SectorDef[] }).sectors;
    const ok = Array.isArray(sectors) && sectors.length > 0 && sectors.every((s) => typeof s.name === 'string' && Array.isArray(s.symbols) && s.symbols.length > 0 && s.symbols.every((x) => /^\d{6}$/.test(x.code) && typeof x.name === 'string'));
    if (!ok || sectors!.reduce((n, s) => n + s.symbols.length, 0) > MAX_SECTOR_SYMBOLS) throw new Error();
    return sectors!;
  } catch {
    throw new CliError('invalid-args', 'sector.json 형식이 맞지 않아요(분야마다 name과 6자리 코드 종목, 전체 30종목 이하)');
  }
}

function num(env: Ctx['env'], key: string, fallback: number, min: number, max: number): number {
  const raw = env[key];
  if (raw === undefined || raw.trim() === '') return fallback;
  const v = Number(raw);
  if (!Number.isFinite(v) || v < min || v > max) throw new CliError('invalid-args', `${key}는 ${min}~${max} 사이 숫자여야 해요`);
  return v;
}

export function readSectorConfig(env: Ctx['env']): { params: FlowParams; seed: number; buySlipPct: number; sellSlipPct: number } {
  const d = DEFAULT_PARAMS;
  return {
    params: { ...d, takePct: num(env, 'SECTOR_TAKE_PCT', d.takePct, 0.5, 30), stopPct: num(env, 'SECTOR_STOP_PCT', d.stopPct, 0.5, 30), maxEntriesPerDay: num(env, 'SECTOR_MAX_ENTRIES', d.maxEntriesPerDay, 1, 20), positionPct: num(env, 'SECTOR_POSITION_PCT', d.positionPct, 1, 100) },
    seed: num(env, 'SECTOR_SEED', 10_000_000, 100_000, 1e11),
    buySlipPct: num(env, 'SECTOR_BUY_SLIPPAGE_PCT', 0.3, 0, 5),
    sellSlipPct: num(env, 'SECTOR_SELL_SLIPPAGE_PCT', 0.3, 0, 10),
  };
}

async function fetchBars(ctx: Ctx, code: string): Promise<Bar10[]> {
  try { return parseDomesticWeek(await naverGet(ctx, NAVER.itemWeek(code))); } catch { return []; }
}

export interface SectorRunResult {
  skipped?: 'hours';
  date?: string;
  buys: { sector: string; symbol: string; name: string; qty: number; price: number; reason: string }[];
  sells: { sector: string; symbol: string; name: string; qty: number; price: number; reason: string; pnl: number }[];
  sectors: { name: string; retPct: number | null; up: string; entry: string }[];
}

export async function runSector(ctx: Ctx): Promise<SectorRunResult | { skipped: 'hours' }> {
  const now = ctx.now(), date = kstDate(now), minute = kstMinuteOfDay(now), wd = kstWeekday(date);
  if (wd < 1 || wd > 5 || minute < 545 || minute > 920) return { skipped: 'hours' };
  const cfg = readSectorConfig(ctx.env), sectors = readSectors(ctx.dir), p = cfg.params;
  const ledger = readLedger(ctx.dir, date);

  const codes = [...new Set(sectors.flatMap((s) => s.symbols.map((x) => x.code)))];
  const bars = new Map<string, Bar10[]>();
  for (const code of [BENCH_CODE, ...codes]) bars.set(code, await fetchBars(ctx, code));
  if (kstDate(now) !== date) return { skipped: 'hours' };
  const bench = cumulative15(bars.get(BENCH_CODE) ?? [], date, now);
  const flows: SectorFlow[] = sectors.map((s) => sectorFlow(s.name, s.symbols.flatMap((x) => {
    const f = symbolFlow(x.code, x.name, bars.get(x.code) ?? [], date, now);
    return f ? [f] : [];
  })));
  const priceOf = (code: string): number | undefined => flows.flatMap((f) => f.symbols).find((s) => s.code === code)?.price;

  const out: SectorRunResult = { date, buys: [], sells: [], sectors: [] };
  const save = () => writeJsonFile(ledgerPath(ctx.dir), ledger);

  // 청산: 15:00, 전날 남은 것, 손절, 익절, 분야 하락 순서로 먼저 걸리는 것
  for (const pos of [...ledger.positions]) {
    const price = priceOf(pos.symbol);
    if (price === undefined) continue;
    const flow = flows.find((f) => f.name === pos.sector);
    let reason: string | undefined;
    if (kstDate(pos.boughtAt) < date) reason = '전날 남은 포지션 정리';
    else if (minute >= FLAT_AT) reason = '15:00 정리';
    else if (price <= pos.buyPrice * (1 - p.stopPct / 100)) reason = `손절 −${p.stopPct}%`;
    else if (price >= pos.buyPrice * (1 + p.takePct / 100)) reason = `익절 +${p.takePct}%`;
    else if (flow && exitSignal(flow).ok) reason = exitSignal(flow).why;
    if (!reason) continue;
    const sellPrice = tickDown(price * (1 - cfg.sellSlipPct / 100));
    if (sellPrice <= 0) continue;
    const pnl = (sellPrice - pos.buyPrice) * pos.qty;
    ledger.positions = ledger.positions.filter((x) => x !== pos);
    ledger.closed.push({ ...pos, sellPrice, soldAt: now, reason, pnl, pnlPct: (sellPrice / pos.buyPrice - 1) * 100 });
    out.sells.push({ sector: pos.sector, symbol: pos.symbol, name: pos.name, qty: pos.qty, price: sellPrice, reason, pnl });
    save();
  }

  // 신호 판정과 진입
  const snapshot: Record<string, unknown> = {};
  for (const flow of flows) {
    const verdict = entrySignal(flow, bench, p);
    const last = flow.points.at(-1);
    out.sectors.push({ name: flow.name, retPct: last ? Number((last.ret * 100).toFixed(2)) : null, up: last ? `${last.up}/${last.n}` : '-', entry: verdict.ok ? '진입 신호' : verdict.why });
    snapshot[flow.name] = { ret: last?.ret ?? null, up: last?.up ?? null, n: last?.n ?? null, entry: verdict.ok, why: verdict.why };
    if (!verdict.ok || minute < ENTRY_FROM || minute >= ENTRY_UNTIL) continue;
    if (ledger.entries >= p.maxEntriesPerDay || ledger.usedSectors.includes(flow.name) || ledger.positions.some((x) => x.sector === flow.name)) continue;
    const leader: SymbolFlow | null = pickLeader(flow, p);
    if (!leader || ledger.positions.some((x) => x.symbol === leader.code)) continue;
    const price = tickUp(leader.price * (1 + cfg.buySlipPct / 100));
    const qty = Math.floor((cfg.seed * p.positionPct / 100) / price);
    if (qty < 1) continue;
    ledger.entries += 1;
    ledger.usedSectors.push(flow.name);
    ledger.positions.push({ sector: flow.name, symbol: leader.code, name: leader.name, qty, buyPrice: price, boughtAt: now });
    out.buys.push({ sector: flow.name, symbol: leader.code, name: leader.name, qty, price, reason: verdict.why });
    save();
  }

  // 15분 경계마다 분야 흐름을 한 줄 남긴다(신호 기록)
  const boundary = Math.max(0, ...flows.flatMap((f) => f.points.map((x) => x.t)));
  if (boundary > (ledger.lastBoundary ?? 0)) {
    mkdirSync(ctx.dir, { recursive: true, mode: 0o700 });
    appendFileSync(signalsPath(ctx.dir), `${JSON.stringify({ t: boundary, date, bench: bench.at(-1)?.ret ?? null, sectors: snapshot })}\n`, { mode: 0o600 });
    ledger.lastBoundary = boundary;
  }
  save();
  return out;
}

export interface SectorReport {
  trades: number; wins: number; pnl: number;
  bySector: { sector: string; trades: number; wins: number; pnl: number }[];
  open: { sector: string; symbol: string; name: string; qty: number; buyPrice: number }[];
}

/** 쌓인 연습 거래의 합계. 수수료·세금은 빼지 않았다. */
export async function runSectorReport(ctx: Ctx): Promise<SectorReport> {
  const ledger = readLedger(ctx.dir, kstDate(ctx.now()));
  const map = new Map<string, { trades: number; wins: number; pnl: number }>();
  for (const c of ledger.closed) {
    const row = map.get(c.sector) ?? { trades: 0, wins: 0, pnl: 0 };
    row.trades += 1; row.pnl += c.pnl; if (c.pnl > 0) row.wins += 1;
    map.set(c.sector, row);
  }
  const bySector = [...map].map(([sector, v]) => ({ sector, ...v })).sort((a, b) => b.pnl - a.pnl);
  return {
    trades: ledger.closed.length, wins: ledger.closed.filter((c) => c.pnl > 0).length, pnl: ledger.closed.reduce((s, c) => s + c.pnl, 0), bySector,
    open: ledger.positions.map(({ sector, symbol, name, qty, buyPrice }) => ({ sector, symbol, name, qty, buyPrice })),
  };
}
