import { describe, expect, it } from 'vitest';
import { jobFocus } from '../src/lookup/job-focus';

describe('jobFocus', () => {
  it('splits a title into the role, team and function', () => {
    expect(jobFocus('Senior Software Engineer , Perception ')).toEqual({ role: 'Software Engineer', team: 'Perception', field: 'engineering' });
    expect(jobFocus('Software Engineer - Remote')).toMatchObject({ team: null });
    expect(jobFocus('Manager, Software Engineering')).toMatchObject({ role: 'Software Engineering Manager', field: 'engineering' });
    expect(jobFocus('Chief of Staff')).toMatchObject({ role: 'Chief of Staff' });
  });
});
