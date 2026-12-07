-- API & Connections: one place for every key. Keys live encrypted in the Vault under cfg_<NAME> (or the existing hub_* names).

-- 1) Record of what was applied live on 23 Nov 2026: which Vault names the app may store.
create or replace function public.hub_secret_allowed(p_name text)
returns boolean language sql immutable set search_path = public, pg_temp as $$
  select p_name in ('hub_github_token','hub_meta_page_token','hub_meta_page_id','hub_meta_ig_user_id','hub_astro_engine_url','hub_astro_engine_key')
      or p_name ~ '^hub_provider_[0-9a-f-]{36}$'
      or p_name ~ '^cfg_[A-Z][A-Z0-9_]{1,50}$';
$$;

-- 2) Last test result per service. Never holds a key.
create table if not exists public.api_connection_status (
  service    text primary key,
  ok         boolean not null,
  warn       text,
  message    text not null default '',
  checked_at timestamptz not null default now()
);
alter table public.api_connection_status enable row level security;
revoke all on public.api_connection_status from anon, authenticated;

-- 3) Edge functions (service role) may store and delete keys.
grant execute on function public.hub_put_secret(text, text) to service_role;

-- 4) The AI Pool uses the ONE central Groq / Gemini key, so there are no per-slot copies of the same key.
create or replace function public.hub_get_secret(p_name text)
returns text language plpgsql security definer set search_path = public, vault as $$
declare v_name text := p_name; v_preset text;
begin
  if not public.hub_secret_allowed(p_name) then return null; end if;
  if p_name ~ '^hub_provider_[0-9a-f-]{36}$' then
    select preset into v_preset from public.agent_hub_providers where id = substring(p_name from 14)::uuid;
    v_name := case v_preset when 'groq' then 'cfg_GROQ_API_KEY' when 'gemini' then 'cfg_GEMINI_API_KEY' else p_name end;
  end if;
  return (select decrypted_secret from vault.decrypted_secrets where name = v_name limit 1);
end;
$$;
revoke all on function public.hub_get_secret(text) from public, anon, authenticated;
grant execute on function public.hub_get_secret(text) to service_role;

create or replace function public.admin_hub_overview(p_passcode text)
returns jsonb language plpgsql security definer set search_path = public, vault as $$
declare r jsonb;
begin
  perform public.hub_assert_owner(p_passcode);
  select jsonb_build_object(
    'providers', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'slot_name', p.slot_name, 'preset', p.preset, 'kind', p.kind, 'base_url', p.base_url,
        'models', p.models, 'model_filter', p.model_filter, 'priority', p.priority, 'enabled', p.enabled,
        'status', case when p.status = 'cooldown' and (p.cooldown_until is null or p.cooldown_until <= now()) then 'ok' else p.status end,
        'cooldown_until', p.cooldown_until, 'last_error', p.last_error, 'last_used_at', p.last_used_at,
        'daily_limit', p.daily_limit,
        'req_today', case when p.usage_day = current_date then p.req_today else 0 end,
        'tokens_today', case when p.usage_day = current_date then p.tokens_today else 0 end,
        'total_requests', p.total_requests, 'total_failures', p.total_failures,
        'has_key', exists (select 1 from vault.secrets s where s.name = case p.preset when 'groq' then 'cfg_GROQ_API_KEY' when 'gemini' then 'cfg_GEMINI_API_KEY' else 'hub_provider_' || p.id::text end)
      ) order by p.priority, p.created_at) from public.agent_hub_providers p), '[]'::jsonb),
    'agents', coalesce((select jsonb_agg(to_jsonb(a) order by a.sort_order, a.name) from public.agent_hub_agents a), '[]'::jsonb),
    'proposals', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
        select id, agent_key, kind, title, summary, payload, risk, status, test_result, result, note, created_at, decided_at, applied_at
        from public.agent_hub_proposals order by created_at desc limit 80) x), '[]'::jsonb),
    'conversations', coalesce((select jsonb_agg(to_jsonb(c) order by c.updated_at desc) from (
        select id, agent_key, title, updated_at from public.agent_hub_conversations order by updated_at desc limit 40) c), '[]'::jsonb),
    'settings', coalesce((select jsonb_object_agg(key, value) from public.agent_hub_settings), '{}'::jsonb),
    'secrets', jsonb_build_object(
      'hub_github_token', exists (select 1 from vault.secrets where name = 'hub_github_token'),
      'hub_meta_page_token', exists (select 1 from vault.secrets where name = 'hub_meta_page_token'),
      'hub_meta_page_id', exists (select 1 from vault.secrets where name = 'hub_meta_page_id'),
      'hub_meta_ig_user_id', exists (select 1 from vault.secrets where name = 'hub_meta_ig_user_id'))
  ) into r;
  return r;
