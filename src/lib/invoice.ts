import { supabase } from './supabase';

export type InvoiceResult = {
  ok: boolean; emailed?: boolean; to?: string; reason?: string;
  invoice_no?: string; filename?: string; pdf_base64?: string; detail?: string; via?: string;
};

type Args = {
  passcode: string; kind: 'registration' | 'renewal'; memberId: string;
  billingId?: number | null; memberPasscode?: string; email?: string;
};

/** Builds the invoice PDF on the server and emails it to the member (with a motivational greeting). Never throws. */
export async function sendInvoice(a: Args): Promise<InvoiceResult> {
  try {
    const { data, error } = await supabase.functions.invoke('send-invoice', { body: {
      passcode: a.passcode, kind: a.kind, member_id: a.memberId, billing_id: a.billingId ?? undefined,
      member_passcode: a.memberPasscode, email: a.email || undefined, site_url: window.location.origin,
    } });
    if (error || !data) return { ok: false, reason: error?.message || 'No answer from the invoice service.' };
    return data as InvoiceResult;
  } catch (e) { return { ok: false, reason: String(e) }; }
}

/** One short line the desk can show after sending. */
export function invoiceStatus(r: InvoiceResult, who = 'the member'): string {
  if (r.ok && r.emailed) return `Invoice ${r.invoice_no || ''} emailed to ${r.to || who}.`.replace('  ', ' ');
  if (r.ok && r.reason === 'no_email') return `No email on file for ${who}. Add one, or download the invoice PDF and share it on WhatsApp.`;
  if (r.ok && r.reason === 'email_not_configured') return 'Email is not set up yet. Save your Gmail login (free) or a Resend key in API & Connections. You can still download the PDF.';
  if (r.ok && r.reason === 'email_failed') return `The email could not be sent${r.detail ? `: ${r.detail}` : ''}. You can still download the invoice PDF.`;
  return `Invoice not sent: ${r.reason || 'unknown error'}.`;
}

/** Saves the PDF from a send-invoice answer to the device. */
export function downloadInvoicePdf(r: InvoiceResult) {
  if (!r.pdf_base64) return;
  const bin = atob(r.pdf_base64); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const a = document.createElement('a'); a.href = url; a.download = r.filename || 'invoice.pdf';
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
}
