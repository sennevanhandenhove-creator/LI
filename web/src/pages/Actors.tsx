import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { qs, useApi } from '../api';
import { BarList, Card, Empty, ErrorBox, Loading, Pager, SeverityBadge, StatusBadge, Tag } from '../components/ui';
import { MiniBars } from '../components/Charts';
import { fmtDate, num, pretty, timeAgo } from '../format';

const riskColor = (r: number) => (r >= 80 ? '#ff5c63' : r >= 60 ? '#ff9340' : r >= 40 ? '#f5c542' : '#4aa3ff');

export default function Actors() {
  const { id } = useParams();
  return id ? <ActorDetail id={id} /> : <ActorList />;
}

function ActorList() {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [sort, setSort] = useState('risk');
  const [page, setPage] = useState(1);
  const { data, error, loading } = useApi<any>(`/actors${qs({ q, kind, sort, page, pageSize: 20 })}`);
  return (
    <div className="page">
      <div className="page-head"><div><h1>Threat actors</h1><p>Profiles built automatically from observed activity: aliases, reputation, languages, TTPs and where they operate.</p></div></div>
      <div className="toolbar">
        <input type="search" placeholder="Search by handle, alias or description" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} style={{ maxWidth: 320 }} aria-label="Search actors" />
        <select value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); }} aria-label="Actor type"><option value="">All types</option>{(data?.kinds ?? []).map((k: any) => <option key={k.name} value={k.name}>{pretty(k.name)} ({k.value})</option>)}</select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort"><option value="risk">Highest risk</option><option value="activity">Most active</option><option value="recent">Recently seen</option></select>
      </div>
      <ErrorBox error={error} />
      <Card pad={false}>
        {loading && !data ? <Loading /> : !data?.items.length ? <Empty title="No actors found" /> : (
          <div className="table-wrap"><table className="tbl">
            <thead><tr><th>Actor</th><th>Type</th><th>Risk</th><th>Reputation</th><th>Activity</th><th>Origin / languages</th><th>Last seen</th></tr></thead>
            <tbody>{data.items.map((a: any) => (
              <tr key={a.id} className="click" onClick={() => nav(`/actors/${a.id}`)}>
                <td><div className="title">{a.handle}</div><div className="sub">{a.aliases.length ? `aka ${a.aliases.slice(0, 2).join(', ')}` : a.description?.slice(0, 70)}</div></td>
                <td><Tag>{pretty(a.kind)}</Tag></td>
                <td><div className="row" style={{ gap: 8, minWidth: 110 }}><div className="meter"><div style={{ width: `${a.risk}%`, background: riskColor(a.risk) }} /></div><b>{a.risk}</b></div></td>
                <td>{a.reputation}</td>
                <td className="muted">{num(a.posts)} posts{a.alerts ? <span className="badge sev-high" style={{ marginLeft: 8 }}>{a.alerts} alerts</span> : null}</td>
                <td className="muted">{a.country ?? '-'} · {a.languages.join(', ')}</td>
                <td className="muted">{timeAgo(a.last_seen)}</td>
              </tr>))}</tbody></table></div>
        )}
        {data && <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
      </Card>
    </div>
  );
}

function ActorDetail({ id }: { id: string }) {
  const { data, error, loading } = useApi<any>(`/actors/${id}`);
  if (loading && !data) return <Loading />;
  if (!data) return <ErrorBox error={error} />;
  const { actor: a, recent, alerts, sources, kinds, weekly, stats } = data;
  return (
    <div className="page">
      <div><Link to="/actors" className="btn ghost sm"><ArrowLeft size={15} /> All actors</Link></div>
      <div className="row" style={{ alignItems: 'flex-start', gap: 18 }}>
        <div className="score-ring" style={{ color: riskColor(a.risk), borderColor: riskColor(a.risk) }} title="Risk">{a.risk}</div>
        <div style={{ flex: 1 }}>
          <h1>{a.handle}</h1>
          <div className="row wrap" style={{ marginTop: 6 }}><Tag>{pretty(a.kind)}</Tag>{a.synthetic ? <Tag synthetic>Synthetic profile</Tag> : null}{a.tags.map((t: string) => <Tag key={t}>{t}</Tag>)}</div>
        </div>
      </div>
      <div className="grid g-main" style={{ alignItems: 'start' }}>
        <div className="col" style={{ gap: 16 }}>
          <Card title="Profile">
            <p style={{ marginTop: 0 }}>{a.description}</p>
            <dl className="kv" style={{ margin: 0 }}>
              <dt>Aliases</dt><dd>{a.aliases.join(', ') || '-'}</dd>
              <dt>Languages</dt><dd>{a.languages.join(', ') || '-'}</dd>
              <dt>Country</dt><dd>{a.country ?? 'Unknown'}</dd>
              <dt>Reputation</dt><dd>{a.reputation} / 100</dd>
              <dt>First / last seen</dt><dd>{fmtDate(a.first_seen)} - {fmtDate(a.last_seen)}</dd>
              <dt>Targets</dt><dd>{a.sectors.join(', ') || '-'}</dd>
              <dt>TTPs</dt><dd><div className="chips">{a.ttps.map((t: string) => <span key={t} className="badge plain mono">{t}</span>)}</div></dd>
              {a.contact && <><dt>Contact</dt><dd className="mono">{a.contact}</dd></>}
            </dl>
          </Card>
          <Card title="Posting activity" sub={`${num(stats.posts)} indexed posts`}><MiniBars data={weekly} dataKey="posts" xKey="date" /></Card>
          <Card title="Recent posts" pad={false}>
            {recent.map((r: any) => <div key={r.id} className="list-row" style={{ cursor: 'default' }}><Tag>{pretty(r.kind)}</Tag><div style={{ flex: 1, minWidth: 0 }}><div className="t">{r.title}</div><div className="m">{r.source_name} · {timeAgo(r.published_at)}</div></div>{r.alert_count ? <span className="badge sev-high">alert</span> : null}</div>)}
          </Card>
        </div>
        <div className="col" style={{ gap: 16 }}>
          <Card title="Related alerts" pad={false}>
            {alerts.length === 0 ? <Empty title="No alerts linked to this actor" /> : alerts.map((x: any) => <Link key={x.id} to={`/alerts/${x.id}`} className="list-row" style={{ color: 'inherit' }}><SeverityBadge severity={x.severity} /><div style={{ flex: 1, minWidth: 0 }}><div className="t">{x.title}</div><div className="m">DWM-{x.number} · {timeAgo(x.created_at)}</div></div><StatusBadge status={x.status} /></Link>)}
          </Card>
          <Card title="Where they post"><BarList rows={sources.map((s: any) => ({ name: s.name, value: s.n }))} format={(s) => s} /></Card>
          <Card title="Content types"><BarList rows={kinds} /></Card>
        </div>
      </div>
    </div>
  );
}
