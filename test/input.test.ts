import { describe, expect, it } from 'vitest';
import { parseInput } from '../src/lookup/input';
import { namesAnotherEmployer, redact } from '../src/lookup/records';

describe('parseInput', () => {
  it.each([
    ['https://www.linkedin.com/in/jane-doe/', 'person'],
    ['Jane Doe, Acme', 'person'],
    ['Jane Doe at Acme Robotics', 'person'],
    ['https://boards.greenhouse.io/acme/jobs/123', 'job_link'],
    ['https://www.linkedin.com/jobs/search/?currentJobId=42', 'job_link'],
    ['https://acme.com/careers/engineer', 'job_link'],
    ['acme.com', 'company'],
    ['https://www.linkedin.com/company/acme/', 'company'],
    ['Acme, Inc.', 'company'],
    ['Acme Robotics', 'company'],
  ])('%s is a %s', (input, kind) => expect(parseInput(input).kind).toBe(kind));

  it('takes the numeric id from a LinkedIn job link', () => {
    expect(parseInput('https://www.linkedin.com/jobs/view/engineer-at-acme-4465308031?x=1')).toMatchObject({
      linkedinJobId: '4465308031',
    });
  });
});

describe('work facts only', () => {
  it('strips addresses and phone numbers', () => {
    expect(redact('mail me a@b.co or +1 (415) 555-0100')).toBe('mail me [removed] or [removed]');
  });

  it('spots a headline naming another employer', () => {
    expect(namesAnotherEmployer('Founder @ OtherCo | Investor', 'Acme')).toBe(true);
    expect(namesAnotherEmployer('Engineer at Acme Robotics', 'Acme')).toBe(false);
    expect(namesAnotherEmployer('Working at scale', 'Acme')).toBe(false);
  });
});
