// Invoice engine: builds the invoice PDF, the motivational greeting and the email for new members and renewals.
// Pure TypeScript with no imports, so it runs in Deno (edge function) and Node (tests) alike.
// The PDF uses the built-in Helvetica fonts, so it needs no font files. It is plain English text and "Rs." for rupees.

export type InvoiceKind = 'registration' | 'renewal';

export type InvoiceLine = {
  description: string;
  start?: string | null; // YYYY-MM-DD
  end?: string | null;   // YYYY-MM-DD
  amount: number; discount: number; paid: number; due: number;
};

export type InvoiceData = {
  kind: InvoiceKind;
  invoiceNo: string;
  date: string; // YYYY-MM-DD
  gym: { name: string; phone?: string; address?: string };
  member: { id: string; name: string; phone?: string; email?: string };
  lines: InvoiceLine[];
  method: string;
  /** Only for registration: the member's first login passcode. Never set for renewals. */
  passcode?: string;
  loginUrl: string;
  greeting: { headline: string; message: string };
};

// ---------------------------------------------------------------- greetings
type Greeting = { headline: string; message: string };

const REGISTRATION_GREETINGS: Greeting[] = [
  { headline: 'Welcome to the family, {name}!', message: 'Today you did what most people only talk about: you showed up. Every champion starts with one decision, and you just made yours. At {gym} we will push you, support you and celebrate every rep with you. Your journey starts now.' },
  { headline: 'Your transformation begins today, {name}!', message: 'The best time to start was yesterday. The second best time is right now, and you chose now. Trust the process, stay consistent and let {gym} help you become the strongest version of yourself.' },
  { headline: 'Welcome, Warrior {name}!', message: 'Strength is not built in a day, but it is built every day. You have taken the hardest step by walking in. Keep showing up and the results will follow. We are proud to have you at {gym}.' },
  { headline: 'Great decision, {name}!', message: 'You are investing in the one body you will have for life. Some days will be tough, and those are the days that count. {gym} is with you for every set, every goal and every win.' },
  { headline: 'The first rep is done, {name}!', message: 'Discipline beats motivation, and you have already shown the discipline to begin. Set a goal, trust the plan and keep going. Welcome to {gym}. Let us make it happen together.' },
  { headline: 'Welcome aboard, {name}!', message: 'Do not wait for the perfect moment, make this the moment. Small efforts repeated daily become big results. Your coaches and the whole {gym} family are ready to back you up.' },
  { headline: 'Day one starts now, {name}!', message: 'Every strong person was once a beginner. What matters is that you started. Push a little harder each day and you will be amazed at who you become. Welcome to {gym}!' },
  { headline: 'You are in, {name}. Let us build!', message: 'Sweat today, smile tomorrow. Your health, your energy and your confidence are about to level up. {gym} is proud to be part of your journey. Make every session count.' },
];

const RENEWAL_GREETINGS: Greeting[] = [
  { headline: 'Welcome back to the grind, {name}!', message: 'Renewing is a promise to yourself, and you kept it. Consistency is what turns effort into results. Your next chapter at {gym} starts today. Let us make it your strongest one yet.' },
  { headline: 'Consistency wins, {name}!', message: 'Most people quit when it gets hard. You chose to continue, and that is exactly how champions are made. Thank you for trusting {gym} with your fitness journey. Keep the fire burning.' },
  { headline: 'Another round, another level, {name}!', message: 'Your renewal is more than a payment, it is a commitment to growth. Every workout you have done counts, and the best is still ahead. {gym} is right behind you.' },
  { headline: 'Proud of you, {name}!', message: 'Showing up again and again is the real secret of fitness. You are proving that your goals matter. Keep pushing, keep believing and keep going. See you at {gym}!' },
  { headline: 'Stronger every month, {name}!', message: 'Progress is built one session at a time, and you are on the right path. Set a new target for this membership and go chase it. The whole {gym} family is cheering for you.' },
  { headline: 'Your streak continues, {name}!', message: 'You did not stop, and that makes all the difference. Discipline today is freedom tomorrow. Thank you for staying with {gym}. Let us break some new records together.' },
  { headline: 'Keep going, {name}. You are unstoppable!', message: 'Your body keeps the score of every effort you put in. Another membership means another chance to beat yesterday. We are honoured to train with you at {gym}.' },
  { headline: 'Thank you for staying with us, {name}!', message: 'Loyalty to your goals is the best loyalty there is. Keep lifting, keep learning and keep leveling up. Your renewed membership at {gym} is ready, so go make it count.' },
];

