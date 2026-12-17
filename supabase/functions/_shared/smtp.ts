// Minimal SMTP client for sending mail through Gmail (smtp.gmail.com, TLS on port 465) with an App Password.
// No imports. The network connection is injected, so tests run against a fake mail server in Node.
// Port 465 is used because Supabase blocks outbound ports 25 and 587.

export type Conn = { read(): Promise<string>; write(s: string): Promise<void>; close(): void };
export type Connector = (host: string, port: number) => Promise<Conn>;

export type SmtpOpts = { user: string; pass: string; host?: string; port?: number; connect?: Connector; timeoutMs?: number };
export type SmtpResult = { ok: boolean; code?: number; error?: string };
export type Attachment = { filename: string; contentBase64: string; contentType?: string };
export type Mail = { to: string; toName?: string; fromName?: string; subject: string; text: string; html?: string; attachments?: Attachment[] };

const CRLF = '\r\n';

/** Real connection (Deno only). */
export const denoConnector: Connector = async (host, port) => {
  // deno-lint-ignore no-explicit-any
  const D = (globalThis as any).Deno;
  if (!D?.connectTls) throw new Error('Secure connections are not available here.');
  const c = await D.connectTls({ hostname: host, port });
  const enc = new TextEncoder(), dec = new TextDecoder(); const buf = new Uint8Array(8192);
  return {
    async read() { const n = await c.read(buf); return n === null ? '' : dec.decode(buf.subarray(0, n)); },
    async write(s: string) { const b = enc.encode(s); let off = 0; while (off < b.length) off += await c.write(b.subarray(off)); },
    close() { try { c.close(); } catch { /* already closed */ } },
  };
};

// ---------------------------------------------------------------- helpers
const withTimeout = <T>(p: Promise<T>, ms: number, what: string): Promise<T> => new Promise<T>((res, rej) => {
  const t = setTimeout(() => rej(new Error(`${what} did not answer in time.`)), ms);
  p.then(v => { clearTimeout(t); res(v); }, e => { clearTimeout(t); rej(e); });
});
function bytesToB64(bytes: Uint8Array): string { let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(bin); }
export const utf8ToB64 = (s: string) => bytesToB64(new TextEncoder().encode(s));
const wrap76 = (b64: string) => (b64.match(/.{1,76}/g) ?? []).join(CRLF);
const rid = () => crypto.randomUUID().replace(/-/g, '');
const isAscii = (s: string) => /^[\x20-\x7E]*$/.test(s);
const noBreaks = (s: string) => String(s ?? '').replace(/[\r\n]+/g, ' ').trim();

