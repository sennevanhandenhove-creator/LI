import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Upload, Eye, Trash2, Pencil } from 'lucide-react';
import { api, useApi } from '../api';
import { useAuth } from '../auth';
import { Card, ConfirmButton, Empty, ErrorBox, Field, Loading, Modal, SeverityBadge, Tag, useToast } from '../components/ui';
import { pretty, timeAgo } from '../format';

const TYPE_HELP: Record<string, { label: string; placeholder: string; help: string }> = {
  domain: { label: 'Domain', placeholder: 'northwindfinancial.example', help: 'Matches the domain, its sub-domains, e-mail addresses and credential records.' },
  keyword: { label: 'Keyword', placeholder: 'project atlas', help: 'Word-boundary phrase match. Use excludes to cut noise.' },
  brand: { label: 'Brand', placeholder: 'Northwind', help: 'Brand or product name; aliases catch typo-squats and abbreviations.' },
  vip: { label: 'VIP / executive', placeholder: 'Marta Kowalski', help: 'Name plus e-mail addresses and phone numbers of an executive.' },
  bin: { label: 'Card BIN', placeholder: '414720', help: '6 or 8 digit issuer range. Cards are matched on BIN only.' },
  swift: { label: 'SWIFT / BIC', placeholder: 'NWFIPLPW', help: '8 or 11 character bank identifier code.' },
  iban: { label: 'IBAN', placeholder: 'PL61109010140000071219812874', help: 'Account number or IBAN prefix.' },
  ip_range: { label: 'IP range', placeholder: '203.0.113.0/24', help: 'CIDR or single address.' },
  code_repo: { label: 'Code / repo', placeholder: 'git.northwindfinancial.example', help: 'Internal hostnames or repository names that must not appear in leaks.' },
  product: { label: 'Product', placeholder: 'NorthPay Mobile', help: 'Product or app names.' },
};

const csvList = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

export default function Assets() {
  const { data, error, loading, reload } = useApi<any>('/assets');
  const { can } = useAuth();
  const toast = useToast();
  const [filter, setFilter] = useState('');
  const [editing, setEditing] = useState<any | 'new' | null>(null);
  const [importing, setImporting] = useState(false);
  const items: any[] = data?.items ?? [];
  const shown = items.filter((a) => !filter || a.type === filter);
  const types = [...new Set(items.map((a) => a.type))];

  async function toggle(a: any) {
    await api(`/assets/${a.id}`, { method: 'PATCH', body: { enabled: !a.enabled } });
    reload();
  }
  async function remove(a: any) {
    await api(`/assets/${a.id}`, { method: 'DELETE' });
    toast.push({ title: 'Asset removed', kind: 'ok' });
    reload();
  }
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Watchlist</h1><p>Everything that should raise an alert when it appears in the underground: domains, brands, executives, BINs, IBANs, IP ranges and more.</p></div>
        {can('analyst') && <div className="row"><button className="btn" onClick={() => setImporting(true)}><Upload size={15} /> Import CSV</button><button className="btn primary" onClick={() => setEditing('new')}><Plus size={15} /> Add asset</button></div>}
      </div>
      <div className="chips">
        <button className={`chip ${filter === '' ? 'on' : ''}`} onClick={() => setFilter('')}>All ({items.length})</button>
        {types.map((t) => <button key={t} className={`chip ${filter === t ? 'on' : ''}`} onClick={() => setFilter(t)}>{TYPE_HELP[t]?.label ?? pretty(t)} ({items.filter((a) => a.type === t).length})</button>)}
      </div>
      <ErrorBox error={error} />
      <Card pad={false}>
        {loading && !data ? <Loading /> : shown.length === 0 ? <Empty title="Your watchlist is empty">Add a domain, brand or executive to start monitoring.</Empty> : (
          <div className="table-wrap"><table className="tbl">
            <thead><tr><th>Asset</th><th>Type</th><th>Scope</th><th>Alerts</th><th>Last hit</th><th>Monitoring</th>{can('analyst') && <th />}</tr></thead>
            <tbody>{shown.map((a) => (
              <tr key={a.id} style={{ opacity: a.enabled ? 1 : 0.55 }}>
                <td><div className="title">{a.label || a.value}</div><div className="sub mono">{a.label ? a.value : ''}{a.config.aliases?.length ? ` · aliases: ${a.config.aliases.join(', ')}` : ''}</div></td>
                <td><Tag>{TYPE_HELP[a.type]?.label ?? pretty(a.type)}</Tag></td>
                <td className="muted small">{a.config.sourceTypes?.length ? a.config.sourceTypes.map(pretty).join(', ') : 'All sources'}{a.config.excludes?.length ? ` · ${a.config.excludes.length} excludes` : ''}{a.severity_boost ? ` · boost ${a.severity_boost > 0 ? '+' : ''}${a.severity_boost}` : ''}</td>
                <td>{a.alert_count ? <Link to={`/alerts?status=all&asset_id=${a.id}`}>{a.alert_count}{a.open_count ? <span className="faint small"> ({a.open_count} open)</span> : null}</Link> : <span className="faint">0</span>}</td>
                <td className="muted">{a.last_alert_at ? timeAgo(a.last_alert_at) : '-'}</td>
                <td><label className="switch" title={a.enabled ? 'Enabled' : 'Paused'}><input type="checkbox" checked={a.enabled} disabled={!can('analyst')} onChange={() => toggle(a)} aria-label={`Monitor ${a.value}`} /><span /></label></td>
                {can('analyst') && <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}><button className="btn ghost sm" onClick={() => setEditing(a)} aria-label="Edit"><Pencil size={14} /></button><ConfirmButton onConfirm={() => remove(a)} className="btn ghost sm"><Trash2 size={14} /></ConfirmButton></td>}
              </tr>))}</tbody></table></div>
        )}
      </Card>
      {editing && <AssetModal asset={editing === 'new' ? null : editing} types={data?.types ?? Object.keys(TYPE_HELP)} onClose={() => setEditing(null)} onSaved={(msg) => { setEditing(null); if (msg) toast.push({ title: msg, kind: 'ok' }); reload(); }} />}
      {importing && <ImportModal onClose={() => setImporting(false)} onDone={() => { reload(); }} />}
    </div>
  );
}

