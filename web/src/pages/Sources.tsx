import { useState } from 'react';
import { Play, Plus, ShieldCheck } from 'lucide-react';
import { api, useApi } from '../api';
import { useAuth } from '../auth';
import { DynamicFields } from '../components/Fields';
import { Card, ConfirmButton, ErrorBox, Field, Loading, Modal, StatusBadge, Tag, useToast } from '../components/ui';
import { num, pretty, timeAgo } from '../format';

export default function Sources() {
  const { data, error, loading, reload } = useApi<any>('/sources');
  const conns = useApi<any>('/sources/connectors');
  const { can } = useAuth();
  const toast = useToast();
  const [type, setType] = useState('');
  const [editing, setEditing] = useState<any | 'new' | null>(null);
  const [runs, setRuns] = useState<any | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const items: any[] = (data?.items ?? []).filter((s: any) => !type || s.type === type);

  async function run(s: any) {
    setRunning(s.id);
    try {
      const r = await api(`/sources/${s.id}/run`, { method: 'POST' });
      toast.push({ title: `${s.name}: ${r.status}`, body: r.status === 'ok' ? `${r.fetched} fetched, ${r.created} new, ${r.alerts} alert(s)` : r.error, kind: r.status === 'ok' ? 'ok' : 'crit' });
      reload();
    } catch (e: any) {
      toast.push({ title: 'Run failed', body: e.message, kind: 'crit' });
    } finally {
      setRunning(null);
    }
  }
  async function toggle(s: any) {
    await api(`/sources/${s.id}`, { method: 'PATCH', body: { enabled: !s.enabled } });
    reload();
  }

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Sources &amp; collectors</h1><p>Everything Umbra monitors. Each source is polled by a pluggable connector; only lawful, authorised collection methods are included.</p></div>
        {can('admin') && <button className="btn primary" onClick={() => setEditing('new')}><Plus size={15} /> Add source</button>}
      </div>
      <div className="grid g4">
        {(conns.data?.items ?? []).slice(0, 4).map((c: any) => (
          <div key={c.id} className="card card-pad"><div className="row"><ShieldCheck size={15} color="#3ecf9a" /><b>{c.label}</b></div><div className="muted small" style={{ marginTop: 6 }}>{c.description}</div></div>
        ))}
      </div>
      <div className="chips">
        <button className={`chip ${type === '' ? 'on' : ''}`} onClick={() => setType('')}>All ({data?.items.length ?? 0})</button>
        {(data?.byType ?? []).map((t: any) => <button key={t.type} className={`chip ${type === t.type ? 'on' : ''}`} onClick={() => setType(t.type)}>{pretty(t.type)} ({t.n})</button>)}
      </div>
      <ErrorBox error={error} />
      <Card pad={false}>
        {loading && !data ? <Loading /> : (
          <div className="table-wrap"><table className="tbl">
            <thead><tr><th>Source</th><th>Type</th><th>Connector</th><th>Items</th><th>Alerts</th><th>Last run</th><th>Health</th><th>On</th><th /></tr></thead>
            <tbody>{items.map((s) => (
              <tr key={s.id} style={{ opacity: s.enabled ? 1 : 0.6 }}>
                <td><div className="title">{s.name}</div><div className="sub">{s.onion ? 'onion · ' : ''}{s.description?.slice(0, 80) ?? s.url}</div></td>
                <td><Tag>{pretty(s.type)}</Tag></td>
                <td className="muted">{pretty(s.connector)} {s.synthetic ? <Tag synthetic>synthetic</Tag> : null}</td>
                <td>{num(s.item_count)}</td><td>{s.alert_count || <span className="faint">0</span>}</td>
                <td className="muted">{s.last_run_at ? timeAgo(s.last_run_at) : 'never'}</td>
                <td>{s.last_status ? <StatusBadge status={s.last_status === 'ok' ? 'ok' : 'failed'} /> : <span className="faint">-</span>}{s.last_error && <div className="faint small" title={s.last_error} style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.last_error}</div>}</td>
                <td><label className="switch"><input type="checkbox" checked={s.enabled} disabled={!can('admin')} onChange={() => toggle(s)} aria-label={`Enable ${s.name}`} /><span /></label></td>
                <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                  {can('analyst') && <button className="btn ghost sm" disabled={running === s.id} onClick={() => run(s)}><Play size={13} /> {running === s.id ? 'Running' : 'Run'}</button>}
                  <button className="btn ghost sm" onClick={async () => setRuns({ source: s, items: (await api(`/sources/${s.id}/runs`)).items })}>History</button>
                  {can('admin') && <button className="btn ghost sm" onClick={() => setEditing(s)}>Edit</button>}
                </td>
              </tr>))}</tbody></table></div>
        )}
      </Card>
      {editing && <SourceModal source={editing === 'new' ? null : editing} connectors={conns.data?.items ?? []} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {runs && (
        <Modal title={`Run history - ${runs.source.name}`} onClose={() => setRuns(null)} width={700}>
          {runs.items.length === 0 ? <div className="muted">No runs yet.</div> : <table className="tbl"><thead><tr><th>Started</th><th>Status</th><th>Fetched</th><th>New</th><th>Alerts</th><th>Duration</th></tr></thead>
            <tbody>{runs.items.map((r: any) => <tr key={r.id}><td>{timeAgo(r.started_at)}</td><td><StatusBadge status={r.status === 'ok' ? 'ok' : 'failed'} />{r.error && <div className="faint small">{r.error}</div>}</td><td>{r.fetched}</td><td>{r.created}</td><td>{r.alerts}</td><td>{r.finished_at ? `${((Date.parse(r.finished_at) - Date.parse(r.started_at)) / 1000).toFixed(1)}s` : '-'}</td></tr>)}</tbody></table>}
        </Modal>
      )}
    </div>
  );
}

