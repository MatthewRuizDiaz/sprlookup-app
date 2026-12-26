import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { mockAnswer } from '../src/data/mock-treg';
import type { Treg } from '../src/data/treg';
import { findPeople } from '../src/lookup';
import { sameCompany, writtenIn } from '../src/lookup/records';
import { ENDPOINTS } from '../src/rules';
import { testEnv } from './setup';

const named = (...names: string[]) => names.map((name) => ({ name }));
const pick = (wanted: string, ...names: string[]) => sameCompany(wanted, named(...names))?.name;

// Opening of the HP posting that once led to a company called HPI.
const HP = 'Software Engineer Description - Job Summary The HP Poly Video group is looking to hire.';

describe('company names', () => {
  it('takes the named company, not a similar one', () => {
    expect(pick('HP', 'Hewlett Packard Enterprise', 'HP', 'HP Tuners')).toBe('HP');
    expect(pick('HP Inc.', 'HP', 'Hewlett Packard Enterprise')).toBe('HP');
    expect(pick('HP', 'HPI', 'HP Tuners', 'HP Hood LLC')).toBeUndefined();
  });

  it('allows for legal and everyday names', () => {
    expect(pick('Meta Platforms, Inc.', 'Meta')).toBe('Meta');
    expect(pick('JPMorgan Chase & Co.', 'JPMorganChase')).toBe('JPMorganChase');
    expect(pick('Uber', 'Uber Technologies')).toBe('Uber Technologies');
    expect(pick('Block', 'Block (formerly Square)')).toBe('Block (formerly Square)');
    expect(pick('Nestle', 'Nestlé')).toBe('Nestlé');
  });

  it('finds a name only when the text says it', () => {
    expect(writtenIn('HP Inc.', HP)).toBe('HP');
    expect(writtenIn('HPI', HP)).toBeNull();
    expect(writtenIn('Nestle', 'Work at Nestlé.')).toBe('Nestle');
  });

  it('stops before the people search when only a similar name exists', async () => {
    const called: string[] = [];
    const treg: Treg = {
      async call(endpoint, params) {
        called.push(endpoint.id);
        const similar = { elements: [{ name: `${params.search} Partners`, universalName: 'partners' }] };
        return { data: endpoint.id === ENDPOINTS.companySearch.id ? similar : mockAnswer(endpoint, params), costMicro: 0 };
      },
    };
    const result = await findPeople({ ...testEnv, ...env }, 'u-match', { input: 'Zyx', reason: 'sales' }, { treg });
    expect(result.status).toBe('company_not_found');
    expect(called).toEqual([ENDPOINTS.companySearch.id]);
  });
});
