// API & Connections: the one list of every outside service the app talks to, and a real test for each.
// Pure logic (no Deno or npm imports) so it can be unit-tested in Node with a fake fetch.
//
// Rules the screen relies on:
//  * a pasted value is saved ONLY if its test passes, otherwise it is thrown away;
//  * a secret is never returned to the browser, never logged and never put in an error message (see scrub).

export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;
export type Field = { name: string; label: string; secret: boolean; optional?: boolean; hint?: string };
export type Service = { id: string; label: string; purpose: string; signup?: string; fields: Field[] };
export type Outcome = { ok: boolean; warn?: string; message: string };
export type Ctx = { repo?: string; smtpLogin?: (user: string, pass: string) => Promise<{ ok: boolean; code?: number; error?: string }> };

// Vault names: new keys use cfg_<ENV NAME> (what the edge functions read first); Hub keys keep their existing hub_* names.
export const SERVICES: Service[] = [
  { id: 'gemini', label: 'Google Gemini', purpose: 'Free AI for the Agent Hub, AI coach, Astro Master and night agent.', signup: 'https://aistudio.google.com/apikey',
    fields: [{ name: 'cfg_GEMINI_API_KEY', label: 'API key', secret: true }] },
  { id: 'groq', label: 'Groq', purpose: 'Fast free AI. Used when Gemini is resting or out of free limit.', signup: 'https://console.groq.com/keys',
    fields: [{ name: 'cfg_GROQ_API_KEY', label: 'API key', secret: true }] },
  { id: 'anthropic', label: 'Claude (Anthropic)', purpose: 'Optional. Night agent and money agent use it when saved.', signup: 'https://console.anthropic.com/settings/keys',
    fields: [{ name: 'cfg_ANTHROPIC_API_KEY', label: 'API key', secret: true }] },
  { id: 'whatsapp', label: 'WhatsApp Business', purpose: 'Sends renewal, due and birthday messages from the gym number.', signup: 'https://developers.facebook.com/apps',
    fields: [{ name: 'cfg_WHATSAPP_TOKEN', label: 'Access token', secret: true }, { name: 'cfg_WHATSAPP_PHONE_NUMBER_ID', label: 'Phone number ID', secret: false }] },
  { id: 'telegram', label: 'Telegram alerts', purpose: 'Tells you when an agent needs approval.', signup: 'https://t.me/BotFather',
    fields: [{ name: 'cfg_TELEGRAM_BOT_TOKEN', label: 'Bot token', secret: true }, { name: 'cfg_TELEGRAM_CHAT_ID', label: 'Chat ID', secret: false, optional: true, hint: 'Send /start to your bot first, then add your chat ID.' }] },
  { id: 'gmail', label: 'Email (Gmail, free)', purpose: 'Sends invoices and emails to members from your own Gmail. No domain needed. Used before Resend when saved.', signup: 'https://myaccount.google.com/apppasswords',
    fields: [{ name: 'cfg_GMAIL_USER', label: 'Gmail address', secret: false, hint: 'The Gmail account that will send the emails.' }, { name: 'cfg_GMAIL_APP_PASSWORD', label: 'App Password', secret: true, hint: '16 letters from Google App Passwords. Turn on 2-Step Verification first. Spaces are fine.' }] },
  { id: 'email', label: 'Email (Resend)', purpose: 'Sends emails to members.', signup: 'https://resend.com/api-keys',
    fields: [{ name: 'cfg_RESEND_API_KEY', label: 'API key', secret: true }, { name: 'cfg_RESEND_FROM_EMAIL', label: 'From address', secret: false, optional: true, hint: 'Like: Bhajrang Fitness <hello@yourdomain.com>' }] },
  { id: 'push', label: 'Push notifications (OneSignal)', purpose: 'Sends phone notifications to members.', signup: 'https://onesignal.com',
    fields: [{ name: 'cfg_ONESIGNAL_API_KEY', label: 'REST API key', secret: true }, { name: 'cfg_ONESIGNAL_APP_ID', label: 'App ID', secret: false }] },
  { id: 'github', label: 'GitHub', purpose: 'Lets the Developer and Website agents open pull requests for your approval.', signup: 'https://github.com/settings/tokens',
    fields: [{ name: 'hub_github_token', label: 'Access token', secret: true }] },
  { id: 'meta', label: 'Facebook & Instagram', purpose: 'Posts to your Page and Instagram after you approve.', signup: 'https://developers.facebook.com/tools/explorer',
    fields: [{ name: 'hub_meta_page_token', label: 'Page access token', secret: true }, { name: 'hub_meta_page_id', label: 'Facebook Page ID', secret: false },
      { name: 'hub_meta_ig_user_id', label: 'Instagram account ID', secret: false, optional: true }] },
  { id: 'astro', label: 'Swiss Ephemeris engine', purpose: 'Exact planet positions for Astro Master.',
    fields: [{ name: 'hub_astro_engine_url', label: 'Engine address', secret: false }, { name: 'hub_astro_engine_key', label: 'Engine key', secret: true }] },
];