const SOURCE_TYPES = ['forum', 'marketplace', 'stealer_market', 'telegram', 'discord', 'irc', 'paste', 'ransomware_leak', 'news', 'breach_db', 'ingest', 'other'];

function SourceModal({ source, connectors, onClose, onSaved }: { source: any | null; connectors: any[]; onClose: () => void; onSaved: () => void }) {
  const [connector, setConnector] = useState(source?.connector ?? 'ransomware_live');
  const def = connectors.find((c) => c.id === connector);
  const [name, setName] = useState(source?.name ?? '');
  const [type, setType] = useState(source?.type ?? 'ransomware_leak');
  const [url, setUrl] = useState(source?.url ?? '');
  const [interval, setIntervalM] = useState(source?.interval_minutes ?? 60);
  const [description, setDescription] = useState(source?.description ?? '');
  const [onion, setOnion] = useState(!!source?.onion);
  const [cfg, setCfg] = useState<Record<string, any>>(source?.config ?? {});
  const [err, setErr] = useState('');
  function pick(id: string) {
    setConnector(id);
    const c = connectors.find((x) => x.id === id);
    if (c) { setCfg({ ...c.defaults }); if (c.sourceTypes[0]) setType(c.sourceTypes[0]); }
  }
  async function save() {
    setErr('');
    const body = { name, type, connector, url: url || null, onion, interval_minutes: Number(interval), description: description || null, config: cfg };
    try {
      if (source) await api(`/sources/${source.id}`, { method: 'PATCH', body });
      else await api('/sources', { method: 'POST', body: { ...body, enabled: false } });
      onSaved();
    } catch (e: any) {
      setErr(e.message);
    }
  }
  return (
    <Modal title={source ? `Edit ${source.name}` : 'Add source'} onClose={onClose} width={680} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save} disabled={!name}>Save</button></>}>
      {def && <div className="note small" style={{ marginBottom: 14 }}><b style={{ color: 'var(--text)' }}>{def.label}</b>: {def.description}<br /><span className="faint">Lawful use: {def.lawful}</span></div>}
      <div className="form-grid">
        <Field label="Connector"><select value={connector} onChange={(e) => pick(e.target.value)} disabled={!!source}>{connectors.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></Field>
        <Field label="Source type"><select value={type} onChange={(e) => setType(e.target.value)}>{SOURCE_TYPES.map((t) => <option key={t} value={t}>{pretty(t)}</option>)}</select></Field>
        <Field label="Name" full><input type="text" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="URL / endpoint" full><input type="text" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" /></Field>
        <Field label="Poll interval (minutes)"><input type="number" min={1} value={interval} onChange={(e) => setIntervalM(e.target.value)} /></Field>
        <label className="row small"><input type="checkbox" checked={onion} onChange={(e) => setOnion(e.target.checked)} /> Onion service (Tor)</label>
        <DynamicFields fields={def?.fields ?? []} values={cfg} onChange={setCfg} />
        <Field label="Description" full><textarea value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      </div>
      {err && <div className="err" style={{ marginTop: 12 }}>{err}</div>}
      {source && !source.synthetic && <div style={{ marginTop: 12 }}><ConfirmButton onConfirm={async () => { try { await api(`/sources/${source.id}`, { method: 'DELETE' }); onSaved(); } catch (e: any) { setErr(e.message); } }}>Delete source</ConfirmButton></div>}
    </Modal>
  );
}
