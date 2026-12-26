/** Every email Sprlookup sends, through Cloudflare Email Service. */
import type { Env } from '../env';

export async function sendEmail(env: Env, to: string, subject: string, text: string, html?: string): Promise<void> {
  if (!env.EMAIL) throw new Error('The EMAIL binding is missing');
  await env.EMAIL.send({ from: { email: env.EMAIL_FROM, name: 'sprlookup' }, to, subject, text, html });
}
