# Invoice PDF emails

Every new member and every renewal gets an invoice **as a PDF attachment**, with a motivational greeting.

| When | What the member receives |
|---|---|
| New member joins (New Member / Join screen) | Welcome greeting, invoice PDF, **Warrior ID, passcode and the website login link** |
| Online application approved (Approvals screen) | Same as above |
| Membership renewed (Renewals / Billing) | Renewal greeting, invoice PDF, new validity dates and the website link. The passcode is never sent on a renewal. |

The greeting rotates between 8 welcome and 8 renewal messages, so members do not get the same text every time.

## Set up (once)
1. Deploy the function: `supabase functions deploy send-invoice`
2. Email uses the same Resend key as `send-email` (API & Connections screen, or the `RESEND_API_KEY` and `RESEND_FROM_EMAIL` secrets).
3. Optional secrets, shown on the invoice: `GYM_NAME`, `GYM_PHONE`, `GYM_ADDRESS`, `SITE_URL` (public website address; by default the address the desk is opened from is used).

## Good to know
- No email on file? The desk shows a message and a **Download PDF** button, so the PDF can be shared on WhatsApp.
- On the New Member screen there is an optional **Email** box. It is saved to the member if the record has none.
- The PDF is built on the server (`supabase/functions/_shared/invoice.ts`) with built-in fonts, so it needs no extra service. It uses plain English text and "Rs." for rupees.
- Personal-training bills made in the same visit appear on the same invoice.
