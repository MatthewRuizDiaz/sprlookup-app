import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchWorkdayJob, workdayDataUrl } from '../src/data/workday';

const HP =
  'https://hp.wd5.myworkdayjobs.com/externalcareersite/job/Austin-Texas-United-States-of-America/Software-Engineer_3169200-1';

// Cut down from the answer HP's site gave for the link above.
const SAMPLE = {
  jobPostingInfo: {
    title: 'Software Engineer',
    jobRequisitionLocation: { country: { alpha2Code: 'US' } },
    jobDescription: '<p><b>Job Summary</b></p><p>The HP Poly Video group is looking to hire.</p>',
  },
  hiringOrganization: { name: '', url: '' },
};

afterEach(() => vi.unstubAllGlobals());

describe('Workday job links', () => {
  it('works out where the job data is', () => {
    expect(workdayDataUrl(HP)).toBe(
      'https://hp.wd5.myworkdayjobs.com/wday/cxs/hp/externalcareersite/job/Austin-Texas-United-States-of-America/Software-Engineer_3169200-1',
    );
    expect(workdayDataUrl('https://x.wd12.myworkdayjobs.com/en-US/Careers/job/A/B_1?source=li')).toBe(
      'https://x.wd12.myworkdayjobs.com/wday/cxs/x/Careers/job/A/B_1',
    );
    expect(workdayDataUrl('https://x.wd12.myworkdayjobs.com/Careers')).toBeNull();
    expect(workdayDataUrl('https://boards.greenhouse.io/x/jobs/1')).toBeNull();
  });

  it('reads the title, country and description', async () => {
    vi.stubGlobal('fetch', async () => Response.json(SAMPLE));
    expect(await fetchWorkdayJob(HP)).toEqual({
      company: '',
      title: 'Software Engineer',
      country: 'US',
      text: 'Job Summary The HP Poly Video group is looking to hire.',
    });
  });

  it('gives nothing when the site refuses, so the page is tried and then the paste box', async () => {
    vi.stubGlobal('fetch', async () => new Response('no', { status: 403 }));
    expect(await fetchWorkdayJob(HP)).toBeNull();
  });
});