export function pickGreeting(kind: InvoiceKind, name: string, gym: string, seed: number): Greeting {
  const pool = kind === 'registration' ? REGISTRATION_GREETINGS : RENEWAL_GREETINGS;
  const g = pool[Math.abs(Math.trunc(seed || 0)) % pool.length];
  const first = (name || '').trim().split(/\s+/)[0] || 'Warrior';
  const fill = (s: string) => s.replace(/\{name\}/g, first).replace(/\{gym\}/g, gym || 'Bhajrang Fitness');
  return { headline: fill(g.headline), message: fill(g.message) };
}
export const GREETING_COUNT = { registration: REGISTRATION_GREETINGS.length, renewal: RENEWAL_GREETINGS.length };

const CLOSING_LINES = ['Train hard. Stay consistent. Become unstoppable.', 'Your only competition is who you were yesterday.', 'Strong body. Strong mind. Strong future.'];

// ---------------------------------------------------------------- helpers
export function fmtDate(ymd?: string | null): string {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}/.test(ymd)) return '-';
  const [y, m, d] = ymd.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}
/** Indian digit grouping: 123456 -> "1,23,456". */
export function inr(n: number | null | undefined): string {
  const v = Math.round(Number(n) || 0);
  const neg = v < 0; const s = String(Math.abs(v));
  const last3 = s.slice(-3); const rest = s.slice(0, -3);
  const grouped = rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3 : last3;
  return `${neg ? '-' : ''}Rs. ${grouped}`;
}
const escHtml = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

/** The standard PDF fonts only cover basic Latin: map what we can, replace the rest with "?". */
export function pdfSafe(input: string): string {
  let s = String(input ?? '')
    .replace(/\u20B9/g, 'Rs.').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...').replace(/\u00A0/g, ' ');
  s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return s.replace(/[^\x20-\x7E]/g, '?');
}

// Helvetica glyph widths (1/1000 em) for ASCII 32..126.
const W = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
type FontKey = 'F1' | 'F2' | 'F3';
export function textWidth(s: string, size: number, font: FontKey = 'F1'): number {
  let w = 0;
  for (const ch of pdfSafe(s)) { const c = ch.charCodeAt(0); w += (c >= 32 && c <= 126 ? W[c - 32] : 556); }
  return (w / 1000) * size * (font === 'F2' ? 1.07 : 1);
}
function wrap(s: string, maxW: number, size: number, font: FontKey = 'F1'): string[] {
  const words = pdfSafe(s).split(/\s+/).filter(Boolean); const out: string[] = []; let cur = '';
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (textWidth(t, size, font) <= maxW || !cur) cur = t; else { out.push(cur); cur = w; }
  }
  if (cur) out.push(cur);
  return out;
}
function fit(s: string, maxW: number, size: number, font: FontKey = 'F1'): string {
  let t = pdfSafe(s);
  if (textWidth(t, size, font) <= maxW) return t;
  while (t.length > 1 && textWidth(t + '...', size, font) > maxW) t = t.slice(0, -1);
  return t + '...';
}

