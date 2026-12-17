import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMime, encodeHeader, isEmail, smtpCheckLogin, smtpSend, utf8ToB64, type Conn } from '../../supabase/functions/_shared/smtp.ts';
import { emailReady, sendMail } from '../../supabase/functions/_shared/mailer.ts';
import { runTest } from '../../supabase/functions/api-connections/services.ts';

/** A fake Gmail server. It answers like the real one and records what the client sent. */
function fakeServer(opts: { goodPass?: string; rcptCode?: number; dataCode?: number; fragment?: boolean } = {}) {
  const good = opts.goodPass ?? 'abcdefghijklmnop';
  const sent: string[] = []; const queue: string[] = ['220 smtp.gmail.com ESMTP ready\r\n'];
  let state: 'cmd' | 'user' | 'pass' | 'data' = 'cmd'; let user = ''; let body = ''; let closed = false;
  const reply = (s: string) => { if (opts.fragment && s.length > 8) { queue.push(s.slice(0, 7), s.slice(7)); } else queue.push(s); };
  const conn: Conn = {
    async read() { while (!queue.length) await new Promise(r => setTimeout(r, 1)); return queue.shift()!; },
    async write(s: string) {
      if (state === 'data') { body += s; if (body.endsWith('\r\n.\r\n')) { state = 'cmd'; reply(`${opts.dataCode ?? 250} 2.0.0 OK queued\r\n`); } return; }
      for (const line of s.split('\r\n').filter(Boolean)) {
        sent.push(line);
        if (state === 'user') { user = Buffer.from(line, 'base64').toString(); state = 'pass'; reply('334 UGFzc3dvcmQ6\r\n'); }
        else if (state === 'pass') { const p = Buffer.from(line, 'base64').toString(); state = 'cmd'; reply(p === good ? '235 2.7.0 Accepted\r\n' : '535-5.7.8 Username and Password not accepted.\r\n535 5.7.8 Learn more\r\n'); }
        else if (line.startsWith('EHLO')) reply('250-smtp.gmail.com at your service\r\n250-AUTH LOGIN PLAIN\r\n250 8BITMIME\r\n');
        else if (line === 'AUTH LOGIN') { state = 'user'; reply('334 VXNlcm5hbWU6\r\n'); }
        else if (line.startsWith('MAIL FROM')) reply('250 2.1.0 OK\r\n');
        else if (line.startsWith('RCPT TO')) reply(`${opts.rcptCode ?? 250} 2.1.5 OK\r\n`);
        else if (line === 'DATA') { state = 'data'; body = ''; reply('354 Go ahead\r\n'); }
        else if (line === 'QUIT') reply('221 2.0.0 closing\r\n');
      }
    },
    close() { closed = true; },
  };
  return { connect: async () => conn, sent, get body() { return body; }, get user() { return user; }, get closed() { return closed; } };
}
const GOOD = { user: 'gym@gmail.com', pass: 'abcdefghijklmnop' };

test('login: right password is accepted, wrong one gives code 535, and the connection is always closed', async () => {
  const ok = fakeServer(); const r = await smtpCheckLogin({ ...GOOD, connect: ok.connect });
  assert.equal(r.ok, true); assert.equal(ok.user, 'gym@gmail.com'); assert.ok(ok.closed);
  const bad = fakeServer({ goodPass: 'zzzzzzzzzzzzzzzz' }); const b = await smtpCheckLogin({ ...GOOD, connect: bad.connect });
  assert.equal(b.ok, false); assert.equal(b.code, 535); assert.ok(!(b.error ?? '').includes(GOOD.pass)); assert.ok(bad.closed);
});

test('replies split across network chunks and multi-line replies are read correctly', async () => {
  const s = fakeServer({ fragment: true }); assert.equal((await smtpCheckLogin({ ...GOOD, connect: s.connect })).ok, true);
});

