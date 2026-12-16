import test from 'node:test';
import assert from 'node:assert/strict';
import { SERVICES, allFieldNames, cleanValue, missingRequired, pickGeminiModel, pickGroqModel, runTest, scrub, serviceById, type FetchFn } from '../../supabase/functions/api-connections/services.ts';

const res = (status: number, body: unknown = {}) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
/** Fake internet: first matching route wins; every request is recorded. */
function fake(routes: [RegExp, (url: string, init?: RequestInit) => Response][]) {
  const calls: string[] = [];
  const f: FetchFn = async (url, init) => { calls.push(url); for (const [re, h] of routes) if (re.test(url)) return h(url, init); throw new Error('unexpected ' + url); };
  return { f, calls };
}
const KEY = 'AIzaSECRETSECRETSECRET1234567890';

test('registry: every field has its own name (no duplicate keys by design) and is a name the Vault allows', () => {
  const names = allFieldNames();
  assert.equal(new Set(names).size, names.length);
  const allowedHub = ['hub_github_token', 'hub_meta_page_token', 'hub_meta_page_id', 'hub_meta_ig_user_id', 'hub_astro_engine_url', 'hub_astro_engine_key'];
  for (const n of names) assert.ok(allowedHub.includes(n) || /^cfg_[A-Z][A-Z0-9_]{1,50}$/.test(n), n);
  assert.equal(new Set(SERVICES.map(s => s.id)).size, SERVICES.length);
});

test('cleanValue: secrets lose stray whitespace and newlines, plain fields are trimmed', () => {
  const secret = serviceById('groq')!.fields[0], plain = serviceById('whatsapp')!.fields[1];
  assert.equal(cleanValue(secret, '  gsk_abc\n def  '), 'gsk_abcdef');
  assert.equal(cleanValue(plain, '  123456789012  '), '123456789012');
  assert.equal(cleanValue(secret, undefined), '');
});

test('scrub removes secret values from any text', () => {
  assert.equal(scrub(`bad ${KEY} here`, { a: KEY, b: '' }), 'bad ••• here');
  assert.ok(!scrub('x'.repeat(1000), {}).includes('x'.repeat(301)));
});

test('model pickers choose the newest chat model and skip non-chat ones', () => {
  const m = (name: string, ok = true) => ({ name, supportedGenerationMethods: ok ? ['generateContent'] : ['embedContent'] });
  assert.equal(pickGeminiModel([m('models/gemini-2.5-flash'), m('models/gemini-3.8-flash'), m('models/gemini-3.10-flash'), m('models/gemini-9-flash', false), m('models/gemini-3.8-flash-lite')]), 'models/gemini-3.10-flash');
  assert.equal(pickGeminiModel([]), null);
  assert.equal(pickGroqModel([{ id: 'whisper-large-v3' }, { id: 'meta-llama/llama-prompt-guard-2-22m' }, { id: 'qwen/qwen3.8-27b' }]), 'qwen/qwen3.8-27b');
  assert.equal(pickGroqModel([{ id: 'qwen/qwen3.8-27b' }, { id: 'openai/gpt-oss-20b' }]), 'openai/gpt-oss-20b');
});

test('Gemini: a good key is proven by a real answer from the newest model', async () => {
  const { f, calls } = fake([
    [/\/models\?pageSize/, () => res(200, { models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] }] })],
    [/gemini-3\.8-flash:generateContent/, () => res(200, { candidates: [] })],
  ]);
  const o = await runTest('gemini', { cfg_GEMINI_API_KEY: KEY }, f);
  assert.equal(o.ok, true); assert.match(o.message, /gemini-3\.8-flash/); assert.ok(calls.some(c => c.includes('gemini-3.8-flash:generateContent')));
});

