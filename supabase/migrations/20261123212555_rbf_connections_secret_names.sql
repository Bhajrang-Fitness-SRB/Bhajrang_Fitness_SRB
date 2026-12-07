-- One place for every API key: the Villain Vault "API & Connections" section saves them in the encrypted Vault
-- under the name cfg_<ENV NAME> (for example cfg_GEMINI_API_KEY). Edge functions read them from there first.
create or replace function public.hub_secret_allowed(p_name text)
returns boolean language sql immutable set search_path = public, pg_temp as $$
  select p_name in ('hub_github_token','hub_meta_page_token','hub_meta_page_id','hub_meta_ig_user_id','hub_astro_engine_url','hub_astro_engine_key')
      or p_name ~ '^hub_provider_[0-9a-f-]{36}$'
      or p_name ~ '^cfg_[A-Z][A-Z0-9_]{1,50}$';
$$;