test('send: full conversation, PDF attached, dots at line start are escaped, nothing leaks the password', async () => {
  const s = fakeServer();
  const r = await smtpSend({ ...GOOD, connect: s.connect }, { to: 'rahul@example.com', toName: 'Rahul Das', fromName: 'Bhajrang Fitness', subject: 'Welcome Rahul', text: 'Hello\n.dot line\nBye', html: '<p>Hello</p>', attachments: [{ filename: 'INV-000123.pdf', contentBase64: Buffer.from('%PDF-1.4 test').toString('base64'), contentType: 'application/pdf' }] });
  assert.equal(r.ok, true);
  const order = s.sent.filter(l => /^(EHLO|AUTH|MAIL|RCPT|DATA|QUIT)/.test(l)).map(l => l.split(/[ :]/)[0]);
  assert.deepEqual(order, ['EHLO', 'AUTH', 'MAIL', 'RCPT', 'DATA', 'QUIT']);
  assert.ok(s.sent.includes('MAIL FROM:<gym@gmail.com>')); assert.ok(s.sent.includes('RCPT TO:<rahul@example.com>'));
  const mime = s.body; assert.ok(mime.endsWith('\r\n.\r\n'));
  assert.match(mime, /^From: "Bhajrang Fitness" <gym@gmail\.com>/); assert.match(mime, /To: "Rahul Das" <rahul@example\.com>/);
  assert.match(mime, /Content-Type: multipart\/mixed; boundary=/); assert.match(mime, /Content-Type: application\/pdf; name="INV-000123\.pdf"/);
  assert.match(mime, /Content-Disposition: attachment; filename="INV-000123\.pdf"/); assert.ok(mime.includes(Buffer.from('%PDF-1.4 test').toString('base64')));
  assert.ok(!mime.includes(GOOD.pass));
});

test('send failures are reported, not thrown: bad recipient, rejected message', async () => {
  const a = await smtpSend({ ...GOOD, connect: fakeServer({ rcptCode: 550 }).connect }, { to: 'nobody@example.com', subject: 's', text: 't' });
  assert.equal(a.ok, false); assert.equal(a.code, 550);
  const b = await smtpSend({ ...GOOD, connect: fakeServer({ dataCode: 554 }).connect }, { to: 'a@example.com', subject: 's', text: 't' });
  assert.equal(b.ok, false); assert.equal(b.code, 554);
  const c = await smtpSend({ ...GOOD, connect: async () => { throw new Error('boom'); } }, { to: 'a@example.com', subject: 's', text: 't' });
  assert.equal(c.ok, false);
  const d = await smtpSend({ ...GOOD, connect: fakeServer().connect }, { to: 'not-an-email', subject: 's', text: 't' }); assert.equal(d.ok, false);
});

test('MIME: line breaks cannot inject headers, Hindi and emoji survive, long base64 is wrapped', () => {
  const m = buildMime('gym@gmail.com', { to: 'a@example.com', toName: 'Evil\r\nBcc: x@y.com', subject: 'Hi\r\nBcc: x@y.com', text: 'नमस्ते राहुल 💪', html: '<b>नमस्ते</b>' });
  assert.ok(!/\r\nBcc:/i.test(m)); assert.match(m, /Subject: Hi Bcc: x@y\.com/);
  const textPart = /Content-Type: text\/plain[^\r]*\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/.exec(m)![1].replace(/\r\n/g, '');
  assert.equal(Buffer.from(textPart, 'base64').toString('utf8'), 'नमस्ते राहुल 💪');
  assert.ok(m.split('\r\n').every(l => l.length <= 998));
  assert.equal(encodeHeader('Welcome'), 'Welcome'); assert.match(encodeHeader('स्वागत है'), /^=\?UTF-8\?B\?/);
  assert.equal(utf8ToB64('hi'), 'aGk='); assert.ok(isEmail('a@b.co')); assert.ok(!isEmail('a@b')); assert.ok(!isEmail('a b@c.com'));
});

