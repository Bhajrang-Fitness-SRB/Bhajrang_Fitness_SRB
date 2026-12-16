// send-invoice: builds the member's invoice as a PDF and emails it (Resend) with a motivational greeting.
//  - kind "registration": invoice + Warrior ID + passcode + website link + welcome greeting
//  - kind "renewal":      invoice + renewal greeting (never includes the passcode)
// Admin passcode required. Secrets: RESEND_API_KEY, RESEND_FROM_EMAIL (same as send-email).
// Optional: GYM_NAME, GYM_PHONE, GYM_ADDRESS, SITE_URL (the public website; defaults to the address the desk is opened from).
// The response always carries the PDF (pdf_base64) so the desk can offer a download even when no email is on file.
import { buildInvoiceEmail, buildInvoicePdf, invoiceNumber, pickGreeting, toBase64, type InvoiceData, type InvoiceLine } from '../_shared/invoice.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (obj: unknown, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

async function isAdmin(passcode: unknown): Promise<boolean> {
  if (typeof passcode !== 'string' || !passcode.trim()) return false;
  const url = Deno.env.get('SUPABASE_URL'); const anon = Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !anon) return false;
  const r = await fetch(`${url}/rest/v1/rpc/verify_admin_access`, {
    method: 'POST',
    headers: { apikey: anon, Authorization: `Bearer ${anon}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_passcode: passcode }),
  });
  if (!r.ok) return false;
  const v = await r.json().catch(() => null);
  return v !== null && v !== false && v !== undefined;
}

// Central key first (API & Connections screen), then the function secret as a fallback.
async function cfg(name: string): Promise<string | null> {
  const url = Deno.env.get('SUPABASE_URL'); const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (url && key) {
    try {
      const r = await fetch(`${url}/rest/v1/rpc/hub_get_secret`, { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_name: 'cfg_' + name }) });
      if (r.ok) { const v = await r.json(); if (typeof v === 'string' && v) return v; }
    } catch { /* fall through */ }
  }
  return Deno.env.get(name) || null;
}

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
async function rest(path: string, init: RequestInit = {}): Promise<Row[] | null> {
  const url = Deno.env.get('SUPABASE_URL'); const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return null;
  const r = await fetch(`${url}/rest/v1/${path}`, { ...init, headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(init.headers || {}) } });
  if (!r.ok) return null;
  const t = await r.text(); if (!t) return [];
  try { const v = JSON.parse(t); return Array.isArray(v) ? v : [v]; } catch { return []; }
}

const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const ymd = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const lineOf = (b: Row): InvoiceLine => ({
  description: String(b.package_name || (b.kind === 'PT' ? 'Personal Training' : 'Membership')),
  start: ymd(b.start_date) || ymd(b.payment_date), end: ymd(b.expiry_date),
  amount: Number(b.amount) || 0, discount: Number(b.discount) || 0, paid: Number(b.paid) || 0, due: Number(b.due) || 0,
});

/** Only http(s) addresses are accepted; anything else falls back to nothing. */
function cleanOrigin(v: unknown): string | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  try { const u = new URL(v.trim()); return u.protocol === 'https:' || u.protocol === 'http:' ? u.origin : null; } catch { return null; }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const body = await req.json();
    if (!(await isAdmin(body.passcode))) return json({ ok: false, reason: 'Unauthorized: admin passcode required.' }, 401);

    const kind = body.kind === 'renewal' ? 'renewal' : body.kind === 'registration' ? 'registration' : null;
    if (!kind) return json({ ok: false, reason: 'kind must be "registration" or "renewal".' }, 400);
    const memberId = String(body.member_id || '').trim().toUpperCase();
    if (!memberId) return json({ ok: false, reason: 'member_id is required.' }, 400);

    const members = await rest(`members?member_id=eq.${encodeURIComponent(memberId)}&select=member_id,name,phone,email,whatsapp&limit=1`);
    if (members === null) return json({ ok: false, reason: 'Could not read the member record.' });
    const member = members[0]; if (!member) return json({ ok: false, reason: 'Member not found.' });

    // The invoice row: the one named by billing_id, otherwise the member's latest non-PT bill.
    let main: Row | undefined;
    const bid = Number(body.billing_id);
    if (Number.isInteger(bid) && bid > 0) main = (await rest(`billing?id=eq.${bid}&member_id=eq.${encodeURIComponent(memberId)}&limit=1`))?.[0];
    else main = (await rest(`billing?member_id=eq.${encodeURIComponent(memberId)}&or=(kind.is.null,kind.neq.PT)&order=id.desc&limit=1`))?.[0];
    if (!main) return json({ ok: false, reason: 'No invoice found for this member yet.' });
    const lines: InvoiceLine[] = [lineOf(main)];
    // A personal-training bill created in the same visit goes on the same invoice.
    if (main.kind !== 'PT' && main.payment_date) {
      const pt = (await rest(`billing?member_id=eq.${encodeURIComponent(memberId)}&kind=eq.PT&id=gt.${main.id}&payment_date=eq.${main.payment_date}&order=id.asc&limit=1`))?.[0];
      if (pt) lines.push(lineOf(pt));
    }

    const gymName = (await cfg('GYM_NAME')) || 'Bhajrang Fitness';
    const origin = cleanOrigin(await cfg('SITE_URL')) || cleanOrigin(body.site_url) || '';
    const loginUrl = origin ? `${origin}/warrior` : '';
    const date = ymd(main.payment_date) || ymd(main.created_at) || new Date().toISOString().slice(0, 10);
    const memberName = String(member.name || memberId);

    const data: InvoiceData = {
      kind, invoiceNo: invoiceNumber(main.id), date,
      gym: { name: gymName, phone: (await cfg('GYM_PHONE')) || '', address: (await cfg('GYM_ADDRESS')) || '' },
      member: { id: memberId, name: memberName, phone: String(member.phone || ''), email: String(member.email || '') },
      lines, method: String(main.payment_method || 'UPI'),
      // The passcode goes in only for a new registration, and only from the caller (the database does not hand it back).
      passcode: kind === 'registration' && /^[A-Za-z0-9]{3,12}$/.test(String(body.member_passcode || '')) ? String(body.member_passcode) : undefined,
      loginUrl: loginUrl || 'Ask reception for the member login link',
      greeting: pickGreeting(kind, memberName, gymName, Number(main.id)),
    };

    // Email: the one already on file, otherwise the one typed at the desk (saved to the member if the record has none).
    const typed = typeof body.email === 'string' ? body.email.trim() : '';
    if (typed && EMAIL_RE.test(typed) && !EMAIL_RE.test(String(member.email || ''))) {
      await rest(`members?member_id=eq.${encodeURIComponent(memberId)}`, { method: 'PATCH', body: JSON.stringify({ email: typed }), headers: { Prefer: 'return=minimal' } });
      data.member.email = typed;
    }
    const to = EMAIL_RE.test(String(data.member.email || '')) ? String(data.member.email) : '';

    const pdf = buildInvoicePdf(data);
    const filename = `${data.invoiceNo}-${memberId}.pdf`;
    const base = { invoice_no: data.invoiceNo, filename, pdf_base64: toBase64(pdf) };

    if (!to) return json({ ok: true, emailed: false, reason: 'no_email', ...base });
    const apiKey = await cfg('RESEND_API_KEY');
    if (!apiKey) return json({ ok: true, emailed: false, reason: 'email_not_configured', ...base });

    const mail = buildInvoiceEmail(data);
    const fromEmail = (await cfg('RESEND_FROM_EMAIL')) || 'Bhajrang Fitness <onboarding@resend.dev>';
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: fromEmail, to: [memberName ? `${memberName.replace(/[<>",]/g, '')} <${to}>` : to], subject: mail.subject, text: mail.text, html: mail.html, attachments: [{ filename, content: base.pdf_base64 }] }),
    });
    if (!resp.ok) return json({ ok: true, emailed: false, reason: 'email_failed', detail: (await resp.text()).slice(0, 200), ...base });
    return json({ ok: true, emailed: true, to, ...base });
  } catch (e) {
    return json({ ok: false, reason: String(e) });
  }
});
