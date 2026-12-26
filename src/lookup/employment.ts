import { sameName, type CompanyRecord, type Profile } from './records';

/** The profile's current job at this company, if it lists one. */
export const roleAt = (profile: Profile, company: CompanyRecord) =>
  profile.current.find((r) => (company.slug && r.companySlug === company.slug) || sameName(r.company, company.name));

/** True when the profile shows they are no longer there. */
export const hasLeft = (profile: Profile, company: CompanyRecord) =>
  !roleAt(profile, company) &&
  (profile.current.length > 0 || profile.companies.some((c) => sameName(c, company.name)));
