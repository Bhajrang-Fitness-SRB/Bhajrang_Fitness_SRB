import { supabase } from '../lib/supabase';

export type FieldInfo = { name: string; label: string; secret: boolean; optional: boolean; hint: string | null; saved: boolean; value: string | null };
export type ServiceInfo = {
  id: string; label: string; purpose: string; signup: string | null; complete: boolean; fields: FieldInfo[];
  status: { ok: boolean; warn: string | null; message: string; checked_at: string } | null;
};
export type TestReply = { ok: boolean; saved?: boolean; warn?: string | null; message?: string; error?: string };

async function call<T>(passcode: string, action: string, body: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke('api-connections', { body: { passcode, action, ...body } });
  if (error) {
    try { const j = await (error as { context?: { json?: () => Promise<T> } }).context?.json?.(); if (j) return j; } catch { /* fall through */ }
    return { ok: false, error: 'Could not reach the connections server.' } as T;
  }
  return data as T;
}

export const connections = {
  status: (p: string) => call<{ ok: boolean; services?: ServiceInfo[]; error?: string }>(p, 'status'),
  test: (p: string, service: string, values: Record<string, string>) => call<TestReply>(p, 'test', { service, values }),
  testAll: (p: string) => call<{ ok: boolean; error?: string }>(p, 'test_all'),
  remove: (p: string, service: string) => call<{ ok: boolean; error?: string }>(p, 'remove', { service }),
};
