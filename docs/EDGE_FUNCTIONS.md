# Edge functions

Deploy one with `supabase functions deploy <name>` (the settings in `supabase/config.toml` are applied).

| Function | What it does | Login token needed? |
|---|---|---|
| `send-invoice` | Invoice PDF email with greeting (new member and renewal) | Yes (admin passcode checked inside) |
| `send-email` | Sends an email (Gmail first, Resend as backup) | Yes (admin passcode checked inside) |
| `api-connections` | The API & Connections screen: save, test and delete keys | Yes (owner only) |
| `ai-coach`, `agent-hub`, `ad-studio` | AI coach, agent hub, Ad Studio (Gemini) | Yes |
| `send-whatsapp`, `send-push`, `notify-telegram` | WhatsApp, push and Telegram messages | Yes |
| `nightly-agent`, `money-agent` | Nightly and money agents (cron or owner) | No (cron secret or owner passcode) |
| `attendance-agent` | Expiry and inactivity reminders (drafts for approval) | No (cron secret or owner passcode) |
| `receptionist-agent` | Morning briefing, closing report, WhatsApp front desk | No (cron secret, owner passcode or Meta signature) |
| `social-agent`, `social-followups`, `social-reply` | Social media agent (not deployed yet, see SOCIAL_AGENT.md) | No (Meta signature) |

`attendance-agent`, `receptionist-agent` and `ad-studio` were added to the repo as a backup of what is live on Supabase.