// ---------------------------------------------------------------- tiny PDF writer
const PW = 595, PH = 842;
type RGB = [number, number, number];
const n2 = (n: number) => (Math.round(n * 100) / 100).toString();
class Page {
  ops: string[] = [];
  private col(c: RGB, stroke = false) { this.ops.push(`${n2(c[0])} ${n2(c[1])} ${n2(c[2])} ${stroke ? 'RG' : 'rg'}`); }
  rect(x: number, top: number, w: number, h: number, fill: RGB) { this.col(fill); this.ops.push(`${n2(x)} ${n2(PH - top - h)} ${n2(w)} ${n2(h)} re f`); }
  line(x1: number, top1: number, x2: number, top2: number, c: RGB, width = 0.6) { this.col(c, true); this.ops.push(`${n2(width)} w ${n2(x1)} ${n2(PH - top1)} m ${n2(x2)} ${n2(PH - top2)} l S`); }
  text(s: string, x: number, top: number, size: number, font: FontKey, c: RGB, align: 'l' | 'r' | 'c' = 'l') {
    const t = pdfSafe(s); const w = textWidth(t, size, font);
    const px = align === 'r' ? x - w : align === 'c' ? x - w / 2 : x;
    this.col(c);
    this.ops.push(`BT /${font} ${n2(size)} Tf ${n2(px)} ${n2(PH - top)} Td (${t.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')}) Tj ET`);
  }
}

