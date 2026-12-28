import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, Search as SearchIcon } from 'lucide-react';
import { download, qs, useApi } from '../api';
import { Card, Empty, ErrorBox, Loading, Modal, Pager, Tag } from '../components/ui';
import { defang, fmtDateTime, pretty, num, timeAgo } from '../format';
import { SeverityBadge } from '../components/ui';

const EXAMPLES = ['domain:northwindfinancial.example', 'bin:411111', '"VPN access" bank', 'kind:stealer_log', 'ransomware -tutorial'];

export default function SearchPage() {
  const [sp, setSp] = useSearchParams();
  const q = sp.get('q') ?? '';
  const kind = sp.get('kind') ?? '';
  const sourceType = sp.get('source_type') ?? '';
  const sort = sp.get('sort') ?? 'relevance';
  const page = Number(sp.get('page') ?? 1);
  const [text, setText] = useState(q);
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => setText(q), [q]);
  const set = (k: string, v: string) => setSp((p) => { const n = new URLSearchParams(p); v ? n.set(k, v) : n.delete(k); if (k !== 'page') n.delete('page'); return n; });
  const params = { q, kind, source_type: sourceType, sort: sort === 'date' ? 'date' : '', page };
  const { data, error, loading } = useApi<any>(`/search${qs(params)}`);

  return (
    <div className="page">
      <div className="page-head"><div><h1>Dark web search</h1><p>Full-text and indicator search across every indexed forum, market, channel, leak site and paste.</p></div>
        <div className="row"><button className="btn" onClick={() => download(`/search/export${qs({ ...params, page: '' })}`)}><Download size={15} /> CSV</button><button className="btn" onClick={() => download(`/search/export${qs({ ...params, page: '', format: 'json' })}`)}><Download size={15} /> JSON</button></div></div>
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); set('q', text); }}>
        <div className="search-box grow" style={{ maxWidth: 'none' }}><SearchIcon size={16} /><input aria-label="Search query" autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder='Try domain:example.com, email:, ip:, hash:, iban:, bin:, ssn:, btc:, "exact phrase", -exclude, kind:, actor:, source:' /></div>
        <button className="btn primary">Search</button>
      </form>
      {!q && <div className="chips"><span className="muted small">Examples:</span>{EXAMPLES.map((e) => <button key={e} className="chip" onClick={() => set('q', e)}>{e}</button>)}</div>}
      <ErrorBox error={error} />
      <div className="grid g-main" style={{ alignItems: 'start' }}>
        <div className="col" style={{ gap: 12 }}>
          {data && <div className="row"><span className="muted" style={{ whiteSpace: 'nowrap' }}>{num(data.total)} result{data.total === 1 ? '' : 's'}</span><span className="sp" />
            <select style={{ width: 160 }} value={sort} onChange={(e) => set('sort', e.target.value)} aria-label="Sort"><option value="relevance">Relevance</option><option value="date">Newest</option></select></div>}
          {loading && !data ? <Loading /> : data && data.items.length === 0 ? <Card><Empty title="No results">Check spelling, widen the filters or try an indicator operator.</Empty></Card> : (
            data?.items.map((r: any) => (
              <div key={r.id} className="card card-pad result" onClick={() => setOpenId(r.id)} style={{ cursor: 'pointer' }}>
                <div className="row wrap" style={{ marginBottom: 4 }}>
                  <Tag>{pretty(r.kind)}</Tag><span className="muted small">{r.source_name}</span>{r.source_onion ? <Tag>onion</Tag> : null}{r.synthetic ? <Tag synthetic>synthetic</Tag> : null}
                  <span className="sp" />{r.alert_count ? <span className="badge sev-high">{r.alert_count} alert{r.alert_count > 1 ? 's' : ''}</span> : null}<span className="faint small">{timeAgo(r.published_at)}</span>
                </div>
                <div style={{ fontWeight: 600, fontSize: 15 }}>{r.title}</div>
                <div className="snip" dangerouslySetInnerHTML={{ __html: r.snippet }} />
                <div className="faint small mono" style={{ marginTop: 6 }}>{r.author ? `${r.author} · ` : ''}{defang(r.url)}</div>
              </div>
            ))
          )}
          {data && <Card pad={false}><Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => set('page', String(p))} /></Card>}
        </div>
        <div className="col" style={{ gap: 16 }}>
          <Card title="Filter by type">
            {(data?.facets.kinds ?? []).map((f: any) => <FacetRow key={f.name} active={kind === f.name} label={pretty(f.name)} n={f.value} onClick={() => set('kind', kind === f.name ? '' : f.name)} />)}
          </Card>
          <Card title="Filter by source">
            {(data?.facets.sourceTypes ?? []).map((f: any) => <FacetRow key={f.name} active={sourceType === f.name} label={pretty(f.name)} n={f.value} onClick={() => set('source_type', sourceType === f.name ? '' : f.name)} />)}
          </Card>
          <Card title="Search operators"><div className="small muted" style={{ lineHeight: 1.8 }}>
            <code>domain:</code> <code>email:</code> <code>ip:</code> <code>url:</code> <code>hash:</code> <code>iban:</code> <code>bin:</code> <code>ssn:</code> <code>btc:</code> <code>swift:</code><br />
            <code>kind:</code> <code>actor:</code> <code>source:</code> · <code>"phrase"</code> · <code>-exclude</code> · <code>a OR b</code>
          </div></Card>
        </div>
      </div>
      {openId && <ItemModal id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function FacetRow({ label, n, active, onClick }: { label: string; n: number; active: boolean; onClick: () => void }) {
  return <button className="list-row" style={{ width: '100%', background: active ? 'rgba(124,106,242,0.12)' : 'transparent', border: 0, color: 'inherit', textAlign: 'left', padding: '7px 8px', borderRadius: 7 }} onClick={onClick}><span style={{ flex: 1 }}>{label}</span><span className="muted small">{num(n)}</span></button>;
}

function ItemModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { data } = useApi<any>(`/items/${id}`);
  if (!data) return <Modal title="Loading…" onClose={onClose}><Loading /></Modal>;
  const { item, indicators, alerts, victim } = data;
  const content: string = item.content ?? '';
  return (
    <Modal title={item.title} onClose={onClose} width={760}>
      <div className="row wrap" style={{ marginBottom: 10 }}><Tag>{pretty(item.kind)}</Tag><span className="muted small">{item.source_name}</span><span className="muted small">· {item.author ?? 'anonymous'}</span><span className="muted small">· {fmtDateTime(item.published_at)}</span></div>
      <img src={`/api/v1/items/${id}/snapshot.svg`} alt="Listing snapshot" style={{ width: '100%', borderRadius: 10, border: '1px solid var(--line)' }} />
      {content.length > 0 && <pre className="quote" style={{ whiteSpace: 'pre-wrap', maxHeight: 220, overflow: 'auto', marginTop: 12 }}>{content}</pre>}
      {victim && <div className="note" style={{ marginTop: 10 }}>Ransomware claim: <b>{victim.victim}</b> by {victim.group_name}</div>}
      {indicators.length > 0 && <div className="chips" style={{ marginTop: 12 }}>{indicators.slice(0, 30).map((i: any, k: number) => <span key={k} className="badge plain mono">{i.type}: {i.value.slice(0, 40)}</span>)}</div>}
      {alerts.length > 0 && <div style={{ marginTop: 12 }}>{alerts.map((a: any) => <div key={a.id} className="row small" style={{ padding: '3px 0' }}><SeverityBadge severity={a.severity} /><Link to={`/alerts/${a.id}`} onClick={onClose}>DWM-{a.number}: {a.title}</Link></div>)}</div>}
    </Modal>
  );
}
