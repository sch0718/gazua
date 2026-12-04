import type { Command } from '../context';
import { CliError } from '../errors';
import { runSector, runSectorReport } from '../sector/run';

/** 분야 흐름 단타(연습 전용): 15분 흐름으로 분야를 읽고 대표주를 가상 매매한다. 실주문은 없다. */
export const sector: Command = async (ctx) => {
  if (ctx.args.yes) throw new CliError('invalid-args', 'sector는 --yes를 받지 않아요');
  const [sub, ...rest] = ctx.args.positionals;
  if (rest.length || (sub !== undefined && sub !== 'report')) throw new CliError('invalid-args', 'sector는 report 외의 위치 인자를 받지 않아요');
  return sub === 'report' ? runSectorReport(ctx) : runSector(ctx);
};
