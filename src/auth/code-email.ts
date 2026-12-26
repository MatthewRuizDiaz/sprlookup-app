/**
 * The email that carries a 6-digit code, as HTML and as plain text.
 * Mail programs ignore most modern CSS, so this is tables and inline styles. The pictures in
 * public/email are only decoration: everything a reader needs is real text. The .jpg files without
 * "-art" are still shown by emails already sent.
 */
import { html } from '../web/html';

export type Purpose = 'signin' | 'removal';

const COPY = {
  signin: {
    subject: (code: string) => `${code} is your sprlookup sign-in code`,
    title: 'Your sign-in code',
    intro: 'Enter this code on sprlookup to finish signing in.',
    unasked: "If you didn't ask to sign in, you can ignore this email. Nobody can sign in without the code.",
  },
  removal: {
    subject: (code: string) => `${code} is your sprlookup removal code`,
    title: 'Confirm your removal',
    intro: 'Enter this code on sprlookup to remove yourself from our results.',
    unasked: "If you didn't ask to be removed, you can ignore this email. Nothing changes without the code.",
  },
} satisfies Record<Purpose, object>;

const EXPIRY = 'It expires in 10 minutes and works once.';
const PRIVATE = "Don't share it with anyone.";

const FONT = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function codeEmail(purpose: Purpose, code: string, siteUrl: string) {
  const { subject, title, intro, unasked } = COPY[purpose];
  const site = new URL(siteUrl).host;
  // A background, not a picture: Gmail puts a download button on large pictures.
  const art = `${siteUrl}/email/${purpose}-art.jpg`;

  const text = `${title}

${intro}

Your sprlookup code is ${code}

${EXPIRY} ${PRIVATE}

${unasked}

sprlookup
${siteUrl}`;

  const body = html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${title}</title>
<style>@media (max-width:480px){.banner{height:110px!important}.mark{width:32px!important;height:32px!important}.name{font-size:24px!important;line-height:32px!important}}</style>
</head>
<body style="margin:0;padding:0;background-color:#eef1f7;">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${intro} It expires in 10 minutes.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef1f7">
<tr><td align="center" style="padding:32px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:#ffffff;border-radius:16px;overflow:hidden;font-family:${FONT};">
<tr><td class="banner" height="176" bgcolor="#14296b" background="${art}" align="center" valign="middle" style="height:176px;background-color:#14296b;background-image:url('${art}');background-position:center;background-size:cover;background-repeat:no-repeat;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0">
<tr>
<td style="padding-right:14px;font-size:0;line-height:0;"><img class="mark" src="${siteUrl}/email/icon.png" width="48" height="48" alt="" style="display:block;border:0;"></td>
<td class="name" style="font-family:${FONT};font-size:36px;line-height:48px;font-weight:600;letter-spacing:-1px;color:#ffffff;text-shadow:0 2px 14px rgba(0,0,0,.45);">sprlookup</td>
</tr>
</table>
</td></tr>
<tr><td align="center" style="padding:36px 32px 0;">
<h1 style="margin:0;font-size:24px;line-height:32px;font-weight:600;color:#0d1433;">${title}</h1>
<p style="margin:10px 0 0;font-size:16px;line-height:24px;color:#454d68;">${intro}</p>
</td></tr>
<tr><td align="center" style="padding:24px 32px 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:360px;">
<tr><td align="center" bgcolor="#f2f5fc" style="background-color:#f2f5fc;border:1px solid #dbe2f3;border-radius:12px;padding:20px 8px 20px 16px;font-family:'SF Mono',SFMono-Regular,Menlo,Consolas,monospace;font-size:40px;line-height:48px;font-weight:700;letter-spacing:8px;color:#0d1433;">${code}</td></tr>
</table>
</td></tr>
<tr><td align="center" style="padding:20px 32px 36px;">
<p style="margin:0;font-size:14px;line-height:22px;color:#454d68;">${EXPIRY}<br>${PRIVATE}</p>
</td></tr>
<tr><td style="padding:0 32px;"><div style="border-top:1px solid #e6e9f2;font-size:0;line-height:0;">&nbsp;</div></td></tr>
<tr><td align="center" style="padding:20px 32px 28px;">
<p style="margin:0 auto;max-width:400px;font-size:13px;line-height:20px;color:#6b7391;">${unasked}</p>
</td></tr>
</table>
<p style="margin:20px 0 0;font-family:${FONT};font-size:12px;line-height:18px;color:#6b7391;">sprlookup &middot; <a href="${siteUrl}" style="color:#6b7391;">${site}</a></p>
</td></tr>
</table>
</body>
</html>`;

  return { subject: subject(code), text, html: body.value };
}
