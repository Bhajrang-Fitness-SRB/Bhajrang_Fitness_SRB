// One place that sends email for every function. Order: Gmail (free, no domain needed) first, then Resend.
// "cfg" reads a saved key (API & Connections screen first, then the function secret).
import { smtpSend, isEmail, type Attachment, type SmtpResult } from './smtp.ts';

export type Cfg = (name: string) => Promise<string | null>;
export type MailIn = { to: string; toName?: string; subject: string; text: string; html?: string; attachments?: Attachment[] };
export type MailOut = { ok: boolean; configured: boolean; via?: 'gmail' | 'resend'; reason?: string };
type Deps = { smtp?: (o: { user: string; pass: string }, m: MailIn & { fromName?: string }) => Promise<SmtpResult>; fetchFn?: typeof fetch };

/** True when at least one way of sending email is saved. */
export async function emailReady(cfg: Cfg): Promise<boolean> {
  const [u, p, r] = await Promise.all([cfg('GMAIL_USER'), cfg('GMAIL_APP_PASSWORD'), cfg('RESEND_API_KEY')]);
  return !!((u && p) || r);
}

export async function sendMail(cfg: Cfg, m: MailIn, deps: Deps = {}): Promise<MailOut> {
  const [user, pass, resendKey] = await Promise.all([cfg('GMAIL_USER'), cfg('GMAIL_APP_PASSWORD'), cfg('RESEND_API_KEY')]);
  const gmail = !!(user && pass);
  if (!gmail && !resendKey) return { ok: false, configured: false, reason: 'No email service is set up yet.' };
  if (!isEmail(m.to)) return { ok: false, configured: true, reason: 'The member email address does not look right.' };
  const gym = (await cfg('GYM_NAME')) || 'Bhajrang Fitness';
  let lastError = '';

  if (gmail) {
    const send = deps.smtp ?? ((o, mail) => smtpSend(o, mail));
    const r = await send({ user: user!, pass: pass! }, { ...m, fromName: gym });
    if (r.ok) return { ok: true, configured: true, via: 'gmail' };
    lastError = r.code === 535 ? 'Gmail rejected the saved login. Save a new App Password in API & Connections.' : `Gmail could not send it. ${r.error ?? ''}`.trim();
  }
  if (resendKey) {
    const f = deps.fetchFn ?? fetch;
    const from = (await cfg('RESEND_FROM_EMAIL')) || 'Bhajrang Fitness <onboarding@resend.dev>';
    try {
      const resp = await f('https://api.resend.com/emails', {
        method: 'POST', headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from, to: [m.toName ? `${m.toName.replace(/[<>",]/g, '')} <${m.to}>` : m.to], subject: m.subject, text: m.text,
          ...(m.html ? { html: m.html } : {}), ...(m.attachments?.length ? { attachments: m.attachments.map(a => ({ filename: a.filename, content: a.contentBase64 })) } : {}),
        }),
      });
      if (resp.ok) return { ok: true, configured: true, via: 'resend' };
      lastError = `${lastError ? lastError + ' Then ' : ''}Resend: ${(await resp.text()).slice(0, 200)}`;
    } catch (e) { lastError = `${lastError ? lastError + ' Then ' : ''}Resend could not be reached. ${e instanceof Error ? e.message : ''}`.trim(); }
  }
  return { ok: false, configured: true, reason: lastError.slice(0, 300) || 'The email could not be sent.' };
}