test('Gemini: a busy newest model (503) falls through to the next model instead of failing the key', async () => {
  const { f, calls } = fake([
    [/\/models\?pageSize/, () => res(200, { models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] }] })],
    [/gemini-3\.8-flash:generateContent/, () => res(503, { error: { message: 'overloaded' } })],
    [/gemini-2\.5-flash:generateContent/, () => res(200, { candidates: [] })],
  ]);
  const o = await runTest('gemini', { cfg_GEMINI_API_KEY: KEY }, f);
  assert.equal(o.ok, true); assert.match(o.message, /gemini-2\.5-flash/);
  assert.ok(calls.some(c => c.includes('gemini-3.8-flash:generateContent')));
  const allDown = await runTest('gemini', { cfg_GEMINI_API_KEY: KEY }, fake([
    [/\/models\?pageSize/, () => res(200, { models: [{ name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] }] })],
    [/generateContent/, () => res(503)],
  ]).f);
  assert.equal(allDown.ok, false); assert.ok(!allDown.message.includes(KEY));
});

test('Gemini: rejected key fails, quota exceeded passes with a warning, and no message contains the key', async () => {
  const bad = await runTest('gemini', { cfg_GEMINI_API_KEY: KEY }, fake([[/./, () => res(400, { error: { message: `API key ${KEY} not valid` } })]]).f);
  assert.equal(bad.ok, false); assert.ok(!bad.message.includes(KEY));
  const limited = await runTest('gemini', { cfg_GEMINI_API_KEY: KEY }, fake([[/./, () => res(429)]]).f);
  assert.equal(limited.ok, true); assert.match(limited.warn ?? '', /free limit/);
});

test('Groq: skips speech models, needs a real answer, rejects bad keys', async () => {
  const ok = fake([[/\/models$/, () => res(200, { data: [{ id: 'whisper-large-v3' }, { id: 'openai/gpt-oss-120b' }] })], [/chat\/completions/, (_u, i) => { assert.match(String(i?.body), /gpt-oss-120b/); return res(200, {}); }]]);
  assert.equal((await runTest('groq', { cfg_GROQ_API_KEY: 'gsk_abcdefghijkl' }, ok.f)).ok, true);
  const bad = await runTest('groq', { cfg_GROQ_API_KEY: 'gsk_abcdefghijkl' }, fake([[/./, () => res(401, { error: { code: 'invalid_api_key' } })]]).f);
  assert.equal(bad.ok, false);
});

test('Anthropic and Resend', async () => {
  assert.equal((await runTest('anthropic', { cfg_ANTHROPIC_API_KEY: 'sk-ant-abcdef123456' }, fake([[/./, () => res(200, {})]]).f)).ok, true);
  assert.equal((await runTest('anthropic', { cfg_ANTHROPIC_API_KEY: 'sk-ant-abcdef123456' }, fake([[/./, () => res(401, {})]]).f)).ok, false);
  const sendOnly = await runTest('email', { cfg_RESEND_API_KEY: 're_abcdef123456' }, fake([[/./, () => res(401, { name: 'restricted_api_key' })]]).f);
  assert.equal(sendOnly.ok, true);
  assert.equal((await runTest('email', { cfg_RESEND_API_KEY: 're_abcdef123456' }, fake([[/./, () => res(401, { name: 'validation_error' })]]).f)).ok, false);
  assert.equal((await runTest('email', { cfg_RESEND_API_KEY: 're_abcdef123456', cfg_RESEND_FROM_EMAIL: 'not an email' }, fake([]).f)).ok, false);
});

test('WhatsApp needs both fields; expired tokens and wrong IDs get plain explanations', async () => {
  const none = await runTest('whatsapp', { cfg_WHATSAPP_TOKEN: 'EAAtokentokentoken' }, fake([]).f);
  assert.equal(none.ok, false); assert.match(none.message, /Phone number ID/);
  const badId = await runTest('whatsapp', { cfg_WHATSAPP_TOKEN: 'EAAtokentokentoken', cfg_WHATSAPP_PHONE_NUMBER_ID: 'abc' }, fake([]).f);
  assert.match(badId.message, /digits/);
  const expired = await runTest('whatsapp', { cfg_WHATSAPP_TOKEN: 'EAAtokentokentoken', cfg_WHATSAPP_PHONE_NUMBER_ID: '123456789012345' }, fake([[/./, () => res(401, { error: { code: 190, message: 'expired' } })]]).f);
  assert.match(expired.message, /expired or wrong/);
  const good = await runTest('whatsapp', { cfg_WHATSAPP_TOKEN: 'EAAtokentokentoken', cfg_WHATSAPP_PHONE_NUMBER_ID: '123456789012345' }, fake([[/./, () => res(200, { display_phone_number: '+91 98765 43210', verified_name: 'Bhajrang Fitness' })]]).f);
  assert.equal(good.ok, true); assert.match(good.message, /98765/);
});

