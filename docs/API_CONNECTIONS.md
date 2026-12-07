# API & Connections (owner only)

Villain Vault → **API & Connections** is the one place for every outside key.

* Paste a key and press **Test & save**. A real call is made to the service. The key is saved only if it works; otherwise it is thrown away.
* Saved keys are encrypted in the Supabase Vault and are never shown again (secret boxes stay hidden; only non-secret IDs are visible).
* **Test saved** re-tests what is stored; **Test all saved** checks every service; **Delete** removes a service's keys permanently.
* One slot per service (Gemini, Groq, Claude, WhatsApp, Telegram, Email, Push, GitHub, Facebook/Instagram, Swiss engine), so there are no duplicate keys.

Vault names: `cfg_<ENV_NAME>` (e.g. `cfg_GROQ_API_KEY`) plus `hub_github_token`, `hub_meta_*`, `hub_astro_engine_*`.
Every function reads the central key first and falls back to an old function secret of the same name.
Code: `supabase/functions/api-connections/` (tests: `tests/connections/`). Function secrets set in the Supabase dashboard can't be listed from the app; delete any old ones there.

Staff desk also has **Member Passcodes** (view / reset / resend by WhatsApp).