export const serviceById = (id: string) => SERVICES.find(s => s.id === id);
export const allFieldNames = () => SERVICES.flatMap(s => s.fields.map(f => f.name));

/** Removes every secret value from a message so nothing sensitive can leak through an error. */
export function scrub(text: string, values: Record<string, string | null | undefined>): string {
  let t = String(text ?? '');
  for (const v of Object.values(values)) if (v && v.length >= 4) t = t.split(v).join('•••');
  return t.slice(0, 300);
}

/** Cleans what the owner pasted: secrets lose all whitespace (a stray newline breaks a key), plain fields are trimmed. */
export function cleanValue(field: Field, raw: unknown): string {
  const s = typeof raw === 'string' ? raw : '';
  return (field.secret ? s.replace(/\s+/g, '') : s.trim()).slice(0, 2000);
}

const cmpVer = (a: string, b: string) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); if (d) return d; } return 0; };
/** Plain "gemini-N-flash" chat models, newest first, so the test never depends on one model being up or retired. */
export function rankGeminiModels(models: { name?: string; supportedGenerationMethods?: string[] }[]): string[] {
  const found: { v: string; name: string }[] = [];
  for (const m of models) {
    const mm = /^models\/gemini-(\d+(?:\.\d+)?)-flash$/.exec(m.name ?? '');
    if (!mm || !(m.supportedGenerationMethods ?? []).includes('generateContent')) continue;
    found.push({ v: mm[1], name: m.name! });
  }
  return found.sort((a, b) => cmpVer(b.v, a.v)).map(x => x.name);
}
export function pickGeminiModel(models: { name?: string; supportedGenerationMethods?: string[] }[]): string | null {
  return rankGeminiModels(models)[0] ?? null;
}
export function pickGroqModel(models: { id?: string }[]): string | null {
  const ids = models.map(m => m.id ?? '').filter(id => id && !/(whisper|guard|orpheus|tts|allam|embed)/i.test(id));
  return ids.includes('openai/gpt-oss-20b') ? 'openai/gpt-oss-20b' : (ids[0] ?? null);
}

const pass = (message: string, warn?: string): Outcome => ({ ok: true, message, ...(warn ? { warn } : {}) });
const fail = (message: string): Outcome => ({ ok: false, message });
// deno-lint-ignore no-explicit-any
type Any = any;
async function call(f: FetchFn, url: string, init: RequestInit = {}, ms = 25_000): Promise<{ status: number; j: Any; t: string }> {
  const r = await f(url, { ...init, signal: AbortSignal.timeout(ms) });
  const t = await r.text(); let j: Any = null; try { j = JSON.parse(t); } catch { /* not json */ }
  return { status: r.status, j, t };
}
const graphErr = (j: Any) => String(j?.error?.message ?? '').slice(0, 160);

