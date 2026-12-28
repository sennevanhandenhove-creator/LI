import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Skull, TrendingDown, TrendingUp, Users } from 'lucide-react';
import { qs, useApi } from '../api';
import { Card, Empty, ErrorBox, Kpi, Loading, Modal, Pager, Tag } from '../components/ui';
import { HBars, MiniBars } from '../components/Charts';
import { fmtDate, num, pretty, timeAgo } from '../format';

export default function Ransomware() {
  const nav = useNavigate();
  const [days, setDays] = useState(90);
  const ov = useApi<any>(`/ransomware/overview?days=${days}`);
  const [f, setF] = useState({ group: '', sector: '', country: '', q: '', matched: false });
  const [page, setPage] = useState(1);
  const vic = useApi<any>(`/ransomware/victims${qs({ ...f, matched: f.matched ? 'true' : '', page })}`);
  const [group, setGroup] = useState<string | null>(null);
  const o = ov.data;
  const set = (k: string, v: any) => { setF((x) => ({ ...x, [k]: v })); setPage(1); };
  const delta = o && o.prev >= 25 ? Math.round(((o.total - o.prev) / o.prev) * 100) : null;

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Ransomware tracker</h1><p>Victims announced on extortion leak sites, with automatic matching against your organisation, subsidiaries and supply chain.</p></div>
        <div className="chips">{[30, 90, 180].map((n) => <button key={n} className={`chip ${days === n ? 'on' : ''}`} onClick={() => setDays(n)}>{n} days</button>)}</div>
      </div>
      <ErrorBox error={ov.error} />
      {o && (
        <div className="grid g4">
          <Kpi label="Victims announced" value={num(o.total)} hint={delta == null ? 'Not enough history to compare' : `${delta > 0 ? '+' : ''}${delta}% vs previous ${days} days`} icon={delta != null && delta < 0 ? <TrendingDown size={18} /> : <TrendingUp size={18} />} color="#ff5c63" />
          <Kpi label="Active groups" value={num(o.activeGroups)} hint="Posting in this window" icon={<Users size={18} />} color="#9b87f5" />
          <Kpi label="Matches for your watchlist" value={num(o.matches)} hint="Alerts in the ransomware category" icon={<Skull size={18} />} color="#ff9340" />
          <Kpi label="Top group" value={o.groups[0]?.name ?? '-'} hint={`${o.groups[0]?.victims ?? 0} victims`} color="#4aa3ff" />
        </div>
      )}
      {o && (
        <div className="grid g-main">
          <Card title="Victims per day"><MiniBars data={o.timeline} dataKey="victims" color="#ff5c63" height={190} /></Card>
          <Card title="Most active groups" pad={false}>
            {o.groups.slice(0, 7).map((g: any) => (
              <div key={g.name} className="list-row" onClick={() => setGroup(g.name)}>
                <div style={{ flex: 1 }}><div className="t">{g.name}</div><div className="m">last seen {timeAgo(g.last_seen)}</div></div><b>{g.victims}</b>
              </div>))}
          </Card>
        </div>
      )}
      {o && <div className="grid g2"><Card title="Targeted sectors"><HBars data={o.sectors} color="#ff9340" height={250} /></Card><Card title="Victim countries"><HBars data={o.countries} color="#9b87f5" height={250} /></Card></div>}

      <Card title="Leak-site victims" pad={false}
        actions={<div className="row">
          <input type="search" placeholder="Victim or domain" value={f.q} onChange={(e) => set('q', e.target.value)} style={{ width: 170 }} aria-label="Search victims" />
          <select value={f.group} onChange={(e) => set('group', e.target.value)} aria-label="Group"><option value="">All groups</option>{(vic.data?.filters.groups ?? []).map((g: string) => <option key={g}>{g}</option>)}</select>
          <select value={f.sector} onChange={(e) => set('sector', e.target.value)} aria-label="Sector"><option value="">All sectors</option>{(vic.data?.filters.sectors ?? []).map((g: string) => <option key={g}>{g}</option>)}</select>
          <select value={f.country} onChange={(e) => set('country', e.target.value)} aria-label="Country"><option value="">All countries</option>{(vic.data?.filters.countries ?? []).map((g: string) => <option key={g}>{g}</option>)}</select>
          <label className="row small"><input type="checkbox" checked={f.matched} onChange={(e) => set('matched', e.target.checked)} /> Matching my assets</label>
        </div>}>
        {vic.loading && !vic.data ? <Loading /> : !vic.data?.items.length ? <Empty title="No victims match" /> : (
          <div className="table-wrap"><table className="tbl">
            <thead><tr><th>Victim</th><th>Group</th><th>Sector</th><th>Country</th><th>Data claimed</th><th>Announced</th><th /></tr></thead>
            <tbody>{vic.data.items.map((v: any) => (
              <tr key={v.id} className={v.alert_id ? 'click' : ''} onClick={() => v.alert_id && nav(`/alerts/${v.alert_id}`)}>
                <td><div className="title">{v.victim}</div><div className="sub">{v.domain}</div></td>
                <td><button className="btn ghost sm" onClick={(e) => { e.stopPropagation(); setGroup(v.group_name); }}>{v.group_name}</button></td>
                <td className="muted">{v.sector ?? '-'}</td><td className="muted">{v.country ?? '-'}</td><td className="muted">{v.data_size ?? '-'}</td><td className="muted">{fmtDate(v.discovered_at)}</td>
                <td>{v.alert_id ? <span className="badge sev-critical">Alert raised</span> : v.synthetic ? <Tag synthetic>synthetic</Tag> : null}</td>
              </tr>))}</tbody></table></div>
        )}
        {vic.data && <Pager page={vic.data.page} pageSize={vic.data.pageSize} total={vic.data.total} onPage={setPage} />}
      </Card>
      {group && <GroupModal name={group} onClose={() => setGroup(null)} />}
    </div>
  );
}

function GroupModal({ name, onClose }: { name: string; onClose: () => void }) {
  const { data, error } = useApi<any>(`/ransomware/groups/${encodeURIComponent(name)}`);
  return (
    <Modal title={name} onClose={onClose} width={680}>
      {error && <ErrorBox error={error} />}
      {!data && !error && <Loading />}
      {data && <>
        <p style={{ marginTop: 0 }}>{data.group.description}</p>
        <dl className="kv"><dt>Status</dt><dd>{pretty(data.group.status)}</dd><dt>Victims tracked</dt><dd>{data.stats.victims}</dd><dt>First / last seen</dt><dd>{fmtDate(data.stats.first_seen)} - {fmtDate(data.stats.last_seen)}</dd>
          <dt>TTPs</dt><dd><div className="chips">{data.group.ttps.map((t: string) => <span key={t} className="badge plain mono">{t}</span>)}</div></dd>
          <dt>Tools</dt><dd>{data.group.tools.join(', ') || '-'}</dd></dl>
        <div className="muted small" style={{ margin: '12px 0 6px' }}>Recent victims</div>
        {data.recent.map((r: any, i: number) => <div key={i} className="row small" style={{ padding: '3px 0' }}><b>{r.victim}</b><span className="muted">{r.sector} · {r.country}</span><span className="sp" /><span className="faint">{fmtDate(r.discovered_at)}</span></div>)}
      </>}
    </Modal>
  );
}
