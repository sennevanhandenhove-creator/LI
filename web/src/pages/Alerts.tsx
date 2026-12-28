import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Download } from 'lucide-react';
import { api, download, qs, useApi } from '../api';
import { useAuth } from '../auth';
import { Card, CategoryBadge, Empty, ErrorBox, Loading, Pager, SeverityBadge, StatusBadge, useToast } from '../components/ui';
import { pretty, timeAgo } from '../format';

const STATUSES = ['open', 'new', 'in_review', 'escalated', 'resolved', 'false_positive'];

export default function Alerts() {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const toast = useToast();
  const f = { status: sp.get('status') ?? 'open', severity: sp.get('severity') ?? '', category: sp.get('category') ?? '', asset_id: sp.get('asset_id') ?? '', assignee: sp.get('assignee') ?? '', q: sp.get('q') ?? '', sort: sp.get('sort') ?? 'created', page: Number(sp.get('page') ?? 1) };
  const set = (k: string, v: string) => setSp((p) => { const n = new URLSearchParams(p); v ? n.set(k, v) : n.delete(k); if (k !== 'page') n.delete('page'); return n; }, { replace: true });
  const query = qs({ ...f, status: f.status === 'all' ? '' : f.status, pageSize: 20 });
  const { data, error, loading, reload } = useApi<any>(`/alerts${query}`);
  const meta = useApi<any>('/alerts-meta');
  const assets = useApi<any>('/assets');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [qText, setQText] = useState(f.q);
  const items: any[] = data?.items ?? [];
  const allSel = items.length > 0 && items.every((i) => sel.has(i.id));
  const counts = useMemo(() => Object.fromEntries((data?.statusCounts ?? []).map((c: any) => [c.status, c.n])), [data]);
  const openCount = (counts.new ?? 0) + (counts.in_review ?? 0) + (counts.escalated ?? 0);

  async function bulk(patch: Record<string, unknown>) {
    const r = await api('/alerts/bulk', { method: 'POST', body: { ids: [...sel], ...patch } });
    toast.push({ title: `${r.updated} alerts updated`, kind: 'ok' });
    setSel(new Set());
    reload();
  }

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Alerts</h1><p>Watchlist hits across all monitored sources. Triage, assign and respond.</p></div>
        <button className="btn" onClick={() => download(`/alerts/export.csv${qs({ ...f, status: f.status === 'all' ? '' : f.status })}`)}><Download size={15} /> Export CSV</button>
      </div>

      <div className="toolbar">
        <div className="chips">
          {['open', 'new', 'in_review', 'escalated', 'resolved', 'false_positive', 'all'].map((s) => (
            <button key={s} className={`chip ${f.status === s ? 'on' : ''}`} onClick={() => set('status', s)}>
              {s === 'all' ? 'All' : pretty(s)}{s === 'open' ? ` (${openCount})` : counts[s] != null && STATUSES.includes(s) ? ` (${counts[s]})` : ''}
            </button>
          ))}
        </div>
      </div>
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); set('q', qText); }}>
        <input type="search" className="grow" placeholder="Search alerts by title, summary or DWM-ref" value={qText} onChange={(e) => setQText(e.target.value)} aria-label="Search alerts" style={{ minWidth: 240, maxWidth: 360 }} />
        <select value={f.severity} onChange={(e) => set('severity', e.target.value)} aria-label="Severity"><option value="">All severities</option>{['critical', 'high', 'medium', 'low', 'info'].map((s) => <option key={s} value={s}>{pretty(s)}</option>)}</select>
        <select value={f.category} onChange={(e) => set('category', e.target.value)} aria-label="Category"><option value="">All categories</option>{(meta.data?.categories ?? []).map((s: string) => <option key={s} value={s}>{pretty(s)}</option>)}</select>
        <select value={f.asset_id} onChange={(e) => set('asset_id', e.target.value)} aria-label="Asset"><option value="">All assets</option>{(assets.data?.items ?? []).map((a: any) => <option key={a.id} value={a.id}>{a.label || a.value}</option>)}</select>
        <select value={f.assignee} onChange={(e) => set('assignee', e.target.value)} aria-label="Assignee"><option value="">Anyone</option><option value="unassigned">Unassigned</option>{(meta.data?.users ?? []).map((u: any) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        <select value={f.sort} onChange={(e) => set('sort', e.target.value)} aria-label="Sort"><option value="created">Newest</option><option value="score">Highest score</option><option value="oldest">Oldest</option></select>
        <button className="btn">Search</button>
      </form>

      {sel.size > 0 && can('analyst') && (
        <div className="card card-pad row wrap" style={{ borderColor: 'var(--accent)' }}>
          <b>{sel.size} selected</b><span className="sp" />
          <button className="btn sm" onClick={() => bulk({ status: 'in_review' })}>Start review</button>
          <button className="btn sm" onClick={() => bulk({ status: 'escalated' })}>Escalate</button>
          <button className="btn sm" onClick={() => bulk({ status: 'resolved' })}>Resolve</button>
          <button className="btn sm" onClick={() => bulk({ status: 'false_positive' })}>False positive</button>
          <select style={{ width: 160 }} defaultValue="" onChange={(e) => e.target.value && bulk({ assignee_id: e.target.value })} aria-label="Assign selected"><option value="">Assign to…</option>{(meta.data?.users ?? []).filter((u: any) => u.role !== 'viewer').map((u: any) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
          <button className="btn ghost sm" onClick={() => setSel(new Set())}>Clear</button>
        </div>
      )}

      <ErrorBox error={error} />
      <Card pad={false}>
        {loading && !data ? <Loading /> : items.length === 0 ? <Empty title="No alerts match these filters">Adjust the filters or add watchlist assets to start matching.</Empty> : (
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th style={{ width: 34 }}><input type="checkbox" checked={allSel} onChange={() => setSel(allSel ? new Set() : new Set(items.map((i) => i.id)))} aria-label="Select all" /></th><th>Severity</th><th>Alert</th><th>Category</th><th>Asset</th><th>Status</th><th>Assignee</th><th>Raised</th></tr></thead>
              <tbody>
                {items.map((a) => (
                  <tr key={a.id} className="click" onClick={() => nav(`/alerts/${a.id}`)}>
                    <td onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={sel.has(a.id)} onChange={() => setSel((s) => { const n = new Set(s); n.has(a.id) ? n.delete(a.id) : n.add(a.id); return n; })} aria-label={`Select DWM-${a.number}`} /></td>
                    <td><div className="row" style={{ gap: 8 }}><SeverityBadge severity={a.severity} /><span className="faint small">{a.score}</span></div></td>
                    <td><div className="title">{a.title}</div><div className="sub">DWM-{a.number} · {a.source_name ?? '-'}{a.actor_handle ? ` · ${a.actor_handle}` : ''}</div></td>
                    <td><CategoryBadge category={a.category} /></td>
                    <td><span className="muted">{a.asset_label || a.asset_value}</span></td>
                    <td><StatusBadge status={a.status} /></td>
                    <td className="muted">{a.assignee_name ?? <span className="faint">Unassigned</span>}</td>
                    <td className="muted" style={{ whiteSpace: 'nowrap' }}>{timeAgo(a.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => set('page', String(p))} />}
      </Card>
    </div>
  );
}
