import test from 'node:test';
import assert from 'node:assert/strict';
import { GREETING_COUNT, buildInvoiceEmail, buildInvoicePdf, fmtDate, inr, invoiceNumber, pdfSafe, pickGreeting, textWidth, toBase64, type InvoiceData } from '../../supabase/functions/_shared/invoice.ts';

const base = (over: Partial<InvoiceData> = {}): InvoiceData => ({
  kind: 'registration', invoiceNo: invoiceNumber(123), date: '2026-12-17',
  gym: { name: 'Bhajrang Fitness', phone: '9609255293', address: 'Krishnanagar, West Bengal' },
  member: { id: 'SRB92900012', name: 'Rahul Das', phone: '9876543210', email: 'rahul@example.com' },
  lines: [{ description: 'Quarterly Membership', start: '2026-12-17', end: '2027-03-17', amount: 4500, discount: 500, paid: 4000, due: 0 }],
  method: 'UPI', passcode: '4821', loginUrl: 'https://gym.example.com/warrior',
  greeting: pickGreeting('registration', 'Rahul Das', 'Bhajrang Fitness', 123), ...over,
});
const text = (b: Uint8Array) => new TextDecoder('latin1').decode(b);

test('PDF is well formed: header, trailer and every xref offset points at its object', () => {
  const s = text(buildInvoicePdf(base()));
  assert.ok(s.startsWith('%PDF-1.4')); assert.ok(s.trimEnd().endsWith('%%EOF'));
  const start = Number(/startxref\n(\d+)/.exec(s)![1]);
  assert.equal(s.slice(start, start + 4), 'xref');
  const entries = [...s.slice(start).matchAll(/(\d{10}) 00000 n /g)].map(m => Number(m[1]));
  assert.equal(entries.length, 8);
  entries.forEach((off, i) => assert.match(s.slice(off, off + 12), new RegExp(`^${i + 1} 0 obj`)));
  const len = Number(/\/Length (\d+)/.exec(s)![1]); const from = s.indexOf('stream\n') + 7;
  assert.equal(s.slice(from, from + len).length, len); assert.ok(s.slice(from + len).startsWith('\nendstream'));
});

test('registration invoice carries ID, passcode, website link, greeting and amounts', () => {
  const s = text(buildInvoicePdf(base()));
  for (const t of ['SRB92900012', '(4821)', 'https://gym.example.com/warrior', 'Rahul Das', 'INV-000123', 'Quarterly Membership', 'Rs. 4,500', 'PAID IN FULL', '17/03/2027', 'YOUR LOGIN DETAILS']) assert.ok(s.includes(t), `missing ${t}`);
  assert.ok(s.includes(pickGreeting('registration', 'Rahul Das', 'Bhajrang Fitness', 123).headline.replace(/[()]/g, '\\$&')));
});

test('renewal invoice has no passcode and shows the new validity', () => {
  const d = base({ kind: 'renewal', passcode: '4821', greeting: pickGreeting('renewal', 'Rahul Das', 'Bhajrang Fitness', 9) });
  const s = text(buildInvoicePdf({ ...d, passcode: undefined })); assert.ok(!s.includes('4821')); assert.ok(!s.includes('YOUR LOGIN DETAILS'));
  assert.ok(s.includes('YOUR MEMBERSHIP IS ACTIVE')); assert.ok(s.includes('Valid until 17/03/2027'));
  const mail = buildInvoiceEmail({ ...d, passcode: undefined });
  assert.ok(!mail.text.includes('Passcode')); assert.ok(!mail.html.includes('Passcode')); assert.match(mail.subject, /renewed/);
});

test('balance due is shown and a PT line is added to the same invoice', () => {
  const d = base({ lines: [base().lines[0], { description: 'Personal Training', start: '2026-12-17', end: '2027-01-17', amount: 2000, discount: 0, paid: 500, due: 1500 }] });
  const s = text(buildInvoicePdf(d)); assert.ok(s.includes('BALANCE DUE Rs. 1,500')); assert.ok(s.includes('Personal Training'));
});

test('email: registration has the login details, link, PDF note and a greeting; html is escaped', () => {
  const d = base({ member: { id: 'SRB92900012', name: '<b>Rahul</b> Das', email: 'r@x.com' }, greeting: pickGreeting('registration', '<b>Rahul</b> Das', 'Bhajrang Fitness', 1) });
  const m = buildInvoiceEmail(d);
  assert.match(m.subject, /Welcome to Bhajrang Fitness/); assert.match(m.text, /Passcode: 4821/); assert.match(m.text, /https:\/\/gym\.example\.com\/warrior/); assert.match(m.text, /attached as a PDF/);
  assert.ok(!m.html.includes('<b>Rahul</b>')); assert.ok(m.html.includes('&lt;b&gt;Rahul&lt;/b&gt;'));
});

test('greetings rotate, fill the name and gym, and renewal differs from registration', () => {
  const seen = new Set(Array.from({ length: GREETING_COUNT.registration }, (_, i) => pickGreeting('registration', 'Anita Roy', 'Bhajrang Fitness', i).headline));
  assert.equal(seen.size, GREETING_COUNT.registration);
  const g = pickGreeting('renewal', 'Anita Roy', 'Bhajrang Fitness', 3); assert.ok(!/[{}]/.test(g.headline + g.message)); assert.ok(g.headline.includes('Anita') || g.message.includes('Bhajrang Fitness'));
  assert.notEqual(pickGreeting('renewal', 'A', 'G', 0).message, pickGreeting('registration', 'A', 'G', 0).message);
  assert.doesNotThrow(() => pickGreeting('renewal', '', '', -5));
});

test('helpers: rupees, dates, invoice numbers, base64, and unsafe characters never break the PDF', () => {
  assert.equal(inr(1234567), 'Rs. 12,34,567'); assert.equal(inr(0), 'Rs. 0'); assert.equal(inr(999), 'Rs. 999');
  assert.equal(fmtDate('2026-12-17'), '17/12/2026'); assert.equal(fmtDate(null), '-'); assert.equal(invoiceNumber(7), 'INV-000007');
  assert.equal(pdfSafe('₹500 “café” राहुल'), 'Rs.500 "cafe" ?????'); 
  assert.ok(textWidth('Hello', 10) > 0); assert.equal(toBase64(new Uint8Array([72, 105])), 'SGk=');
  const s = text(buildInvoicePdf(base({ member: { id: 'SRB1', name: 'राहुल (Rahul) \\ Das', email: '' } })));
  assert.ok(s.startsWith('%PDF') && s.includes('\\(Rahul\\)') && s.includes('\\\\'));
});