function assemblePdf(content: string, title: string): Uint8Array {
  const objs: string[] = [];
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[2] = '<< /Type /Pages /Kids [3 0 R] /Count 1 >>';
  objs[3] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 5 0 R /F2 6 0 R /F3 7 0 R >> >> /Contents 4 0 R >>`;
  objs[4] = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
  objs[5] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objs[6] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  objs[7] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>';
  objs[8] = `<< /Title (${pdfSafe(title).replace(/[\\()]/g, '')}) /Producer (Bhajrang Fitness) >>`;
  let out = '%PDF-1.4\n'; const offs: number[] = [];
  for (let i = 1; i < objs.length; i++) { offs[i] = out.length; out += `${i} 0 obj\n${objs[i]}\nendobj\n`; }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objs.length; i++) out += `${String(offs[i]).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R /Info 8 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff; // ASCII only by construction
  return bytes;
}

// ---------------------------------------------------------------- the invoice page
const DARK: RGB = [0.043, 0.063, 0.098], GOLD: RGB = [0.93, 0.74, 0.2], INK: RGB = [0.13, 0.15, 0.19], MUTED: RGB = [0.42, 0.46, 0.52];
const PANEL: RGB = [0.96, 0.965, 0.975], WHITE: RGB = [1, 1, 1], GREEN: RGB = [0.1, 0.6, 0.35], RED: RGB = [0.8, 0.18, 0.18], CYAN: RGB = [0.14, 0.62, 0.62], RULE: RGB = [0.86, 0.88, 0.9];

export function buildInvoicePdf(d: InvoiceData): Uint8Array {
  const p = new Page(); const L = 40, R = PW - 40, CW = R - L;
  const gym = d.gym.name || 'Bhajrang Fitness';
  const totals = d.lines.reduce((a, l) => ({ amount: a.amount + l.amount, discount: a.discount + l.discount, paid: a.paid + l.paid, due: a.due + l.due }), { amount: 0, discount: 0, paid: 0, due: 0 });

  // header band
  p.rect(0, 0, PW, 96, DARK); p.rect(0, 96, PW, 4, GOLD);
  p.text(gym.toUpperCase(), L, 46, 22, 'F2', GOLD);
  p.text(d.kind === 'registration' ? 'Membership registration' : 'Membership renewal', L, 66, 10, 'F1', WHITE);
  p.text('INVOICE', R, 42, 22, 'F2', WHITE, 'r');
  p.text(d.invoiceNo, R, 62, 10, 'F2', GOLD, 'r');
  p.text(`Date: ${fmtDate(d.date)}`, R, 78, 9.5, 'F1', WHITE, 'r');

  // greeting panel
  let y = 124;
  const msgLines = wrap(d.greeting.message, CW - 34, 10.5);
  const gh = 22 + 18 + msgLines.length * 15 + 12;
  p.rect(L, y, CW, gh, PANEL); p.rect(L, y, 5, gh, GOLD);
  p.text(d.greeting.headline, L + 20, y + 26, 15, 'F2', INK);
  msgLines.forEach((ln, i) => p.text(ln, L + 20, y + 48 + i * 15, 10.5, 'F3', INK));
  y += gh + 22;

  // billed to / payment
  p.text('BILLED TO', L, y, 8.5, 'F2', MUTED); p.text('PAYMENT', 330, y, 8.5, 'F2', MUTED);
  p.text(fit(d.member.name || d.member.id, 270, 13, 'F2'), L, y + 18, 13, 'F2', INK);
  const info: string[] = [`Warrior ID: ${d.member.id}`]; if (d.member.phone) info.push(`Phone: ${d.member.phone}`); if (d.member.email) info.push(`Email: ${d.member.email}`);
  info.forEach((t, i) => p.text(fit(t, 270, 10), L, y + 35 + i * 14, 10, 'F1', INK));
  p.text(`Method: ${d.method || '-'}`, 330, y + 18, 10.5, 'F1', INK);
  const settled = totals.due <= 0;
  p.text(settled ? 'Status: PAID IN FULL' : `Status: BALANCE DUE ${inr(totals.due)}`, 330, y + 35, 10.5, 'F2', settled ? GREEN : RED);
  y += 35 + info.length * 14 + 10;

  // table
  const cItem = L + 8, cPeriod = 205, cAmt = 372, cDisc = 430, cPaid = 492, cDue = R - 6;
  p.rect(L, y, CW, 24, DARK);
  p.text('ITEM', cItem, y + 16, 8.5, 'F2', GOLD); p.text('VALID FROM - TO', cPeriod, y + 16, 8.5, 'F2', GOLD);
  p.text('AMOUNT', cAmt, y + 16, 8.5, 'F2', GOLD, 'r'); p.text('DISC.', cDisc, y + 16, 8.5, 'F2', GOLD, 'r');
  p.text('PAID', cPaid, y + 16, 8.5, 'F2', GOLD, 'r'); p.text('DUE', cDue, y + 16, 8.5, 'F2', GOLD, 'r');
  y += 24;
  for (const l of d.lines.slice(0, 8)) {
    p.text(fit(l.description, 150, 10.5, 'F2'), cItem, y + 17, 10.5, 'F2', INK);
    p.text(l.start || l.end ? `${fmtDate(l.start)} - ${fmtDate(l.end)}` : '-', cPeriod, y + 17, 9.5, 'F1', INK);
    p.text(inr(l.amount), cAmt, y + 17, 9.5, 'F1', INK, 'r'); p.text(inr(l.discount), cDisc, y + 17, 9.5, 'F1', INK, 'r');
    p.text(inr(l.paid), cPaid, y + 17, 9.5, 'F1', INK, 'r'); p.text(inr(l.due), cDue, y + 17, 9.5, 'F1', l.due > 0 ? RED : INK, 'r');
    y += 26; p.line(L, y, R, y, RULE);
  }
  y += 14;

  // totals
  const tx = 330, tr = R - 6;
  const row = (label: string, val: string, bold = false, color: RGB = INK) => { p.text(label, tx, y, 10.5, bold ? 'F2' : 'F1', MUTED); p.text(val, tr, y, bold ? 12 : 10.5, bold ? 'F2' : 'F1', color, 'r'); y += bold ? 0 : 17; };
  row('Total amount', inr(totals.amount)); row('Discount', `- ${inr(totals.discount)}`); row('Amount paid', inr(totals.paid), false, GREEN);
  p.line(tx, y - 6, R, y - 6, RULE); y += 8; row(settled ? 'Balance due' : 'Balance due', inr(totals.due), true, settled ? GREEN : RED);
  y += 28;

  // login / membership box
  if (d.kind === 'registration') {
    const noteLines = wrap('Keep your passcode private. Log in to see your gate pass, membership status, workouts and more. Ask reception any time if you need it reset.', CW - 40, 9);
    const bh = 34 + (d.passcode ? 22 : 0) + 22 + 22 + noteLines.length * 12 + 12;
    p.rect(L, y, CW, bh, DARK); p.rect(L, y, 5, bh, CYAN);
    let by = y + 24; p.text('YOUR LOGIN DETAILS', L + 20, by, 10, 'F2', GOLD); by += 24;
    p.text('Warrior ID', L + 20, by, 10, 'F1', WHITE); p.text(d.member.id, L + 130, by, 13, 'F2', WHITE); by += 22;
    if (d.passcode) { p.text('Passcode', L + 20, by, 10, 'F1', WHITE); p.text(d.passcode, L + 130, by, 13, 'F2', GOLD); by += 22; }
    p.text('Website', L + 20, by, 10, 'F1', WHITE); p.text(fit(d.loginUrl, CW - 150, 11, 'F2'), L + 130, by, 11, 'F2', [0.45, 0.9, 0.9]); by += 20;
    noteLines.forEach((ln, i) => p.text(ln, L + 20, by + i * 12, 9, 'F3', [0.75, 0.78, 0.82]));
    y += bh + 20;
  } else {
    const first = d.lines[0]; const bh = 86;
    p.rect(L, y, CW, bh, DARK); p.rect(L, y, 5, bh, CYAN);
    p.text('YOUR MEMBERSHIP IS ACTIVE', L + 20, y + 24, 10, 'F2', GOLD);
    p.text(fit(first?.description || 'Membership', CW - 60, 13, 'F2'), L + 20, y + 46, 13, 'F2', WHITE);
    p.text(`Valid until ${fmtDate(first?.end)}`, L + 20, y + 64, 10.5, 'F1', WHITE);
    p.text(fit(`Track it any time: ${d.loginUrl}`, CW - 60, 9.5, 'F1'), L + 20, y + 79, 9.5, 'F1', [0.45, 0.9, 0.9]);
    y += bh + 20;
  }

  // closing line + footer
  p.text(CLOSING_LINES[(d.invoiceNo.length + d.member.id.length) % CLOSING_LINES.length], PW / 2, Math.max(y + 6, 700), 12, 'F2', INK, 'c');
  p.line(L, 770, R, 770, RULE);
  p.text(gym, L, 788, 10, 'F2', INK);
  const contact = [d.gym.address, d.gym.phone ? `Phone / WhatsApp: ${d.gym.phone}` : ''].filter(Boolean).join('   |   ');
  if (contact) p.text(fit(contact, CW, 9), L, 802, 9, 'F1', MUTED);
  p.text('This is a computer-generated invoice and does not need a signature.', L, 818, 8.5, 'F3', MUTED);

  return assemblePdf(p.ops.join('\n'), `${gym} ${d.invoiceNo}`);
}

// ---------------------------------------------------------------- the email
export function buildInvoiceEmail(d: InvoiceData): { subject: string; text: string; html: string } {
  const gym = d.gym.name || 'Bhajrang Fitness';
  const first = (d.member.name || '').trim().split(/\s+/)[0] || 'Warrior';
  const total = d.lines.reduce((a, l) => ({ amount: a.amount + l.amount - l.discount, paid: a.paid + l.paid, due: a.due + l.due }), { amount: 0, paid: 0, due: 0 });
  const main = d.lines[0];
  const reg = d.kind === 'registration';
  const subject = reg ? `Welcome to ${gym}, ${first}! Your invoice and login details` : `${gym}: membership renewed, invoice ${d.invoiceNo}`;

  const t: string[] = [d.greeting.headline, '', d.greeting.message, '', reg ? 'Your registration invoice is attached as a PDF.' : 'Your renewal invoice is attached as a PDF.', ''];
  if (main) t.push(`Package: ${main.description}`, `Valid: ${fmtDate(main.start)} to ${fmtDate(main.end)}`);
  t.push(`Invoice: ${d.invoiceNo} (${fmtDate(d.date)})`, `Paid: ${inr(total.paid)}${total.due > 0 ? `   Balance due: ${inr(total.due)}` : ''}`, '');
  if (reg) t.push('YOUR LOGIN DETAILS', `Warrior ID: ${d.member.id}`, ...(d.passcode ? [`Passcode: ${d.passcode}`] : []), `Website: ${d.loginUrl}`, '', 'Please keep your passcode private.', '');
  else t.push(`Track your membership: ${d.loginUrl}`, `Your Warrior ID: ${d.member.id}`, '');
  t.push('See you at the gym!', `Team ${gym}`); if (d.gym.phone) t.push(`WhatsApp / call: ${d.gym.phone}`);

  const row = (k: string, v: string) => `<tr><td style="padding:4px 12px 4px 0;color:#9aa7b8">${escHtml(k)}</td><td style="padding:4px 0;font-weight:bold;color:#ffffff">${escHtml(v)}</td></tr>`;
  const login = reg
    ? `<div style="background:#0b1019;border-left:4px solid #36d8d3;border-radius:8px;padding:16px;margin:18px 0"><div style="color:#edbd33;font-weight:bold;letter-spacing:1px;font-size:12px;margin-bottom:8px">YOUR LOGIN DETAILS</div><table style="font-size:15px">${row('Warrior ID', d.member.id)}${d.passcode ? row('Passcode', d.passcode) : ''}<tr><td style="padding:4px 12px 4px 0;color:#9aa7b8">Website</td><td style="padding:4px 0"><a href="${escHtml(d.loginUrl)}" style="color:#6fe6e6;font-weight:bold">${escHtml(d.loginUrl)}</a></td></tr></table><div style="color:#9aa7b8;font-size:12px;margin-top:8px">Please keep your passcode private.</div></div>`
    : `<p style="margin:18px 0">Track your membership any time: <a href="${escHtml(d.loginUrl)}" style="color:#118a8a;font-weight:bold">${escHtml(d.loginUrl)}</a><br>Your Warrior ID: <b>${escHtml(d.member.id)}</b></p>`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;color:#1c2330">
<div style="background:#0b1019;padding:20px 24px;border-bottom:4px solid #edbd33;border-radius:8px 8px 0 0"><span style="color:#edbd33;font-size:20px;font-weight:bold">${escHtml(gym.toUpperCase())}</span></div>
<div style="padding:22px 24px;border:1px solid #e3e7ec;border-top:0;border-radius:0 0 8px 8px">
<h2 style="margin:0 0 10px;font-size:20px">${escHtml(d.greeting.headline)}</h2>
<p style="line-height:1.6;margin:0 0 14px;font-style:italic">${escHtml(d.greeting.message)}</p>
<p style="margin:0 0 6px">${reg ? 'Your registration invoice is attached as a PDF.' : 'Your renewal invoice is attached as a PDF.'}</p>
<table style="font-size:14px;margin:8px 0">${main ? `<tr><td style="color:#6b7480;padding:3px 12px 3px 0">Package</td><td><b>${escHtml(main.description)}</b></td></tr><tr><td style="color:#6b7480;padding:3px 12px 3px 0">Valid</td><td><b>${fmtDate(main.start)} to ${fmtDate(main.end)}</b></td></tr>` : ''}<tr><td style="color:#6b7480;padding:3px 12px 3px 0">Invoice</td><td><b>${escHtml(d.invoiceNo)}</b> (${fmtDate(d.date)})</td></tr><tr><td style="color:#6b7480;padding:3px 12px 3px 0">Paid</td><td><b>${escHtml(inr(total.paid))}</b>${total.due > 0 ? ` &nbsp; Balance due: <b style="color:#c0392b">${escHtml(inr(total.due))}</b>` : ''}</td></tr></table>
${login}
<p style="margin:16px 0 0">See you at the gym!<br><b>Team ${escHtml(gym)}</b>${d.gym.phone ? `<br><span style="color:#6b7480">WhatsApp / call: ${escHtml(d.gym.phone)}</span>` : ''}</p>
</div></div>`;
  return { subject, text: t.join('\n'), html };
}

/** "INV-000123" from the billing row id. */
export const invoiceNumber = (billingId: number | string) => `INV-${String(billingId).replace(/\D/g, '').padStart(6, '0')}`;

/** Base64 for the email attachment (chunked so large arrays do not overflow the call stack). */
export function toBase64(bytes: Uint8Array): string {
  let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
