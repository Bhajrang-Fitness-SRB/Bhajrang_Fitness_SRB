import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, RefreshCw, Trash2, XCircle } from 'lucide-react';
import { connections, type ServiceInfo } from './api';

type Props = { passcode: string; notify: (m: string) => void };

function Card({ svc, passcode, notify, onChanged }: { svc: ServiceInfo; passcode: string; notify: (m: string) => void; onChanged: () => void }) {
  const [vals, setVals] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const pasted = Object.values(vals).some(v => v.trim());
  const savedAny = svc.fields.some(f => f.saved);

  const run = async (withPaste: boolean) => {
    setBusy(true); setMsg(null);
    const r = await connections.test(passcode, svc.id, withPaste ? vals : {});
    setBusy(false);
    const text = (r.message ?? r.error ?? 'No answer.') + (r.warn ? ` (${r.warn})` : '');
    if (withPaste) {
      setVals({}); // pasted text never stays on screen, saved or not
      setMsg({ ok: !!r.ok, text: r.ok ? `Saved. ${text}` : `Not saved. ${text}` });
    } else setMsg({ ok: !!r.ok, text });
    onChanged();
  };
  const remove = async () => {
    if (!window.confirm(`Delete every saved ${svc.label} key permanently?`)) return;
    setBusy(true); const r = await connections.remove(passcode, svc.id); setBusy(false);
    if (!r.ok) { notify(r.error ?? 'Could not delete.'); return; }
    setMsg(null); notify(`${svc.label} keys deleted.`); onChanged();
  };

  const st = svc.status;
  const badge = !savedAny ? <span className="muted">Empty</span>
    : !svc.complete ? <span style={{ color: 'var(--gold)' }}>Incomplete</span>
    : st ? (st.ok ? <span className="success">● Working</span> : <span style={{ color: 'var(--red)' }}>● Not working</span>)
    : <span className="muted">Saved, not tested</span>;

  return <div className="card" style={{ marginBottom: 14 }}>
    <div className="card-title"><span style={{ color: '#fff', fontSize: 14, fontWeight: 600 }}>{svc.label}</span>{badge}</div>
    <p className="muted" style={{ fontSize: 12, marginTop: 0 }}>{svc.purpose} {svc.signup && <a href={svc.signup} target="_blank" rel="noreferrer" style={{ color: 'var(--cyan)' }}>Get a key <ExternalLink size={11} /></a>}</p>
    <div className="form-grid">
      {svc.fields.map(f => <div className="field" key={f.name}>
        <label>{f.label}{f.optional && ' (optional)'} {f.saved && <span className="success">● saved</span>}</label>
        <input type={f.secret ? 'password' : 'text'} autoComplete="off" spellCheck={false} value={vals[f.name] ?? ''} onChange={e => setVals({ ...vals, [f.name]: e.target.value })}
          placeholder={f.saved ? (f.secret ? '•••••••• hidden — paste to replace' : (f.value ?? 'saved')) : 'paste here'} />
        {f.hint && <span className="muted" style={{ fontSize: 11 }}>{f.hint}</span>}
      </div>)}
    </div>
    <div className="hub-actions">
      <button className="button primary" disabled={busy || !pasted} onClick={() => void run(true)}>{busy ? 'Testing…' : 'Test & save'}</button>
      {savedAny && <button className="button ghost" disabled={busy} onClick={() => void run(false)}><RefreshCw size={13} /> Test saved</button>}
      {savedAny && <button className="button ghost danger" disabled={busy} onClick={() => void remove()}><Trash2 size={13} /> Delete</button>}
    </div>
    {msg && <div className={msg.ok ? 'hub-ok' : 'hub-warn red'} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>{msg.ok ? <CheckCircle2 size={14} /> : <XCircle size={14} />}{msg.text}</div>}
    {!msg && st && <p className="muted" style={{ fontSize: 11, margin: '8px 0 0' }}>Last test {new Date(st.checked_at).toLocaleString()}: {st.message}{st.warn ? ` (${st.warn})` : ''}</p>}
  </div>;
}

export function ApiConnections({ passcode, notify }: Props) {
  const [services, setServices] = useState<ServiceInfo[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const r = await connections.status(passcode);
    if (r.services) { setServices(r.services); setErr(''); } else setErr(r.error ?? 'Could not load.');
  }, [passcode]);
  useEffect(() => { void load(); }, [load]);
  const all = async () => { setBusy(true); await connections.testAll(passcode); await load(); setBusy(false); notify('All saved keys re-tested.'); };

  return <>
    <div className="page-head"><div><p className="eyebrow">Owner only</p><h1 className="title">API &amp; Connections</h1>
      <p className="sub">One place for every outside key. Paste a key and press <b>Test &amp; save</b>: it is saved only if it really works, otherwise it is thrown away. Saved keys are never shown again.</p></div>
      <button className="button ghost" disabled={busy} onClick={() => void all()}><RefreshCw size={14} /> {busy ? 'Testing…' : 'Test all saved'}</button></div>
    {err && <div className="hub-warn red">{err}</div>}
    {!services && !err && <div className="card empty">Loading…</div>}
    {services?.map(s => <Card key={s.id} svc={s} passcode={passcode} notify={notify} onChanged={() => void load()} />)}
  </>;
}
