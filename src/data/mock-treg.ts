/** Made-up answers in the shape of each provider, so everything runs without a key or a charge. */
import { ENDPOINTS, type Endpoint } from '../rules';
import type { Treg } from './treg';

const slugify = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const companyUrl = (name: string) => `https://www.linkedin.com/company/${slugify(name)}/`;

export const MOCK_STAFF = [
  ['Jordan Rivera', 'Engineering Manager'],
  ['Sam Okafor', 'Technical Recruiter'],
  ['Priya Nair', 'Head of Operations'],
  ['Chen Wei', 'Partnerships Lead'],
  ['Dana Kowalski', 'Software Engineer'],
  ['Luis Moreno', 'Founder'],
  ['Maya Haddad', 'Communications Manager'],
] as const;

const titleCase = (slug: string) => slug.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

function profile(slug: string) {
  const parts = slug.split('-at-');
  const name = titleCase(parts[0]);
  const company = titleCase(parts[1] ?? 'acme');
  const title = MOCK_STAFF.find(([n]) => slugify(n) === parts[0])?.[1] ?? 'Product Manager';
  const role = {
    position: title,
    companyName: company,
    companyUniversalName: slugify(company),
    companyLinkedinUrl: companyUrl(company),
    endDate: { text: 'Present' },
  };
  return {
    publicIdentifier: slug,
    linkedinUrl: `https://www.linkedin.com/in/${slug}`,
    firstName: name.split(' ')[0],
    lastName: name.split(' ').slice(1).join(' '),
    headline: `${title} at ${company}`,
    currentPosition: [role],
    experience: [role, { position: 'Analyst', companyName: 'Initech', endDate: { text: 'Jan 2024' } }],
    education: [{ schoolName: 'Example University' }],
  };
}

export function mockAnswer(endpoint: Endpoint, params: Record<string, string>): any {
  switch (endpoint.id) {
    case ENDPOINTS.job.id:
      return {
        element: {
          title: 'Software Engineer',
          location: { countryCode: 'US' },
          company: { name: 'Acme', universalName: 'acme', linkedinUrl: companyUrl('Acme'), website: 'https://acme.example' },
          hiringTeam: [],
        },
      };
    case ENDPOINTS.companySearch.id:
      return /nowhere|unknown/i.test(params.search)
        ? { elements: [] }
        : {
            elements: [
              { name: params.search, universalName: slugify(params.search), linkedinUrl: companyUrl(params.search) },
            ],
          };
    case ENDPOINTS.describedCompanies.id:
      return /nothing/i.test(String(params.query))
        ? { results: [] }
        : {
            results: ['Northwind Labs', 'Contoso'].map((name) => ({
              title: name,
              url: `https://${slugify(name)}.example/`,
              entities: [{ properties: { name, headquarters: { city: 'Boston' } } }],
            })),
          };
    case ENDPOINTS.company.id: {
      const slug = params.universalName ?? /company\/([^/]+)/.exec(params.url ?? '')?.[1] ?? slugify(params.search ?? '');
      return {
        element: {
          name: titleCase(slug),
          universalName: slug,
          linkedinUrl: companyUrl(slug),
          website: `https://www.${slug}.example`,
          employeeCount: 120,
        },
      };
    }
    case ENDPOINTS.peopleSearch.id: {
      // A company search, or a name search for one person.
      const company =
        /company\/([^/]+)/.exec(params.currentCompany ?? '')?.[1] ??
        (params.keywordsCompany ? slugify(params.keywordsCompany) : undefined);
      if (params.search) {
        if (/nobody/i.test(params.search)) return { elements: [] };
        const slug = `${slugify(params.search)}-at-${company ?? 'acme'}`;
        const p = profile(slug);
        return {
          elements: [{ name: params.search, position: p.headline, linkedinUrl: p.linkedinUrl, publicIdentifier: slug }],
        };
      }
      // Two to a page is enough to show paging, and the filters pick from the same staff.
      const staff = MOCK_STAFF.filter(([name, title]) =>
        params.title
          ? title.toLowerCase().includes(params.title.toLowerCase())
          : params.keywordsSchool
            ? name === 'Dana Kowalski'
            : params.pastCompany
              ? name === 'Maya Haddad'
              : true,
      );
      const page = Number(params.page ?? 1);
      return {
        pagination: { totalPages: params.title || params.keywordsSchool || params.pastCompany ? 1 : 2 },
        elements: (page > 2 ? [] : page === 2 ? staff.slice(5) : params.title || params.keywordsSchool || params.pastCompany ? staff : staff.slice(0, 5)).map(([name, title]) => {
          const slug = `${slugify(name)}-at-${company}`;
          return {
            name,
            position: `${title} at ${titleCase(company ?? 'acme')}`,
            linkedinUrl: `https://www.linkedin.com/in/${slug}`,
            publicIdentifier: slug,
            location: { linkedinText: 'United States' },
          };
        }),
      };
    }
    case ENDPOINTS.profile.id:
      return { element: profile(params.publicIdentifier) };
    case ENDPOINTS.posts.id:
      return {
        elements: [
          {
            content: 'A made-up post about hiring.',
            linkedinUrl: 'https://example.com/sample-post',
            postedAt: { date: new Date(Date.now() - 7 * 86_400_000).toISOString() },
            author: { publicIdentifier: params.profilePublicIdentifier },
          },
        ],
      };
    case ENDPOINTS.findEmail.id: {
      const domain = params.domain ?? `${slugify(params.company_name ?? 'acme')}.example`;
      const local = slugify(params.full_name ?? 'someone').replace(/-/g, '.');
      return { email: `${local}@${domain}`, email_status: 'valid' };
    }
    case ENDPOINTS.findEmailBackup.id:
      return null;
    case ENDPOINTS.verifyEmail.id:
      return { result: 'ok' };
  }
}

export function createMockTreg(): Treg {
  return {
    async call(endpoint, params) {
      return { data: mockAnswer(endpoint, params), costMicro: Math.round(endpoint.capUsd * 1_000_000 * 0.9) };
    },
  };
}
