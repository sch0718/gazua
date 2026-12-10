import { statSync } from 'node:fs';
import { afterEach, expect, it } from 'vitest';
import { cleanupDirs, tempDir } from '../testing';
import { appendJournal, journalPath, runReport, type JournalEntry } from './journal';

afterEach(cleanupDirs);
const entry = (o: Partial<JournalEntry>): JournalEntry => ({ date: '2026-12-10', book: 'regime-ma200', bookName: '200일선 추세 추종(시황)', side: 'BUY', symbol: '005930', name: '삼성전자', qty: 10, price: 1000, reason: '매수 조건', ...o });

it('기록이 없으면 빈 결과다', () => {
  expect(runReport({ dir: tempDir() })).toEqual({ since: null, books: [] });
});
it('전략별 실현 손익을 평균 매수가로 계산하고 산 날의 시황에 모은다', () => {
  const dir = tempDir();
  appendJournal(dir, entry({ regime: 'up' }));
  appendJournal(dir, entry({ date: '2026-12-11', regime: 'range', qty: 10, price: 1200 }));
  appendJournal(dir, entry({ date: '2026-12-14', regime: 'crash', side: 'SELL', qty: 5, price: 1300 }));
  appendJournal(dir, entry({ book: 'preset-ma200', bookName: '200일선 추세 추종', side: 'SELL', qty: 3, price: 900 }));
  expect(statSync(journalPath(dir)).mode & 0o777).toBe(0o600);
  expect(runReport({ dir })).toEqual({ since: '2026-12-10', books: [
    { id: 'regime-ma200', name: '200일선 추세 추종(시황)', buys: 2, sells: 1, realized: 1000, byRegime: { up: 1000 }, unmatchedSells: 0,
      open: [{ symbol: '005930', name: '삼성전자', qty: 15, avgPrice: 1100 }] },
    // 기록을 시작하기 전에 산 것은 손익을 모른다.
    { id: 'preset-ma200', name: '200일선 추세 추종', buys: 0, sells: 1, realized: 0, byRegime: {}, unmatchedSells: 1, open: [] },
  ] });
});
