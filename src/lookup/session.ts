/** One find_people or get_contact request: every paid call goes through here. */
import { createModel, type Model } from '../data/ai';
import { getCached, putCached, reserveSpend, settleSpend } from '../data/store';
import { createTreg, type Treg } from '../data/treg';
import type { Env } from '../env';
import type { Endpoint } from '../rules';

export class OverBudget extends Error {}

export interface Services {
  treg?: Treg;
  model?: Model;
}

export class Session {
  readonly treg: Treg;
  readonly model: Model;

  constructor(
    readonly env: Env,
    readonly userId: string,
    public lookupKey: string,
    services: Services = {},
  ) {
    this.treg = services.treg ?? createTreg(env);
    this.model = services.model ?? createModel(env);
  }

  async call(endpoint: Endpoint, params: Record<string, string>): Promise<any> {
    const reserved = await reserveSpend(this.env, this.userId, this.lookupKey, Math.round(endpoint.capUsd * 1_000_000));
    if (reserved === null) throw new OverBudget('Spending limit reached');
    let cost = 0;
    try {
      const answer = await this.treg.call(endpoint, params);
      cost = answer.costMicro;
      return answer.data;
    } finally {
      await settleSpend(this.env, reserved, cost);
    }
  }

  /** Check the cache before paying. A null result is not saved. */
  async cached<T>(
    kind: string,
    key: string,
    keepMs: number,
    load: () => Promise<T | null>,
    subjects: (value: T) => Promise<string[]> = async () => [],
  ): Promise<T | null> {
    const hit = await getCached<T>(this.env, kind, key);
    if (hit !== null) return hit;
    const value = await load();
    if (value !== null) await putCached(this.env, kind, key, value, keepMs, await subjects(value));
    return value;
  }
}
