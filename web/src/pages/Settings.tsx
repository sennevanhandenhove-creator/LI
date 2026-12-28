import { useState } from 'react';
import { Copy, Plus, Send, Trash2 } from 'lucide-react';
import { api, useApi } from '../api';
import { useAuth } from '../auth';
import { DynamicFields } from '../components/Fields';
import { Card, ConfirmButton, Empty, ErrorBox, Field, Loading, Modal, Pager, StatusBadge, Tabs, Tag, useToast } from '../components/ui';
import { fmtDateTime, pretty, timeAgo } from '../format';

type Tab = 'general' | 'integrations' | 'identity' | 'api' | 'users' | 'audit';

export default function SettingsPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState<Tab>('integrations');
  const tabs: { id: Tab; label: string }[] = [{ id: 'integrations', label: 'Integrations' }, { id: 'general', label: 'General' }, { id: 'identity', label: 'Identity' }];
  if (can('admin')) tabs.push({ id: 'api', label: 'API keys' }, { id: 'users', label: 'Users' }, { id: 'audit', label: 'Audit log' });
  return (
    <div className="page">
      <div className="page-head"><div><h1>Settings</h1><p>Integrations, data-handling policy, identity provider, API access and administration.</p></div></div>
      <Tabs value={tab} onChange={setTab} tabs={tabs} />
      {tab === 'general' && <General />}
      {tab === 'integrations' && <Integrations />}
      {tab === 'identity' && <Identity />}
      {tab === 'api' && <ApiKeys />}
      {tab === 'users' && <UsersTab />}
      {tab === 'audit' && <Audit />}
    </div>
  );
}

function General() {
  const { data, reload } = useApi<any>('/settings');
  const { can } = useAuth();
  const toast = useToast();
  const [draft, setDraft] = useState<any>(null);
  if (!data) return <Loading />;
  const s = draft ?? data.settings;
  const set = (k: string, v: unknown) => setDraft({ ...s, [k]: v });
  async function save() {
    await api('/settings', { method: 'PUT', body: { credential_display: s.credential_display, retention_days: Number(s.retention_days), organization: s.organization, auto_notify: !!s.auto_notify, min_alert_score: Number(s.min_alert_score) } });
    toast.push({ title: 'Settings saved', kind: 'ok' });
    setDraft(null);
    reload();
  }
  return (
    <Card title="General" sub={can('admin') ? undefined : 'Only administrators can change these settings'}>
      <div className="form-grid" style={{ maxWidth: 720 }}>
        <Field label="Organisation name" full><input type="text" value={s.organization} onChange={(e) => set('organization', e.target.value)} disabled={!can('admin')} /></Field>
        <Field label="Credential display" help="Clear text is only ever shown to analysts and admins, and each reveal is audit-logged."><select value={s.credential_display} onChange={(e) => set('credential_display', e.target.value)} disabled={!can('admin')}><option value="masked">Masked (recommended)</option><option value="clear">Clear text for analysts</option></select></Field>
        <Field label="Data retention (days)" help="Indexed items older than this are purged unless they raised an alert."><input type="number" min={7} value={s.retention_days} onChange={(e) => set('retention_days', e.target.value)} disabled={!can('admin')} /></Field>
        <Field label="Minimum alert score" help="Matches scoring below this are discarded."><input type="number" min={0} max={100} value={s.min_alert_score} onChange={(e) => set('min_alert_score', e.target.value)} disabled={!can('admin')} /></Field>
        <label className="row small"><input type="checkbox" checked={!!s.auto_notify} onChange={(e) => set('auto_notify', e.target.checked)} disabled={!can('admin')} /> Automatically notify matching channels when alerts are raised</label>
      </div>
      {can('admin') && <div style={{ marginTop: 16 }}><button className="btn primary" disabled={!draft} onClick={save}>Save changes</button></div>}
    </Card>
  );
}

