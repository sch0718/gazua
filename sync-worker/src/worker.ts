import { defaultDeps } from '@sch0718/firebase-session/worker';
import type { SyncEnv } from './env';
import { handle } from './handler';
import { purge } from './purge';

// isolate마다 하나. 공개 인증서를 max-age 동안 재사용한다.
const deps = defaultDeps();

export default {
  fetch: (req: Request, env: SyncEnv): Promise<Response> => handle(req, env, deps),
  async scheduled(_controller: unknown, env: SyncEnv): Promise<void> {
    const r = await purge(env, Date.now());
    console.log(`purge profiles=${r.profiles} shares=${r.shares} sessions=${r.sessions} cliGrants=${r.cliGrants} cliTokens=${r.cliTokens} inviteAttempts=${r.inviteAttempts}`);
  },
};