function AssetModal({ asset, types, onClose, onSaved }: { asset: any | null; types: string[]; onClose: () => void; onSaved: (msg?: string) => void }) {
  const cfg = asset?.config ?? {};
  const [type, setType] = useState(asset?.type ?? 'domain');
  const [value, setValue] = useState(asset?.value ?? '');
  const [label, setLabel] = useState(asset?.label ?? '');
  const [aliases, setAliases] = useState((cfg.aliases ?? []).join(', '));
  const [excludes, setExcludes] = useState((cfg.excludes ?? []).join(', '));
  const [emails, setEmails] = useState((cfg.emails ?? []).join(', '));
  const [phones, setPhones] = useState((cfg.phones ?? []).join(', '));
  const [sourceTypes, setSourceTypes] = useState((cfg.sourceTypes ?? []).join(', '));
  const [regex, setRegex] = useState(!!cfg.regex);
  const [boost, setBoost] = useState(asset?.severity_boost ?? 0);
  const [notes, setNotes] = useState(asset?.notes ?? '');
  const [err, setErr] = useState('');
  const [preview, setPreview] = useState<any>(null);
  const help = TYPE_HELP[type];

  const body = () => ({
    type, value, label: label || null, severity_boost: Number(boost), notes: notes || null,
    config: { aliases: csvList(aliases), excludes: csvList(excludes), emails: csvList(emails), phones: csvList(phones), sourceTypes: csvList(sourceTypes), regex },
  });
  async function save() {
    setErr('');
    try {
      if (asset) {
        await api(`/assets/${asset.id}`, { method: 'PATCH', body: body() });
        onSaved('Asset updated');
      } else {
        const r = await api('/assets', { method: 'POST', body: body() });
        onSaved(`Asset added. ${r.backfilled} historical match${r.backfilled === 1 ? '' : 'es'} found.`);
      }
    } catch (e: any) {
      setErr(e.message);
    }
  }
  async function doPreview() {
    setErr('');
    try {
      setPreview(await api('/assets/preview', { method: 'POST', body: body() }));
    } catch (e: any) {
      setErr(e.message);
      setPreview(null);
    }
  }
  return (
    <Modal title={asset ? 'Edit asset' : 'Add watchlist asset'} onClose={onClose} width={680}
      footer={<><button className="btn" onClick={doPreview} disabled={!value}><Eye size={15} /> Preview matches</button><span className="sp" /><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save} disabled={!value}>{asset ? 'Save' : 'Add & backfill'}</button></>}>
      <div className="form-grid">
        <Field label="Type"><select value={type} onChange={(e) => setType(e.target.value)} disabled={!!asset}>{types.map((t) => <option key={t} value={t}>{TYPE_HELP[t]?.label ?? pretty(t)}</option>)}</select></Field>
        <Field label="Value" help={help?.help}><input type="text" value={value} onChange={(e) => setValue(e.target.value)} placeholder={help?.placeholder} autoFocus /></Field>
        <Field label="Display name"><input type="text" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Optional" /></Field>
        <Field label="Severity boost" help="-30 to +30 added to the match score"><input type="number" min={-30} max={30} value={boost} onChange={(e) => setBoost(e.target.value)} /></Field>
        {type === 'vip' && <>
          <Field label="E-mail addresses" help="Comma separated" full><input type="text" value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="ceo@northwindfinancial.example" /></Field>
          <Field label="Phone numbers" help="Comma separated" full><input type="text" value={phones} onChange={(e) => setPhones(e.target.value)} /></Field>
        </>}
        {['keyword', 'brand', 'vip', 'product', 'code_repo'].includes(type) && <>
          <Field label="Aliases" help="Comma separated alternative spellings" full><input type="text" value={aliases} onChange={(e) => setAliases(e.target.value)} /></Field>
          <Field label="Exclude if text contains" help="Comma separated terms that suppress a match" full><input type="text" value={excludes} onChange={(e) => setExcludes(e.target.value)} /></Field>
        </>}
        <Field label="Limit to source types" help="e.g. forum, marketplace, telegram, ransomware_leak (empty = all)" full><input type="text" value={sourceTypes} onChange={(e) => setSourceTypes(e.target.value)} /></Field>
        {type === 'keyword' && <label className="row small" style={{ gridColumn: '1 / -1' }}><input type="checkbox" checked={regex} onChange={(e) => setRegex(e.target.checked)} /> Treat value as a regular expression</label>}
        <Field label="Notes" full><textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
      {err && <div className="err" style={{ marginTop: 12 }}>{err}</div>}
      {preview && (
        <div style={{ marginTop: 14 }}>
          <div className="muted small" style={{ marginBottom: 6 }}>Would have matched <b style={{ color: 'var(--text)' }}>{preview.count}</b> indexed items</div>
          {preview.samples.map((s: any, i: number) => <div key={i} className="row small" style={{ padding: '3px 0' }}><SeverityBadge severity={s.severity} /><span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.title}</span><span className="faint">{s.score}</span></div>)}
        </div>
      )}
    </Modal>
  );
}

function ImportModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [csv, setCsv] = useState('type,value,label\ndomain,example-subsidiary.example,Subsidiary\nkeyword,project nightjar,Internal codename');
  const [res, setRes] = useState<any[] | null>(null);
  async function run() {
    const r = await api('/assets/import', { method: 'POST', body: { csv } });
    setRes(r.results);
    onDone();
  }
  return (
    <Modal title="Import assets from CSV" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Close</button><button className="btn primary" onClick={run}>Import</button></>}>
      <p className="muted" style={{ marginTop: 0 }}>One asset per line: <span className="mono">type,value,label</span>.</p>
      <textarea style={{ minHeight: 140 }} className="mono" value={csv} onChange={(e) => setCsv(e.target.value)} aria-label="CSV" />
      {res && <div style={{ marginTop: 12 }}>{res.map((r) => <div key={r.line} className="small" style={{ color: r.ok ? 'var(--ok)' : 'var(--crit)' }}>Line {r.line}: {r.message}</div>)}</div>}
    </Modal>
  );
}