end;
$$;

create or replace function public.admin_hub_save_provider(p_passcode text, p_provider jsonb, p_api_key text default null)
returns uuid language plpgsql security definer set search_path = public, vault as $$
declare v_id uuid; v_kind text; v_models text[];
begin
  perform public.hub_assert_owner(p_passcode);
  v_kind := case when p_provider->>'kind' = 'gemini' then 'gemini' else 'openai' end;
  v_models := coalesce((select array_agg(trim(m)) from jsonb_array_elements_text(coalesce(p_provider->'models','[]'::jsonb)) m where trim(m) <> ''), '{}');
  if coalesce(trim(p_provider->>'slot_name'),'') = '' then raise exception 'Give this AI a name.'; end if;
  if v_kind = 'openai' and coalesce(trim(p_provider->>'base_url'),'') !~ '^https://' then raise exception 'Base URL must start with https://'; end if;
  if coalesce(p_provider->>'model_filter','') <> '' then
    begin perform '' ~ (p_provider->>'model_filter'); exception when others then raise exception 'Model filter is not a valid regex.'; end;
  end if;
  if coalesce(trim(p_api_key),'') <> '' and coalesce(p_provider->>'preset','') in ('groq','gemini') then
    raise exception 'Groq and Gemini keys are saved in API & Connections, not here.';
  end if;
  v_id := nullif(p_provider->>'id','')::uuid;
  if v_id is null or not exists (select 1 from public.agent_hub_providers where id = v_id) then
    insert into public.agent_hub_providers (slot_name, preset, kind, base_url, models, model_filter, priority, enabled, daily_limit)
    values (left(trim(p_provider->>'slot_name'),60), left(coalesce(p_provider->>'preset','custom'),30), v_kind,
            left(trim(coalesce(p_provider->>'base_url','')),300), v_models, nullif(p_provider->>'model_filter',''),
            coalesce((p_provider->>'priority')::int, 100), coalesce((p_provider->>'enabled')::boolean, true),
            nullif(p_provider->>'daily_limit','')::int)
    returning id into v_id;
  else
    update public.agent_hub_providers set
      slot_name = left(trim(p_provider->>'slot_name'),60), kind = v_kind,
      base_url = left(trim(coalesce(p_provider->>'base_url','')),300), models = v_models,
      model_filter = nullif(p_provider->>'model_filter',''), priority = coalesce((p_provider->>'priority')::int, priority),
      enabled = coalesce((p_provider->>'enabled')::boolean, enabled), daily_limit = nullif(p_provider->>'daily_limit','')::int,
      models_cache = '{}', models_cache_at = null,
      status = case when coalesce(trim(p_api_key),'') <> '' or (coalesce((p_provider->>'enabled')::boolean, enabled) and not enabled) then 'unknown' else status end,
      cooldown_until = case when coalesce(trim(p_api_key),'') <> '' then null else cooldown_until end
    where id = v_id;
  end if;
  if coalesce(trim(p_api_key),'') <> '' then perform public.hub_put_secret('hub_provider_' || v_id::text, p_api_key); end if;
  insert into public.agent_hub_activity (actor, event, detail) values ('owner', 'provider_saved', jsonb_build_object('id', v_id, 'name', p_provider->>'slot_name'));
  return v_id;
end;
$$;