function Integrations() {
  const { data, error, loading, reload } = useApi<any>('/channels');
  const { can } = useAuth();
  const toast = useToast();
  const [editing, setEditing] = useState<any | 'new' | null>(null);
  const [dpage, setDpage] = useState(1);
  const deliveries = useApi<any>(`/deliveries?page=${dpage}&pageSize=8`);
  const sink = useApi<any>('/demo/sink');
  const types: any[] = data?.types ?? [];

  async function test(c: any) {
    const r = await api(`/channels/${c.id}/test`, { method: 'POST' });
    toast.push({ title: r.ok ? `Test sent to ${c.name}` : `Test failed: ${c.name}`, body: r.message ?? r.error, kind: r.ok ? 'ok' : 'crit' });
    reload();
    deliveries.reload();
    sink.reload();
  }
  async function toggle(c: any) {
    await api(`/channels/${c.id}`, { method: 'PATCH', body: { enabled: !c.enabled } });
    reload();
  }
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="row"><div className="muted">Route alerts, reports and test events to your SOC tooling.</div><span className="sp" />{can('admin') && <button className="btn primary" onClick={() => setEditing('new')}><Plus size={15} /> Add integration</button>}</div>
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : (
        <div className="grid g3">
          {(data?.items ?? []).map((c: any) => (
            <div key={c.id} className="card card-pad col" style={{ gap: 8, opacity: c.enabled ? 1 : 0.65 }}>
              <div className="row"><b>{c.name}</b><span className="sp" /><label className="switch"><input type="checkbox" checked={c.enabled} disabled={!can('admin')} onChange={() => toggle(c)} aria-label={`Enable ${c.name}`} /><span /></label></div>
              <div className="row wrap"><Tag>{types.find((t) => t.type === c.type)?.label ?? c.type}</Tag><span className="muted small">min severity {c.min_severity}</span></div>
              <div className="small muted">{c.stats?.ok ?? 0} delivered · {c.stats?.failed ?? 0} failed{c.stats?.last ? ` · last ${timeAgo(c.stats.last)}` : ''}</div>
              {can('admin') && <div className="row"><button className="btn sm" onClick={() => test(c)}><Send size={13} /> Send test</button><button className="btn ghost sm" onClick={() => setEditing(c)}>Edit</button></div>}
            </div>
          ))}
          {data?.items.length === 0 && <Card><Empty title="No integrations configured" /></Card>}
        </div>
      )}
      <div className="grid g-main" style={{ alignItems: 'start' }}>
        <Card title="Delivery log" pad={false}>
          {(deliveries.data?.items ?? []).length === 0 ? <Empty title="No deliveries yet" /> : (
            <table className="tbl"><thead><tr><th>Channel</th><th>Event</th><th>Status</th><th>Tries</th><th>When</th></tr></thead>
              <tbody>{deliveries.data.items.map((d: any) => (
                <tr key={d.id}><td>{d.channel_name}</td><td className="muted" style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.title ?? pretty(d.kind)}</td>
                  <td><StatusBadge status={d.status} />{d.error && <div className="faint small" title={d.error}>{d.error.slice(0, 40)}</div>}</td><td>{d.attempts}</td><td className="muted">{timeAgo(d.created_at)}</td>
                  <td>{d.status === 'failed' && can('admin') && <button className="btn ghost sm" onClick={async () => { await api(`/deliveries/${d.id}/retry`, { method: 'POST' }); deliveries.reload(); }}>Retry</button>}</td></tr>))}</tbody></table>
          )}
          {deliveries.data && <Pager page={deliveries.data.page} pageSize={deliveries.data.pageSize} total={deliveries.data.total} onPage={setDpage} />}
        </Card>
        <Card title="Demo webhook sink" sub="Local endpoint that records payloads from a Webhook integration pointed at /api/v1/demo/sink" actions={<button className="btn ghost sm" onClick={sink.reload}>Refresh</button>}>
          {(sink.data?.items ?? []).length === 0 ? <div className="muted small">Nothing received yet. Add a generic webhook integration with the URL <code>{location.origin}/api/v1/demo/sink</code> and send a test.</div> :
            sink.data.items.slice(0, 3).map((s: any) => (
              <div key={s.id} style={{ marginBottom: 10 }}>
                <div className="faint small">{fmtDateTime(s.at)} · {s.headers['x-umbra-event']}</div>
                <div className="faint small mono" style={{ wordBreak: 'break-all' }}>signature: {s.headers['x-umbra-signature']?.slice(0, 40)}…</div>
                <pre className="quote mono" style={{ margin: '4px 0 0', maxHeight: 100, overflow: 'auto', whiteSpace: 'pre-wrap' }}>{JSON.stringify(s.body, null, 1).slice(0, 500)}</pre>
              </div>))}
        </Card>
      </div>
      {editing && <ChannelModal channel={editing === 'new' ? null : editing} types={types} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    </div>
  );
}