/** RFC 2047 encoded-words for non-ASCII header text (subjects, names). */
export function encodeHeader(s: string): string {
  const t = noBreaks(s); if (isAscii(t)) return t;
  const chars = Array.from(t); const words: string[] = [];
  for (let i = 0; i < chars.length; i += 10) words.push(`=?UTF-8?B?${utf8ToB64(chars.slice(i, i + 10).join(''))}?=`);
  return words.join(CRLF + ' ');
}
const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
export const isEmail = (s: string) => EMAIL.test(String(s ?? '').trim());
function address(name: string | undefined, email: string): string {
  const e = String(email).trim(); if (!isEmail(e)) throw new Error('That email address does not look right.');
  const n = noBreaks(name ?? '').replace(/["<>\\]/g, ''); if (!n) return `<${e}>`;
  return isAscii(n) ? `"${n}" <${e}>` : `${encodeHeader(n)} <${e}>`;
}

/** Builds the full message (headers + body) with CRLF line endings. Bodies are base64 so any language is safe. */
export function buildMime(from: string, m: Mail): string {
  const part = (type: string, body: string) => [`Content-Type: ${type}; charset=UTF-8`, 'Content-Transfer-Encoding: base64', '', wrap76(utf8ToB64(body))].join(CRLF);
  const alt = `=_alt_${rid()}`, mix = `=_mix_${rid()}`;
  const textOrAlt = m.html
    ? { head: `multipart/alternative; boundary="${alt}"`, body: [`--${alt}`, part('text/plain', m.text), `--${alt}`, part('text/html', m.html), `--${alt}--`].join(CRLF) }
    : { head: '', body: part('text/plain', m.text) };
  const headers = [
    `From: ${address(m.fromName, from)}`, `To: ${address(m.toName, m.to)}`, `Subject: ${encodeHeader(m.subject)}`,
    `Date: ${new Date().toUTCString()}`, 'MIME-Version: 1.0',
  ];
  const files = m.attachments ?? [];
  if (!files.length) {
    if (textOrAlt.head) return [...headers, `Content-Type: ${textOrAlt.head}`, '', textOrAlt.body, ''].join(CRLF);
    return [...headers, textOrAlt.body, ''].join(CRLF);
  }
  const first = textOrAlt.head ? [`Content-Type: ${textOrAlt.head}`, '', textOrAlt.body].join(CRLF) : textOrAlt.body;
  const attach = files.map(f => {
    const name = noBreaks(f.filename).replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_') || 'file';
    return [`--${mix}`, `Content-Type: ${f.contentType || 'application/octet-stream'}; name="${name}"`, `Content-Disposition: attachment; filename="${name}"`, 'Content-Transfer-Encoding: base64', '', wrap76(f.contentBase64.replace(/\s+/g, ''))].join(CRLF);
  });
  return [...headers, `Content-Type: multipart/mixed; boundary="${mix}"`, '', `--${mix}`, first, ...attach, `--${mix}--`, ''].join(CRLF);
}

// ---------------------------------------------------------------- the conversation
export class SmtpError extends Error { constructor(public code: number, text: string) { super(`The mail server said ${code}. ${text.replace(/\s+/g, ' ').slice(0, 160)}`); } }

class Session {
  private buf = ''; private pending: string[] = [];
  constructor(private c: Conn, private ms: number) {}
  async reply(): Promise<{ code: number; text: string }> {
    for (;;) {
      let i: number;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).replace(/\r$/, ''); this.buf = this.buf.slice(i + 1); this.pending.push(line);
        if (/^\d{3}( |$)/.test(line)) { const code = Number(line.slice(0, 3)); const text = this.pending.join('\n'); this.pending = []; return { code, text }; }
      }
      const chunk = await withTimeout(this.c.read(), this.ms, 'The mail server');
      if (!chunk) throw new Error('The mail server closed the connection.');
      this.buf += chunk;
    }
  }
  async cmd(line: string, ok: number[]) {
    await withTimeout(this.c.write(line + CRLF), this.ms, 'The mail server');
    const r = await this.reply(); if (!ok.includes(r.code)) throw new SmtpError(r.code, r.text); return r;
  }
  async login(user: string, pass: string) {
    const g = await this.reply(); if (g.code !== 220) throw new SmtpError(g.code, g.text);
    await this.cmd('EHLO rbf.local', [250]);
    await this.cmd('AUTH LOGIN', [334]);
    await this.cmd(utf8ToB64(user), [334]);
    await this.cmd(utf8ToB64(pass), [235]);
  }
}

async function open(o: SmtpOpts) {
  const ms = o.timeoutMs ?? 20_000;
  const c = await withTimeout((o.connect ?? denoConnector)(o.host ?? 'smtp.gmail.com', o.port ?? 465), ms, 'The mail server');
  return { s: new Session(c, ms), c };
}
const failure = (e: unknown, o: SmtpOpts): SmtpResult => {
  const m = e instanceof Error ? e.message : String(e);
  return { ok: false, code: e instanceof SmtpError ? e.code : undefined, error: (o.pass ? m.split(o.pass).join('•••') : m).slice(0, 300) };
};

/** Logs in and quits, without sending anything. Never throws. */
export async function smtpCheckLogin(o: SmtpOpts): Promise<SmtpResult> {
  let conn: Conn | null = null;
  try {
    const { s, c } = await open(o); conn = c;
    await s.login(o.user, o.pass);
    await s.cmd('QUIT', [221]).catch(() => undefined);
    return { ok: true };
  } catch (e) { return failure(e, o); } finally { conn?.close(); }
}

/** Sends one message from the logged-in Gmail account. Never throws. */
export async function smtpSend(o: SmtpOpts, mail: Mail): Promise<SmtpResult> {
  let conn: Conn | null = null;
  try {
    const mime = buildMime(o.user, mail);
    const { s, c } = await open(o); conn = c;
    await s.login(o.user, o.pass);
    await s.cmd(`MAIL FROM:<${o.user}>`, [250]);
    await s.cmd(`RCPT TO:<${mail.to.trim()}>`, [250, 251]);
    await s.cmd('DATA', [354]);
    const data = mime.replace(/^\./gm, '..').replace(/\r\n$/, '') + CRLF + '.' + CRLF;
    await withTimeout(c.write(data), (o.timeoutMs ?? 20_000) * 2, 'The mail server');
    const r = await s.reply(); if (r.code !== 250) throw new SmtpError(r.code, r.text);
    await s.cmd('QUIT', [221]).catch(() => undefined);
    return { ok: true };
  } catch (e) { return failure(e, o); } finally { conn?.close(); }
}
