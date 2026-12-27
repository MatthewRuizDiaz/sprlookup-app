/** A job title the user asked for, such as "designers", and whether a headline says it. */

// Plurals of job words only, so that "sales" and "operations" are left alone.
const PLURAL = /(?<=(?:er|or|ist|ant|ent|yst|ect|ead|ief|ate))s$/i;

export const singularRole = (role: string) => role.replace(/\s+/g, ' ').trim().replace(PLURAL, '');

export function mentionsRole(headline: string, role: string): boolean {
  if (!role) return false;
  const words = singularRole(role)
    .split(' ')
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('[\\s-]+');
  return new RegExp(`(?<![\\p{L}\\p{N}])${words}(?:s|es)?(?![\\p{L}\\p{N}])`, 'iu').test(headline);
}