function ChannelModal({ channel, types, onClose, onSaved }: { channel: any | null; types: any[]; onClose: () => void; onSaved: () => void }) {
  const [type, setType] = useState(channel?.type ?? 'slack');
  const [name, setName] = useState(channel?.name ?? '');
  const [minSev, setMinSev] = useState(channel?.min_severity ?? 'high');
  const [cfg, setCfg] = useState<Record<string, any>>(channel?.config ?? {});
  const [err, setErr] = useState('');
  const def = types.find((t) => t.type === type);
  async function save() {
    setErr('');
    try {
      const body = { type, name, min_severity: minSev, config: cfg };
      if (channel) await api(`/channels/${channel.id}`, { method: 'PATCH', body });
      else await api('/channels', { method: 'POST', body });
      onSaved();
    } catch (e: any) {
      setErr(e.message);
    }
  }
  return (
    <Modal title={channel ? `Edit ${channel.name}` : 'Add integration'} onClose={onClose} width={640} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save} disabled={!name}>Save</button></>}>
      {def && <p className="muted" style={{ marginTop: 0 }}>{def.description}</p>}
      <div className="form-grid">
        <Field label="Type"><select value={type} onChange={(e) => { setType(e.target.value); setCfg({}); }} disabled={!!channel}>{types.map((t) => <option key={t.type} value={t.type}>{t.label}</option>)}</select></Field>
        <Field label="Minimum severity"><select value={minSev} onChange={(e) => setMinSev(e.target.value)}>{['critical', 'high', 'medium', 'low', 'info'].map((s) => <option key={s} value={s}>{pretty(s)}</option>)}</select></Field>
        <Field label="Name" full><input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. SOC #dark-web-alerts" /></Field>
        <DynamicFields fields={def?.fields ?? []} values={cfg} onChange={setCfg} />
      </div>
      {err && <div className="err" style={{ marginTop: 12 }}>{err}</div>}
      {channel && <div style={{ marginTop: 12 }}><ConfirmButton onConfirm={async () => { await api(`/channels/${channel.id}`, { method: 'DELETE' }); onSaved(); }}>Delete integration</ConfirmButton></div>}
    </Modal>
  );
}

function Identity() {
  const { data, reload } = useApi<any>('/identity');
  const { can } = useAuth();
  const toast = useToast();
  const [draft, setDraft] = useState<any>(null);
  if (!data) return <Loading />;
  const s = draft ?? data.settings;
  const set = (k: string, v: string) => setDraft({ ...s, [k]: v });
  return (
    <div className="grid g-main" style={{ alignItems: 'start' }}>
      <Card title="Identity provider" sub="Used to verify exposed accounts and revoke sessions or force password resets from an alert">
        <div className="form-grid">
          <Field label="Mode" full help="Mock mode uses the built-in demo directory. Graph mode calls Microsoft Graph with an application registration."><select value={s.mode} onChange={(e) => set('mode', e.target.value)} disabled={!can('admin')}><option value="mock">Demo directory (mock)</option><option value="graph">Microsoft Entra ID (Graph API)</option></select></Field>
          {s.mode === 'graph' && <>
            <Field label="Tenant ID" full><input type="text" value={s.tenantId} onChange={(e) => set('tenantId', e.target.value)} /></Field>
            <Field label="Client ID" full><input type="text" value={s.clientId} onChange={(e) => set('clientId', e.target.value)} /></Field>
            <Field label="Client secret" full><input type="password" value={s.clientSecret} onChange={(e) => set('clientSecret', e.target.value)} autoComplete="off" /></Field>
          </>}
        </div>
        {can('admin') && <button className="btn primary" style={{ marginTop: 14 }} disabled={!draft} onClick={async () => { await api('/identity', { method: 'PUT', body: s }); toast.push({ title: 'Identity settings saved', kind: 'ok' }); setDraft(null); reload(); }}>Save</button>}
      </Card>
      <Card title="Demo directory" sub={`${data.directory.length} accounts`} pad={false}>
        <div className="table-wrap" style={{ maxHeight: 360 }}><table className="tbl"><thead><tr><th>Account</th><th>Title</th><th>Risk</th><th>Sessions</th></tr></thead>
          <tbody>{data.directory.map((u: any) => <tr key={u.email}><td><div className="title">{u.display_name}</div><div className="sub">{u.email}</div></td><td className="muted">{u.job_title}</td><td>{u.risk_level}</td><td>{u.active_sessions}</td></tr>)}</tbody></table></div>
      </Card>
    </div>
  );
}