const cfgOf = (v: Record<string, string>) => async (n: string) => v[n] ?? null;
const mail = { to: 'rahul@example.com', toName: 'Rahul', subject: 'Hi', text: 'Hello', attachments: [{ filename: 'a.pdf', contentBase64: 'QUJD' }] };

test('mailer: Gmail is used first; Resend is the fallback; failures are explained; nothing configured is reported', async () => {
  let resendCalls = 0; const fetchFn = (async () => { resendCalls++; return new Response('{}', { status: 200 }); }) as unknown as typeof fetch;
  const gmail = { GMAIL_USER: 'gym@gmail.com', GMAIL_APP_PASSWORD: 'abcdefghijklmnop', RESEND_API_KEY: 're_x' };
  assert.deepEqual(await sendMail(cfgOf(gmail), mail, { smtp: async () => ({ ok: true }), fetchFn }), { ok: true, configured: true, via: 'gmail' }); assert.equal(resendCalls, 0);
  const fb = await sendMail(cfgOf(gmail), mail, { smtp: async () => ({ ok: false, code: 421, error: 'busy' }), fetchFn }); assert.equal(fb.via, 'resend'); assert.equal(resendCalls, 1);
  const only = await sendMail(cfgOf({ GMAIL_USER: 'gym@gmail.com', GMAIL_APP_PASSWORD: 'abcdefghijklmnop' }), mail, { smtp: async () => ({ ok: false, code: 535 }) });
  assert.equal(only.ok, false); assert.match(only.reason!, /App Password/);
  const none = await sendMail(cfgOf({}), mail); assert.equal(none.configured, false); assert.equal(await emailReady(cfgOf({})), false); assert.equal(await emailReady(cfgOf({ RESEND_API_KEY: 'x' })), true);
  assert.equal(await emailReady(cfgOf({ GMAIL_USER: 'a@b.com' })), false);
  const badTo = await sendMail(cfgOf(gmail), { ...mail, to: 'oops' }, { smtp: async () => ({ ok: true }) }); assert.equal(badTo.ok, false);
  const down = await sendMail(cfgOf({ RESEND_API_KEY: 're_x' }), mail, { fetchFn: (async () => new Response('rate limited', { status: 429 })) as unknown as typeof fetch }); assert.match(down.reason!, /Resend: rate limited/);
});

test('API & Connections Gmail card: bad address, wrong-length password, rejected login, success; spaces in the pasted password are fine', async () => {
  const f = (async () => new Response('{}')) as unknown as typeof fetch;
  const run = (v: Record<string, string>, login?: (u: string, p: string) => Promise<{ ok: boolean; code?: number; error?: string }>) => runTest('gmail', v, f, { smtpLogin: login });
  assert.equal((await run({ cfg_GMAIL_USER: 'nope', cfg_GMAIL_APP_PASSWORD: 'abcdefghijklmnop' }, async () => ({ ok: true }))).ok, false);
  assert.match((await run({ cfg_GMAIL_USER: 'gym@gmail.com', cfg_GMAIL_APP_PASSWORD: 'short' }, async () => ({ ok: true }))).message, /16 letters/);
  assert.match((await run({ cfg_GMAIL_USER: 'gym@gmail.com', cfg_GMAIL_APP_PASSWORD: 'abcdefghijklmnop' }, async () => ({ ok: false, code: 535 }))).message, /rejected/);
  const okay = await run({ cfg_GMAIL_USER: 'Gym@Gmail.com', cfg_GMAIL_APP_PASSWORD: 'abcdefghijklmnop' }, async (u, p) => ({ ok: u === 'gym@gmail.com' && p === 'abcdefghijklmnop' }));
  assert.equal(okay.ok, true); assert.ok(!okay.message.includes('abcdefghijklmnop'));
  assert.equal((await run({ cfg_GMAIL_USER: 'gym@gmail.com' })).ok, false);
});