test('Telegram: token alone passes with a warning; unreachable chat fails; a thrown network error never leaks the token', async () => {
  const TOK = '123456789:AAFsecretsecretsecretsecret';
  const meOnly = fake([[/getMe/, () => res(200, { ok: true, result: { username: 'gym_bot' } })]]);
  const a = await runTest('telegram', { cfg_TELEGRAM_BOT_TOKEN: TOK }, meOnly.f);
  assert.equal(a.ok, true); assert.ok(a.warn);
  const noChat = fake([[/getMe/, () => res(200, { ok: true, result: { username: 'gym_bot' } })], [/getChat/, () => res(400, { ok: false })]]);
  assert.equal((await runTest('telegram', { cfg_TELEGRAM_BOT_TOKEN: TOK, cfg_TELEGRAM_CHAT_ID: '42' }, noChat.f)).ok, false);
  const boom: FetchFn = async url => { throw new Error('connect failed to ' + url); };
  const leak = await runTest('telegram', { cfg_TELEGRAM_BOT_TOKEN: TOK }, boom);
  assert.equal(leak.ok, false); assert.ok(!leak.message.includes(TOK));
});

test('GitHub: bad credentials fail; read-only tokens pass with a warning; write tokens pass', async () => {
  const T = { hub_github_token: 'ghp_abcdefghijklmnop' };
  assert.equal((await runTest('github', T, fake([[/./, () => res(401, { message: 'Bad credentials' })]]).f)).ok, false);
  const ro =fake([[/\/user$/, () => res(200, { login: 'rajib' })], [/repos\//, () => res(200, { permissions: { push: false } })]]);
  const r1 = await runTest('github', T, ro.f, { repo: 'a/b' }); assert.equal(r1.ok, true); assert.match(r1.warn ?? '', /read but not write/);
  const rw = fake([[/\/user$/, () => res(200, { login: 'rajib' })], [/repos\//, () => res(200, { permissions: { push: true } })]]);
  const r2 = await runTest('github', T, rw.f, { repo: 'a/b' }); assert.equal(r2.ok, true); assert.equal(r2.warn, undefined);
});

test('Meta: needs the Page ID; an expired token fails with a clear reason', async () => {
  assert.match((await runTest('meta', { hub_meta_page_token: 'EAAmetatokenmetatoken' }, fake([]).f)).message, /Still needed/);
  const expired = await runTest('meta', { hub_meta_page_token: 'EAAmetatokenmetatoken', hub_meta_page_id: '1234567890' }, fake([[/./, () => res(400, { error: { code: 190, message: 'Session has expired' } })]]).f);
  assert.equal(expired.ok, false); assert.match(expired.message, /expired/);
});

test('Swiss engine: online and key accepted passes, wrong key fails, non-https address is refused', async () => {
  const V = { hub_astro_engine_url: 'https://engine.example.com/', hub_astro_engine_key: 'enginekeyenginekey' };
  const good = fake([[/\/health$/, () => res(200, { ok: true })], [/\/chart$/, () => res(200, { ok: true })]]);
  assert.equal((await runTest('astro', V, good.f)).ok, true);
  assert.ok(good.calls.every(c => !c.includes('//health')), 'trailing slash handled');
  const wrongKey = fake([[/\/health$/, () => res(200, { ok: true })], [/\/chart$/, () => res(401)]]);
  assert.match((await runTest('astro', V, wrongKey.f)).message, /rejected this key/);
  assert.equal((await runTest('astro', { ...V, hub_astro_engine_url: 'http://x.com' }, fake([]).f)).ok, false);
});

test('missingRequired lists only required fields', () => {
  const tg = serviceById('telegram')!;
  assert.deepEqual(missingRequired(tg, {}), ['Bot token']);
  assert.deepEqual(missingRequired(tg, { cfg_TELEGRAM_BOT_TOKEN: 'x' }), []);
});