function ApiKeys() {
  const { data, reload } = useApi<any>('/api-keys');
  const [name, setName] = useState('');
  const [role, setRole] = useState('analyst');
  const [created, setCreated] = useState<string | null>(null);
  const toast = useToast();
  async function create() {
    const r = await api('/api-keys', { method: 'POST', body: { name, role } });
    setCreated(r.key);
    setName('');
    reload();
  }
  return (
    <div className="grid g-main" style={{ alignItems: 'start' }}>
      <Card title="API keys" pad={false}>
        {(data?.items ?? []).length === 0 ? <Empty title="No API keys" /> : (
          <table className="tbl"><thead><tr><th>Name</th><th>Prefix</th><th>Role</th><th>Last used</th><th /></tr></thead>
            <tbody>{data.items.map((k: any) => <tr key={k.id} style={{ opacity: k.revoked ? 0.5 : 1 }}><td>{k.name}</td><td className="mono">{k.prefix}…</td><td><Tag>{k.role}</Tag></td><td className="muted">{k.last_used_at ? timeAgo(k.last_used_at) : 'never'}</td>
              <td style={{ textAlign: 'right' }}>{k.revoked ? <span className="faint small">revoked</span> : <ConfirmButton onConfirm={async () => { await api(`/api-keys/${k.id}`, { method: 'DELETE' }); reload(); }}><Trash2 size={13} /> Revoke</ConfirmButton>}</td></tr>)}</tbody></table>
        )}
      </Card>
      <Card title="Create key" sub="Use with the X-API-Key header or Authorization: Bearer">
        <div className="col" style={{ gap: 10 }}>
          <Field label="Name"><input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. SIEM exporter" /></Field>
          <Field label="Role"><select value={role} onChange={(e) => setRole(e.target.value)}><option value="viewer">Viewer (read-only)</option><option value="analyst">Analyst (read/write, ingest)</option><option value="admin">Admin</option></select></Field>
          <button className="btn primary" onClick={create} disabled={name.length < 2}>Create key</button>
        </div>
        {created && <div className="note" style={{ marginTop: 14 }}><div className="small" style={{ marginBottom: 6 }}>Copy this key now. It will not be shown again.</div><div className="row"><code style={{ wordBreak: 'break-all', flex: 1 }}>{created}</code><button className="btn sm" onClick={() => { void navigator.clipboard.writeText(created); toast.push({ title: 'Copied', kind: 'ok' }); }}><Copy size={13} /></button></div></div>}
        <div className="divider" style={{ margin: '16px 0' }} />
        <div className="small muted">Push intelligence from your own collectors: <code>POST /api/v1/ingest</code> with items, or run a source with the <b>Ingest API</b> connector.</div>
      </Card>
    </div>
  );
}

function UsersTab() {
  const { data, reload } = useApi<any>('/users');
  const { user } = useAuth();
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: '', email: '', role: 'analyst', password: '' });
  const [err, setErr] = useState('');
  async function create() {
    setErr('');
    try {
      await api('/users', { method: 'POST', body: f });
      setAdding(false);
      setF({ name: '', email: '', role: 'analyst', password: '' });
      reload();
    } catch (e: any) {
      setErr(e.message);
    }
  }
  return (
    <>
      <Card title="Users" actions={<button className="btn primary sm" onClick={() => setAdding(true)}><Plus size={14} /> Add user</button>} pad={false}>
        <table className="tbl"><thead><tr><th>User</th><th>Role</th><th>Last sign-in</th><th>Status</th></tr></thead>
          <tbody>{(data?.items ?? []).map((u: any) => (
            <tr key={u.id} style={{ opacity: u.disabled ? 0.5 : 1 }}><td><div className="title">{u.name}</div><div className="sub">{u.email}</div></td>
              <td><select value={u.role} disabled={u.id === user?.id} onChange={async (e) => { await api(`/users/${u.id}`, { method: 'PATCH', body: { role: e.target.value } }); reload(); }} aria-label={`Role for ${u.email}`}><option>viewer</option><option>analyst</option><option>admin</option></select></td>
              <td className="muted">{u.last_login_at ? timeAgo(u.last_login_at) : 'never'}</td>
              <td>{u.id === user?.id ? <span className="faint small">you</span> : <button className="btn ghost sm" onClick={async () => { await api(`/users/${u.id}`, { method: 'PATCH', body: { disabled: !u.disabled } }); reload(); }}>{u.disabled ? 'Enable' : 'Disable'}</button>}</td></tr>))}</tbody></table>
      </Card>
      {adding && (
        <Modal title="Add user" onClose={() => setAdding(false)} footer={<><button className="btn" onClick={() => setAdding(false)}>Cancel</button><button className="btn primary" onClick={create}>Create</button></>}>
          <div className="form-grid">
            <Field label="Name" full><input type="text" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="Email" full><input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
            <Field label="Role"><select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option>viewer</option><option>analyst</option><option>admin</option></select></Field>
            <Field label="Initial password" help="At least 10 characters"><input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" /></Field>
          </div>
          {err && <div className="err" style={{ marginTop: 12 }}>{err}</div>}
        </Modal>
      )}
    </>
  );
}

function Audit() {
  const [page, setPage] = useState(1);
  const { data, error } = useApi<any>(`/audit?page=${page}&pageSize=25`);
  return (
    <Card title="Audit log" sub="Security-relevant actions: sign-ins, credential reveals, exports, configuration changes" pad={false}>
      <ErrorBox error={error} />
      {data && <><table className="tbl"><thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>
        <tbody>{data.items.map((a: any) => <tr key={a.id}><td className="muted" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(a.at)}</td><td>{a.actor}</td><td><Tag>{a.action}</Tag></td><td className="mono muted">{a.target ?? ''}</td><td className="faint small mono" style={{ maxWidth: 300, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.details}</td></tr>)}</tbody></table>
        <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} /></>}
    </Card>
  );
}
