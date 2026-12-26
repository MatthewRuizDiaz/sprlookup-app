import { handleManualApproval, MANUAL_PATH } from './data/removals';
import { purgeExpired } from './data/store';
import type { Env } from './env';
import { handleWeb } from './web';

export default {
  fetch: (request: Request, env: Env, ctx: ExecutionContext) =>
    new URL(request.url).pathname === MANUAL_PATH ? handleManualApproval(request, env) : handleWeb(request, env, ctx),
  scheduled: (_event: ScheduledController, env: Env, ctx: ExecutionContext) => ctx.waitUntil(purgeExpired(env)),
} satisfies ExportedHandler<Env>;
