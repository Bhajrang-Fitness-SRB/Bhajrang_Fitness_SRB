import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// Same central-key lookup the other functions use (API & Connections first, then function secret).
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

async function rpc(name: string, args: Record<string, unknown>): Promise<unknown> {
  const url = Deno.env.get('SUPABASE_URL'); const anon = Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !anon) return null;
  const r = await fetch(`${url}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: anon, Authorization: `Bearer ${anon}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  if (!r.ok) return null;
  return await r.json().catch(() => null);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const b = await req.json();
    const pass = typeof b.passcode === 'string' ? b.passcode.trim() : '';
    if (!pass) return json({ error: { message: 'Enter your admin passcode.' } }, 401);
    const ok = await rpc('verify_admin_access', { p_passcode: pass });
    if (ok === null || ok === false || ok === undefined) return json({ error: { message: 'Wrong admin passcode.' } }, 401);

    const model = String(b.model ?? '');
    if (!/^gemini-[a-z0-9.\-]+$/i.test(model)) return json({ error: { message: 'Bad model name.' } }, 400);
    const key = await cfg('GEMINI_API_KEY');
    if (!key) return json({ error: { message: 'No Gemini key saved yet. Open API & Connections and save one.' } }, 400);

    const payload = JSON.stringify(b.body ?? {});
    if (payload.length > 8_000_000) return json({ error: { message: 'Request too large.' } }, 413);

    let r: Response | null = null;
    for (let i = 0; i < 2; i++) {            // one retry when Google is busy (503)
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: payload,
      });
      if (r.status !== 503) break;
      await new Promise((s) => setTimeout(s, 1500));
    }
    const text = (await r!.text()).split(key).join('•••');
    return new Response(text, { status: r!.status, headers: { ...cors, 'Content-Type': 'application/json' } });
  } catch (e) {
    return json({ error: { message: String(e) } }, 500);
  }
});
