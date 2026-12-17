// send-email: sends email. Admin passcode required.
// Uses Gmail (free, no domain) when saved in API & Connections, otherwise Resend (RESEND_API_KEY, RESEND_FROM_EMAIL).
// Reports "not configured" until one of them is set.
import { emailReady, sendMail } from '../_shared/mailer.ts';

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (obj: unknown, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// The caller must send the staff/owner passcode in body.passcode (checked in the database).
async function isAdmin(passcode: unknown): Promise<boolean> {
  if (typeof passcode !== "string" || !passcode.trim()) return false;
  const url = Deno.env.get("SUPABASE_URL"); const anon = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !anon) return false;
  const r = await fetch(`${url}/rest/v1/rpc/verify_admin_access`, {
    method: "POST",
    headers: { apikey: anon, Authorization: `Bearer ${anon}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_passcode: passcode }),
  });
  if (!r.ok) return false;
  const v = await r.json().catch(() => null);
  return v !== null && v !== false && v !== undefined;
}

// Central key first (API & Connections screen), then the old function secret as a fallback.
async function cfg(name: string): Promise<string | null> {
  const url = Deno.env.get("SUPABASE_URL"); const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (url && key) {
    try {
      const r = await fetch(`${url}/rest/v1/rpc/hub_get_secret`, { method: "POST", headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ p_name: "cfg_" + name }) });
      if (r.ok) { const v = await r.json(); if (typeof v === "string" && v) return v; }
    } catch { /* fall through */ }
  }
  return Deno.env.get(name) || null;
}


Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const { to, toName, subject, text, passcode } = await req.json();
    if (!(await isAdmin(passcode))) return json({ ok: false, reason: "Unauthorized: admin passcode required." }, 401);

    if (!(await emailReady(cfg))) return json({ configured: false, reason: "No email service is set up (add Gmail or Resend in API & Connections)" });
    if (!to || !subject || !text) return json({ ok: false, reason: "Missing to/subject/text" }, 400);

    const out = await sendMail(cfg, { to: String(to), toName: toName ? String(toName) : undefined, subject: String(subject), text: String(text) });
    if (!out.ok) return json({ ok: false, reason: out.reason });
    return json({ ok: true, via: out.via });
  } catch (e) {
    return json({ ok: false, reason: String(e) });
  }
});
