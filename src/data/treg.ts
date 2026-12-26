/** The only place that talks to Treg. */
import { Treg as TregClient, TregError } from '@superdesign/treg-sdk';
import type { Env } from '../env';
import type { Endpoint } from '../rules';
import { createMockTreg } from './mock-treg';

export interface TregAnswer {
  data: any;
  costMicro: number;
}

export interface Treg {
  /** GET sends `params` as the query; POST sends them as the JSON body. */
  call(endpoint: Endpoint, params: Record<string, string>): Promise<TregAnswer>;
}

export function createTreg(env: Env): Treg {
  if (env.DATA_MODE === 'mock') return createMockTreg();
  if (!env.TREG_TOKEN) throw new Error('TREG_TOKEN is not set');
  const client = new TregClient({ token: env.TREG_TOKEN });
  return {
    async call(endpoint, params) {
      // The same key on the retry means a call that did go through is not billed twice.
      const idempotencyKey = crypto.randomUUID();
      const attempt = async () => {
        const response = await client.call(endpoint.id, {
          method: endpoint.method,
          ...(endpoint.method === 'GET' ? { params } : { body: params }),
          maxCostUsd: endpoint.capUsd,
          idempotencyKey,
          signal: AbortSignal.timeout(45_000),
        });
        // A replay reports 0; the first attempt's charge is in this header.
        const original = Number(response.headers.get('x-treg-original-cost-micro') ?? 0);
        return { data: response.data as any, costMicro: response.costMicro || original };
      };
      try {
        return await attempt();
      } catch (error) {
        if (error instanceof TregError && error.status === 404 && 'missIs404' in endpoint) {
          return { data: null, costMicro: 0 };
        }
        // Retry once, only for timeouts and server errors. A refusal would just be refused again.
        if (error instanceof TregError && error.status < 500) throw error;
        return attempt();
      }
    },
  };
}
