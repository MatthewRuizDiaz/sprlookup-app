import { describe, expect, it } from 'vitest';
import { titleRole } from '../src/lookup/job-title';
import { mentionsRole, singularRole } from '../src/lookup/role';

describe('titleRole', () => {
  it('drops seniority and the team', () => {
    expect(titleRole('Senior Software Engineer , Perception ')).toBe('Software Engineer');
    expect(titleRole('Manager, Software Engineering')).toBe('Software Engineering Manager');
    expect(titleRole('Chief of Staff')).toBe('Chief of Staff');
  });
});

describe('roles', () => {
  it('matches a title written one or several', () => {
    expect(singularRole('Product  Designers')).toBe('Product Designer');
    expect(singularRole('sales')).toBe('sales');
    expect(mentionsRole('Senior Product Designer at Acme', 'product designers')).toBe(true);
    expect(mentionsRole('Sales Lead', 'sales')).toBe(true);
    expect(mentionsRole('Salesforce admin', 'sales')).toBe(false);
    expect(mentionsRole('Designer', 'product designer')).toBe(false);
  });
});