async function testGemini(v: Record<string, string>, f: FetchFn): Promise<Outcome> {
  const key = v.cfg_GEMINI_API_KEY; const B = 'https://generativelanguage.googleapis.com/v1beta'; const h = { 'x-goog-api-key': key };
  const l = await call(f, `${B}/models?pageSize=200`, { headers: h });
  if (l.status === 400 || l.status === 401 || l.status === 403) return fail('Google rejected this key. Create a new one in Google AI Studio.');
  if (l.status === 429) return pass('Key accepted by Google.', 'Over its free limit right now. It recovers by itself.');
  if (l.status !== 200) return fail(`Google answered with an error (${l.status}). Try again in a minute.`);
  const ranked = rankGeminiModels(l.j?.models ?? []);
  // Always keep stable fallbacks at the end: a brand-new model can be busy (503) while older ones answer fine.
  const candidates = Array.from(new Set([...ranked.slice(0, 3), 'models/gemini-2.5-flash', 'models/gemini-flash-latest'])).slice(0, 5);
  if (!ranked.length) return pass('Key accepted by Google.', 'No chat model was listed for this key.');
  let lastStatus = 0, lastModel = '';
  for (const model of candidates) {
    const g = await call(f, `${B}/${model}:generateContent`, { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Reply with the single word: ready' }] }], generationConfig: { maxOutputTokens: 32 } }) }).catch(() => ({ status: 0, j: null, t: '' }));
    if (g.status === 200) return pass(`Working. It answered a real question using ${model.replace('models/', '')}.`);
    if (g.status === 429) return pass('Key accepted by Google.', 'Over its free limit right now. It recovers by itself.');
    lastStatus = g.status; lastModel = model;
    if (g.status === 400 || g.status === 401 || g.status === 403) break; // key problem, other models will not help
    // 404 / 5xx / timeout: this model is missing or busy, try the next one
  }
  return fail(`The key is accepted but no Gemini model answered (last: ${lastModel.replace('models/', '')}, ${lastStatus}). Try again in a minute.`);
}

async function testGroq(v: Record<string, string>, f: FetchFn): Promise<Outcome> {
  const key = v.cfg_GROQ_API_KEY; const B = 'https://api.groq.com/openai/v1'; const h = { Authorization: `Bearer ${key}` };
  const l = await call(f, `${B}/models`, { headers: h });
  if (l.status === 401 || l.status === 403) return fail('Groq rejected this key. Create a new one in the Groq console.');
  if (l.status === 429) return pass('Key accepted by Groq.', 'Over its free limit right now. It recovers by itself.');
  if (l.status !== 200) return fail(`Groq answered with an error (${l.status}). Try again in a minute.`);
  const model = pickGroqModel(l.j?.data ?? []);
  if (!model) return pass('Key accepted by Groq.', 'No chat model was listed for this key.');
  const g = await call(f, `${B}/chat/completions`, { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Reply with the single word: ready' }], max_tokens: 50 }) });
  if (g.status === 200) return pass(`Working. It answered a real question using ${model}.`);
  if (g.status === 429) return pass('Key accepted by Groq.', 'Over its free limit right now. It recovers by itself.');
  return fail(`The key is accepted but ${model} did not answer (${g.status}).`);
}

async function testAnthropic(v: Record<string, string>, f: FetchFn): Promise<Outcome> {
  const r = await call(f, 'https://api.anthropic.com/v1/models?limit=1', { headers: { 'x-api-key': v.cfg_ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' } });
  if (r.status === 200) return pass('Working. Anthropic accepted the key.');
  if (r.status === 401 || r.status === 403) return fail('Anthropic rejected this key.');
  if (r.status === 429) return pass('Key accepted by Anthropic.', 'Rate limited right now.');
  return fail(`Anthropic answered with an error (${r.status}).`);
}

async function testWhatsapp(v: Record<string, string>, f: FetchFn): Promise<Outcome> {
  const id = v.cfg_WHATSAPP_PHONE_NUMBER_ID;
  if (!/^\d{6,20}$/.test(id)) return fail('Phone number ID should be only digits.');
  const r = await call(f, `https://graph.facebook.com/v21.0/${id}?fields=display_phone_number,verified_name`, { headers: { Authorization: `Bearer ${v.cfg_WHATSAPP_TOKEN}` } });
  if (r.status === 200) return pass(`Working. Connected to ${r.j?.display_phone_number ?? 'your number'}${r.j?.verified_name ? ` (${r.j.verified_name})` : ''}.`);
  if (r.j?.error?.code === 190) return fail('WhatsApp says this access token is expired or wrong. Create a permanent token.');
  if (r.j?.error?.code === 100) return fail('This token cannot see that Phone number ID. Check both values.');
  return fail(`WhatsApp refused it (${r.status}). ${graphErr(r.j)}`.trim());
}

async function testTelegram(v: Record<string, string>, f: FetchFn): Promise<Outcome> {
  const tok = v.cfg_TELEGRAM_BOT_TOKEN;
  const me = await call(f, `https://api.telegram.org/bot${tok}/getMe`);
  if (me.status !== 200 || !me.j?.ok) return fail('Telegram rejected this bot token. Get a new one from @BotFather.');
  const chat = v.cfg_TELEGRAM_CHAT_ID;
  if (!chat) return pass(`Bot token works (@${me.j.result?.username ?? 'bot'}).`, 'Add your Chat ID so alerts have somewhere to go.');
  const c = await call(f, `https://api.telegram.org/bot${tok}/getChat?chat_id=${encodeURIComponent(chat)}`);
  if (c.status === 200 && c.j?.ok) return pass(`Working. Bot @${me.j.result?.username ?? 'bot'} can reach that chat.`);
  return fail('The bot token works, but that Chat ID is not reachable. Open your bot in Telegram, press Start, then check the Chat ID.');
}

async function testEmail(v: Record<string, string>, f: FetchFn): Promise<Outcome> {
  const from = v.cfg_RESEND_FROM_EMAIL;
  if (from && !/^[^<>@\s]+@[^<>@\s]+\.[^<>@\s]+$|^[^<>]+<[^<>@\s]+@[^<>@\s]+\.[^<>@\s]+>$/.test(from)) return fail('The From address does not look right. Example: Bhajrang Fitness <hello@yourdomain.com>');
  const r = await call(f, 'https://api.resend.com/domains', { headers: { Authorization: `Bearer ${v.cfg_RESEND_API_KEY}` } });
  if (r.status === 200) return pass(`Working. Resend accepted the key (${(r.j?.data ?? []).length} domain(s)).`);
  if (r.status === 401 && r.j?.name === 'restricted_api_key') return pass('Working. This is a send-only key, which is the safest kind.');
  if (r.status === 401 || r.status === 403) return fail('Resend rejected this key.');
  return fail(`Resend answered with an error (${r.status}).`);
}

async function testGmail(v: Record<string, string>, _f: FetchFn, ctx: Ctx): Promise<Outcome> {
  const user = v.cfg_GMAIL_USER.toLowerCase(); const appPass = v.cfg_GMAIL_APP_PASSWORD;
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(user)) return fail('The Gmail address does not look right. Example: yourgym@gmail.com');
  if (!/^[a-z]{16}$/i.test(appPass)) return fail('An App Password is exactly 16 letters. Create one at myaccount.google.com/apppasswords (not your normal Gmail password).');
  if (!ctx.smtpLogin) return fail('The Gmail login test is not available right now.');
  const r = await ctx.smtpLogin(user, appPass);
  if (r.ok) return pass(`Working. Gmail accepted the login for ${user}.`, /@(gmail|googlemail)\.com$/.test(user) ? undefined : 'This is not a gmail.com address. It works only if it is a Google account.');
  if (r.code === 535) return fail('Gmail rejected this login. Check the address, use a 16-letter App Password (not your normal password) and make sure 2-Step Verification is on.');
  return fail(`Gmail did not accept the connection${r.code ? ` (${r.code})` : ''}. ${r.error ?? ''}`.trim());
}

async function testPush(v: Record<string, string>, f: FetchFn): Promise<Outcome> {
  const app = v.cfg_ONESIGNAL_APP_ID;
  if (!/^[0-9a-f-]{36}$/i.test(app)) return fail('App ID should look like 8-4-4-4-12 letters and digits.');
  const r = await call(f, `https://api.onesignal.com/notifications?app_id=${encodeURIComponent(app)}&limit=1`, { headers: { Authorization: `Key ${v.cfg_ONESIGNAL_API_KEY}` } });
  if (r.status === 200) return pass('Working. OneSignal accepted the key for this app.');
  if (r.status === 401 || r.status === 403) return fail('OneSignal rejected this REST API key for that App ID.');
  return fail(`OneSignal answered with an error (${r.status}).`);
}

async function testGithub(v: Record<string, string>, f: FetchFn, ctx: Ctx): Promise<Outcome> {
  const h = { Authorization: `Bearer ${v.hub_github_token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'rbf-api-connections' };
  const u = await call(f, 'https://api.github.com/user', { headers: h });
  if (u.status === 401) return fail('GitHub says "Bad credentials". Create a new token.');
  if (u.status !== 200) return fail(`GitHub answered with an error (${u.status}).`);
  if (!ctx.repo) return pass(`Working as ${u.j?.login ?? 'your account'}.`, 'No repository is chosen yet (Agent Hub → Connections).');
  const rp = await call(f, `https://api.github.com/repos/${ctx.repo}`, { headers: h });
  if (rp.status !== 200) return fail(`The token works, but it cannot open ${ctx.repo}. Give it access to that repository.`);
  return rp.j?.permissions?.push ? pass(`Working as ${u.j?.login ?? 'your account'}. It can open pull requests on ${ctx.repo}.`)
    : pass(`Working as ${u.j?.login ?? 'your account'}.`, 'This token can read but not write. Give it Contents and Pull requests: Read & write.');
}

async function testMeta(v: Record<string, string>, f: FetchFn): Promise<Outcome> {
  const h = { Authorization: `Bearer ${v.hub_meta_page_token}` };
  const page = v.hub_meta_page_id;
  if (!page) return fail('Add your Facebook Page ID so the token can be checked against your Page.');
  const r = await call(f, `https://graph.facebook.com/v21.0/${encodeURIComponent(page)}?fields=name`, { headers: h });
  if (r.status !== 200) return fail(r.j?.error?.code === 190 ? `Meta says the token is expired or wrong. ${graphErr(r.j)}` : `Meta refused it (${r.status}). ${graphErr(r.j)}`.trim());
  const ig = v.hub_meta_ig_user_id;
  if (ig) {
    const i = await call(f, `https://graph.facebook.com/v21.0/${encodeURIComponent(ig)}?fields=username`, { headers: h });
    if (i.status !== 200) return pass(`Facebook Page "${r.j?.name ?? page}" works.`, 'The Instagram account ID could not be opened with this token.');
  }
  return pass(`Working. Connected to the Page "${r.j?.name ?? page}"${ig ? ' and Instagram' : ''}.`);
}

async function testAstro(v: Record<string, string>, f: FetchFn): Promise<Outcome> {
  const url = v.hub_astro_engine_url.replace(/\/+$/, '');
  if (!/^https:\/\/[^\s/]+/.test(url)) return fail('The engine address must start with https://');
  const h = await call(f, `${url}/health`, {}, 70_000);
  if (h.status !== 200 || !h.j?.ok) return fail('Could not reach the engine. It may be waking up, so try again in a minute.');
  const c = await call(f, `${url}/chart`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-engine-key': v.hub_astro_engine_key },
    body: JSON.stringify({ name: 'Test', date: '1990-01-15', time: '10:30', tz_hours: 5.5, lat: 23.0, lon: 88.5, ayanamsa: 'lahiri', node: 'mean' }) }, 70_000);
  if (c.status === 200 && c.j?.ok) return pass('Working. The engine calculated a real chart with this key.');
  if (c.status === 401 || c.status === 403) return fail('The engine is online but rejected this key.');
  return fail(`The engine is online but the chart test failed (${c.status}).`);
}

const TESTS: Record<string, (v: Record<string, string>, f: FetchFn, ctx: Ctx) => Promise<Outcome>> = {
  gemini: testGemini, groq: testGroq, anthropic: testAnthropic, whatsapp: testWhatsapp, telegram: testTelegram,
  gmail: testGmail, email: testEmail, push: testPush, github: testGithub, meta: testMeta, astro: testAstro,
};

/** Which required fields are still empty, by label. */
export function missingRequired(svc: Service, values: Record<string, string>): string[] {
  return svc.fields.filter(x => !x.optional && !values[x.name]).map(x => x.label);
}

/** Runs the real test for one service. Never throws and never contains a secret in its message. */
export async function runTest(id: string, values: Record<string, string>, f: FetchFn, ctx: Ctx = {}): Promise<Outcome> {
  const svc = serviceById(id); if (!svc) return fail('Unknown service.');
  const miss = missingRequired(svc, values);
  if (miss.length) return fail(`Still needed: ${miss.join(', ')}.`);
  try {
    const o = await TESTS[id](values, f, ctx);
    return { ...o, message: scrub(o.message, values), ...(o.warn ? { warn: scrub(o.warn, values) } : {}) };
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    return fail(scrub(/timeout|abort/i.test(m) ? 'The service did not answer in time. Try again.' : `Could not reach the service. ${m}`, values));
  }
}
