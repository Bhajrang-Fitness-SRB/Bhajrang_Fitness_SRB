// API & Connections: owner-only. One place to paste, test, save and remove every outside key.
//
//  status    every service: which fields are saved, last test result. Secret values are NEVER returned.
//  test      paste a value and test it. It is saved only if the test passes, otherwise it vanishes.
//            With nothing pasted it re-tests what is already saved.
//  test_all  re-test every saved service
//  remove    delete a service's keys permanently
import { createClient } from 'npm:@supabase/supabase-js@2';
import { smtpCheckLogin } from '../_shared/smtp.ts';
import { SERVICES, cleanValue, missingRequired, runTest, scrub, serviceById, type Ctx, type Outcome, type Service } from './services.ts';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
// deno-lint-ignore no-explicit-any
type Any = any;
const sb: Any = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

async function getSecret(name: string): Promise<string | null> {
  const { data } = await sb.rpc('hub_get_secret', { p_name: name });
  return typeof data === 'string' && data ? data : null;
}
async function putSecret(name: string, value: string): Promise<void> {
  const { error } = await sb.rpc('hub_put_secret', { p_name: name, p_value: value });
  if (error) throw new Error('Could not save securely.');
}
async function storedValues(svc: Service): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  await Promise.all(svc.fields.map(async f => { const v = await getSecret(f.name); if (v) out[f.name] = v; }));
  return out;
}
async function ctx(): Promise<Ctx> {
  const { data } = await sb.from('agent_hub_settings').select('value').eq('key', 'github_repo').maybeSingle();
  const smtpLogin = (user: string, pass: string) => smtpCheckLogin({ user, pass });
  return data?.value ? { repo: String(data.value), smtpLogin } : { smtpLogin };
}
async function record(service: string, o: Outcome) {
  await sb.from('api_connection_status').upsert({ service, ok: o.ok, warn: o.warn ?? null, message: o.message, checked_at: new Date().toISOString() });
}
async function log(event: string, service: string) {
  await sb.from('agent_hub_activity').insert({ actor: 'owner', event, detail: { service } }).then(() => undefined, () => undefined);
}

async function status() {
  const { data: rows } = await sb.from('api_connection_status').select('*');
  const byId = new Map<string, Any>((rows ?? []).map((r: Any) => [r.service, r]));
  const services = await Promise.all(SERVICES.map(async svc => {
    const v = await storedValues(svc);
    const st = byId.get(svc.id);
    return {
      id: svc.id, label: svc.label, purpose: svc.purpose, signup: svc.signup ?? null,
      complete: missingRequired(svc, v).length === 0,
      fields: svc.fields.map(f => ({ name: f.name, label: f.label, secret: f.secret, optional: !!f.optional, hint: f.hint ?? null, saved: !!v[f.name], value: f.secret ? null : (v[f.name] ?? null) })),
      status: st ? { ok: st.ok, warn: st.warn, message: st.message, checked_at: st.checked_at } : null,
    };
  }));
  return json({ ok: true, services });
}

async function test(b: Any) {
  const svc = serviceById(typeof b.service === 'string' ? b.service : '');
  if (!svc) return json({ ok: false, message: 'Unknown service.' }, 400);
  const pasted: Record<string, string> = {};
  for (const f of svc.fields) { const v = cleanValue(f, (b.values ?? {})[f.name]); if (v) pasted[f.name] = v; }
  const merged = { ...(await storedValues(svc)), ...pasted };
  const o = await runTest(svc.id, merged, fetch, await ctx());
  const hadPaste = Object.keys(pasted).length > 0;
  if (hadPaste && !o.ok) { await log('connection_rejected', svc.id); return json({ ok: false, saved: false, message: o.message }); }
  if (hadPaste) {
    for (const [name, value] of Object.entries(pasted)) await putSecret(name, value);
    await record(svc.id, o); await log('connection_saved', svc.id);
    return json({ ok: true, saved: true, warn: o.warn ?? null, message: o.message });
  }
  await record(svc.id, o); await log('connection_tested', svc.id);
  return json({ ok: o.ok, saved: false, warn: o.warn ?? null, message: o.message });
}

async function testAll() {
  const c = await ctx();
  const results = await Promise.all(SERVICES.map(async svc => {
    const v = await storedValues(svc);
    if (missingRequired(svc, v).length) return { id: svc.id, skipped: true };
    const o = await runTest(svc.id, v, fetch, c); await record(svc.id, o);
    return { id: svc.id, ok: o.ok, warn: o.warn ?? null, message: o.message };
  }));
  await log('connections_tested_all', 'all');
  return json({ ok: true, results });
}

async function remove(b: Any) {
  const svc = serviceById(typeof b.service === 'string' ? b.service : '');
  if (!svc) return json({ ok: false, message: 'Unknown service.' }, 400);
  for (const f of svc.fields) await putSecret(f.name, '');
  await sb.from('api_connection_status').delete().eq('service', svc.id);
  await log('connection_removed', svc.id);
  return json({ ok: true });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  let b: Any = {}; try { b = await req.json(); } catch { return json({ error: 'Bad request.' }, 400); }
  const passcode = typeof b.passcode === 'string' ? b.passcode : '';
  const { data: who } = passcode ? await sb.rpc('verify_admin_access', { p_passcode: passcode }) : { data: null };
  if (!who || who.role !== 'owner') return json({ error: 'Only the owner can use API & Connections.' }, 403);
  try {
    switch (b.action) {
      case 'status': return await status();
      case 'test': return await test(b);
      case 'test_all': return await testAll();
      case 'remove': return await remove(b);
      default: return json({ error: 'Unknown action.' }, 400);
    }
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    return json({ ok: false, message: scrub(m, {}) }, 500);
  }
});
