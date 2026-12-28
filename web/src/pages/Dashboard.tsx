import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, Bell, Clock, KeyRound, ShieldAlert, Skull } from 'lucide-react';
import { useApi } from '../api';
import { BarList, Card, CategoryBadge, ErrorBox, Kpi, Loading, SeverityBadge, StatusBadge, Tag } from '../components/ui';
import { CategoryDonut, SeverityTimeline } from '../components/Charts';
import { CAT_COLOR, num, pretty, timeAgo } from '../format';

export default function Dashboard() {
  const [days, setDays] = useState(30);
  const { data: d, error, loading } = useApi<any>(`/dashboard?days=${days}`);
  const nav = useNavigate();
  if (loading && !d) return <Loading />;
  if (!d) return <ErrorBox error={error} />;
  const c = d.counters;
  const counters: [string, number][] = [
    ['Telegram channels', c.telegramChannels], ['Discord servers', c.discordServers], ['Dark web forums & markets', c.darkWebForums], ['Data points', c.dataPoints],
    ['Credentials', c.credentials], ['Stealer logs', c.stealerLogs], ['Threat actors', c.threatActors], ['IoCs', c.iocs],
  ];
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Threat overview</h1><p>What the underground knows about your organisation, correlated against your watchlist.</p></div>
        <div className="chips">{[7, 30, 90].map((n) => <button key={n} className={`chip ${days === n ? 'on' : ''}`} onClick={() => setDays(n)}>Last {n} days</button>)}</div>
      </div>

      <div className="counter-strip" aria-label="Coverage">
        {counters.map(([l, n]) => <div key={l}><div className="n">{num(n)}</div><div className="l">{l}</div></div>)}
      </div>

      <div className="grid g4">
        <Kpi label="Open alerts" value={num(d.kpis.openAlerts)} hint={`${d.kpis.newToday} new in 24h, ${d.kpis.unassigned} unassigned`} icon={<Bell size={18} />} color="#7c6af2" />
        <Kpi label="Critical & high open" value={num(d.kpis.criticalOpen)} hint="Needs analyst attention" icon={<AlertTriangle size={18} />} color="#ff5c63" />
        <Kpi label="Credential-related alerts" value={num(d.kpis.orgCreds)} hint={`in the last ${days} days`} icon={<KeyRound size={18} />} color="#3ecf9a" />
        <Kpi label="Mean time to triage" value={d.kpis.mttt == null ? 'n/a' : `${d.kpis.mttt.toFixed(1)} h`} hint={`${d.kpis.pendingRequests} response requests in flight`} icon={<Clock size={18} />} color="#4aa3ff" />
      </div>

      <div className="grid g-main">
        <Card title="Alerts over time" sub="Stacked by severity">
          <SeverityTimeline data={d.timeline} />
        </Card>
        <Card title="By category" sub={`Last ${days} days`}>
          <CategoryDonut data={d.byCategory} />
          <div className="chips" style={{ marginTop: 4 }}>
            {d.byCategory.map((x: any) => <span key={x.name} className="small muted row" style={{ gap: 5 }}><span className="dot" style={{ background: CAT_COLOR[x.name] }} />{pretty(x.name)} <b style={{ color: 'var(--text)' }}>{x.value}</b></span>)}
          </div>
        </Card>
      </div>

      <div className="grid g-main">
        <Card title="Latest alerts" actions={<Link to="/alerts" className="btn sm">View all</Link>} pad={false}>
          {d.latestAlerts.map((a: any) => (
            <div key={a.id} className="list-row" onClick={() => nav(`/alerts/${a.id}`)}>
              <SeverityBadge severity={a.severity} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="t">{a.title}</div>
                <div className="m">DWM-{a.number} · {a.source_name ?? 'unknown source'} · {timeAgo(a.created_at)}</div>
              </div>
              <CategoryBadge category={a.category} /><StatusBadge status={a.status} />
            </div>
          ))}
        </Card>
        <div className="col" style={{ gap: 16 }}>
          <Card title="Top sources" sub="By alert volume"><BarList rows={d.topSources.map((s: any) => ({ name: s.name, value: s.value }))} format={(s) => s} /></Card>
          <Card title="Most targeted assets"><BarList rows={d.topAssets.map((s: any) => ({ name: s.asset_value, value: s.value }))} format={(s) => s} /></Card>
        </div>
      </div>

      <div className="grid g2">
        <Card title="Ransomware leak-site activity" actions={<Link to="/ransomware" className="btn sm">Tracker</Link>} sub={`${d.kpis.ransomware30} victims in ${days} days`} pad={false}>
          {d.recentRansomware.map((r: any, i: number) => (
            <div key={i} className="list-row" onClick={() => nav('/ransomware')}>
              <Skull size={16} color={r.matched ? '#ff5c63' : '#8b8fa3'} />
              <div style={{ minWidth: 0, flex: 1 }}><div className="t">{r.victim}</div><div className="m">{r.group_name} · {r.sector ?? 'Unknown sector'} · {r.country ?? '??'}</div></div>
              {r.matched ? <span className="badge sev-critical">Your asset</span> : null}
              <span className="faint small">{timeAgo(r.discovered_at)}</span>
            </div>
          ))}
        </Card>
        <Card title="Collection health" sub={`${d.sources.enabled} of ${d.sources.total} sources enabled`}>
          <div className="row wrap" style={{ gap: 20 }}>
            <div><div className="muted small">Sources enabled</div><div style={{ fontSize: 24, fontWeight: 700 }}>{d.sources.enabled}</div></div>
            <div><div className="muted small">Failing</div><div style={{ fontSize: 24, fontWeight: 700, color: d.sources.failing ? 'var(--crit)' : 'var(--ok)' }}>{d.sources.failing}</div></div>
            <div><div className="muted small">Alert status</div><div className="row wrap" style={{ marginTop: 4 }}>{d.byStatus.map((s: any) => <span key={s.name} className="row small" style={{ gap: 4 }}><StatusBadge status={s.name} /><b>{s.value}</b></span>)}</div></div>
          </div>
          <div className="divider" style={{ margin: '14px 0' }} />
          <div className="row"><ShieldAlert size={16} color="#7c6af2" /><span className="muted small">Collectors run in the background and every new item is matched against your watchlist in real time.</span></div>
          <div style={{ marginTop: 10 }}><Link to="/sources" className="btn sm">Manage sources</Link> <Tag synthetic>Synthetic demo feed active</Tag></div>
        </Card>
      </div>
    </div>
  );
}
