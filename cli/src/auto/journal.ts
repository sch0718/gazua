import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REGIMES, type Regime } from '../../../src/lib/sim/templates';
import { ensureDir, FILE_MODE } from '../config';
import type { Ctx } from '../context';
import type { AutoTrade } from './ledger';

/** 연습 거래 한 줄. 원장은 그날 거래만 남기므로 날짜와 그날 시황을 여기에 쌓아 둔다. */
export interface JournalEntry extends AutoTrade { date: string; book: string; bookName: string; regime?: Regime }
export const journalPath = (dir: string): string => join(dir, 'auto-trades.jsonl');

export function appendJournal(dir: string, entry: JournalEntry): void {
  try {
    ensureDir(dir);
    appendFileSync(journalPath(dir), `${JSON.stringify(entry)}\n`, { mode: FILE_MODE });
  } catch { /* 집계용 기록이라 못 써도 판정과 원장은 그대로 둔다. */ }
}

function readJournal(dir: string): JournalEntry[] {
  let raw: string;
  try { raw = readFileSync(journalPath(dir), 'utf8'); } catch { return []; }
  return raw.split('\n').flatMap((line) => {
    try {
      const e = JSON.parse(line) as JournalEntry;
      return typeof e.book === 'string' && typeof e.symbol === 'string' && e.qty > 0 && e.price > 0 && (e.side === 'BUY' || e.side === 'SELL') ? [e] : [];
    } catch { return []; }
  });
}

interface BookReport {
  id: string; name: string; buys: number; sells: number;
  /** 판 수량의 (매도가 − 평균 매수가) 합. 수수료·세금은 없다. */
  realized: number;
  /** 산 날의 시황별 실현 손익 */
  byRegime: Record<string, number>;
  open: { symbol: string; name: string; qty: number; avgPrice: number }[];
  /** 기록을 시작하기 전에 산 것을 판 줄 수(손익을 계산하지 못한다) */
  unmatchedSells: number;
}

/** 기록을 전략(원장)별로 모아 실현 손익과 산 날 시황별 손익을 낸다. 네트워크를 쓰지 않는다. */
export function runReport(ctx: Pick<Ctx, 'dir'>): { since: string | null; books: BookReport[] } {
  const entries = readJournal(ctx.dir);
  const books = new Map<string, BookReport & { lots: Map<string, { name: string; qty: number; cost: number; regime: string }> }>();
  for (const e of entries) {
    if (!books.has(e.book)) books.set(e.book, { id: e.book, name: e.bookName, buys: 0, sells: 0, realized: 0, byRegime: {}, open: [], unmatchedSells: 0, lots: new Map() });
    const book = books.get(e.book)!;
    const lot = book.lots.get(e.symbol);
    if (e.side === 'BUY') {
      book.buys++;
      if (lot) { lot.qty += e.qty; lot.cost += e.qty * e.price; }
      else book.lots.set(e.symbol, { name: e.name, qty: e.qty, cost: e.qty * e.price, regime: e.regime ?? 'unknown' });
      continue;
    }
    book.sells++;
    if (!lot || lot.qty < e.qty) { book.unmatchedSells++; continue; }
    const avg = lot.cost / lot.qty, pnl = Math.round((e.price - avg) * e.qty);
    book.realized += pnl;
    book.byRegime[lot.regime] = (book.byRegime[lot.regime] ?? 0) + pnl;
    lot.qty -= e.qty;
    lot.cost -= avg * e.qty;
    if (!lot.qty) book.lots.delete(e.symbol);
  }
  const order = [...REGIMES.map((r) => r.id as string), 'unknown'];
  return {
    since: entries[0]?.date ?? null,
    books: [...books.values()].map(({ lots, byRegime, ...book }) => ({
      ...book,
      byRegime: Object.fromEntries(order.filter((r) => r in byRegime).map((r) => [r, byRegime[r]])),
      open: [...lots].map(([symbol, l]) => ({ symbol, name: l.name, qty: l.qty, avgPrice: Math.round(l.cost / l.qty) })),
    })),
  };
}
