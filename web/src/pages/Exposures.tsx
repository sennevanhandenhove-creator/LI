import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Cookie, Download, KeyRound } from 'lucide-react';
import { download, qs, useApi } from '../api';
import { BarList, Card, Empty, ErrorBox, Kpi, Loading, Pager, SeverityBadge, StatusBadge, Tabs, Tag } from '../components/ui';
import { fmtDate, num, pretty, timeAgo } from '../format';

type Tab = 'credentials' | 'stealer_logs' | 'cards' | 'leaks';

export default function Exposures() {
  const [tab, setTab] = useState<Tab>('credentials');
  const sum = useApi<any>('/exposures/summary');
  const s = sum.data;
  return (
    <div className="page">
      <div className="page-head"><div><h1>Exposures</h1><p>Leaked credentials, stealer-log sessions, payment cards and data leaks tied to your organisation.</p></div></div>
      {s && (
        <div className="grid g4">
          <Kpi label="Organisation credentials" value={num(s.orgCredentials)} hint={`${num(s.orgAccounts)} unique accounts`} icon={<KeyRound size={18} />} color="#5aa9ff" />
          <Kpi label="With live session cookies" value={num(s.withCookies)} hint="Can bypass MFA - revoke sessions" icon={<Cookie size={18} />} color="#ff9340" />
          <Kpi label="Stealer logs indexed" value={num(s.stealerLogs)} hint={`${num(s.totalCredentials)} credentials in index`} color="#9b87f5" />
          <Kpi label="Payment cards in your BINs" value={num(s.orgCards)} hint={`${num(s.cards)} cards indexed overall`} color="#f06fb0" />
        </div>
      )}
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'credentials', label: 'Credentials' }, { id: 'stealer_logs', label: 'Stealer logs' }, { id: 'cards', label: 'Cards & BINs' }, { id: 'leaks', label: 'Data leaks' }]} />
      {tab === 'credentials' && <Credentials families={s?.families ?? []} identity={s?.identity ?? []} />}
      {tab === 'cards' && <Cards />}
      {tab === 'stealer_logs' && <Items group="stealer_logs" />}
      {tab === 'leaks' && <Items group="leaks" />}
    </div>
  );
}

function Credentials({ families, identity }: { families: any[]; identity: any[] }) {
  const nav = useNavigate();
  const [scope, setScope] = useState('mine');
  const [q, setQ] = useState('');
  const [family, setFamily] = useState('');
  const [cookies, setCookies] = useState(false);
  const [page, setPage] = useState(1);
  const params = { scope, q, family, has_cookies: cookies ? 'true' : '', page };
  const { data, error, loading } = useApi<any>(`/exposures/credentials${qs(params)}`);
  return (
    <div className="grid g-main" style={{ alignItems: 'start' }}>
      <div className="col" style={{ gap: 12 }}>
        <div className="toolbar">
          <div className="chips">
            <button className={`chip ${scope === 'mine' ? 'on' : ''}`} onClick={() => { setScope('mine'); setPage(1); }}>My organisation</button>
            <button className={`chip ${scope === 'all' ? 'on' : ''}`} onClick={() => { setScope('all'); setPage(1); }}>Entire index</button>
          </div>
          <input type="search" placeholder="Filter by email, username or domain" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} style={{ maxWidth: 280 }} aria-label="Filter credentials" />
          <select value={family} onChange={(e) => { setFamily(e.target.value); setPage(1); }} aria-label="Stealer family"><option value="">All stealer families</option>{families.map((f) => <option key={f.name}>{f.name}</option>)}</select>
          <label className="row small"><input type="checkbox" checked={cookies} onChange={(e) => { setCookies(e.target.checked); setPage(1); }} /> With cookies</label>
          <span className="sp" />
          <button className="btn" onClick={() => download(`/exposures/credentials/export.csv${qs(params)}`)}><Download size={15} /> CSV</button>
        </div>
        <ErrorBox error={error} />
        <Card pad={false}>
          {loading && !data ? <Loading /> : !data?.items.length ? <Empty title="No credentials found" /> : (
            <div className="table-wrap">
              <table className="tbl">
                <thead><tr><th>Account</th><th>Service</th><th>Password</th><th>Session</th><th>Stealer</th><th>Country</th><th>Source</th><th>Captured</th><th>Identity</th></tr></thead>
                <tbody>
                  {data.items.map((c: any) => (
                    <tr key={c.id} className="click" onClick={() => c.alert_id && nav(`/alerts/${c.alert_id}`)}>
                      <td><div className="title">{c.email ?? c.username}</div></td>
                      <td className="muted">{c.domain}</td>
                      <td>{c.has_password ? <span className="pw">{c.password}</span> : <span className="faint">-</span>}</td>
                      <td>{c.has_cookies ? <span className="badge sev-high"><Cookie size={11} /> {c.cookie_count}</span> : <span className="faint">-</span>}</td>
                      <td className="muted">{c.stealer_family ?? '-'}</td>
                      <td className="muted">{c.country ?? '-'}</td>
                      <td className="muted">{c.source_name}</td>
                      <td className="muted" style={{ whiteSpace: 'nowrap' }}>{timeAgo(c.captured_at)}</td>
                      <td><span className="faint small">{pretty(c.identity_status)}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {data && <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
        </Card>
        {data && <div className="note small">Passwords are {data.display === 'masked' ? 'masked according to your data-handling policy (Settings → General).' : 'shown in clear text according to policy. Every reveal is recorded in the audit log.'}</div>}
      </div>
      <div className="col" style={{ gap: 16 }}>
        <Card title="Stealer families"><BarList rows={families} format={(s) => s} /></Card>
        <Card title="Identity remediation status"><BarList rows={identity} /></Card>
      </div>
    </div>
  );
}

function Cards() {
  const nav = useNavigate();
  const [scope, setScope] = useState('mine');
  const [page, setPage] = useState(1);
  const { data, error, loading } = useApi<any>(`/exposures/cards${qs({ scope, page })}`);
  return (
    <div className="grid g-main" style={{ alignItems: 'start' }}>
      <div className="col" style={{ gap: 12 }}>
        <div className="chips">
          <button className={`chip ${scope === 'mine' ? 'on' : ''}`} onClick={() => { setScope('mine'); setPage(1); }}>My BIN ranges</button>
          <button className={`chip ${scope === 'all' ? 'on' : ''}`} onClick={() => { setScope('all'); setPage(1); }}>Entire index</button>
        </div>
        <ErrorBox error={error} />
        <Card pad={false}>
          {loading && !data ? <Loading /> : !data?.items.length ? <Empty title="No cards found for your BINs">Add BIN ranges to the watchlist to monitor card dumps.</Empty> : (
            <div className="table-wrap"><table className="tbl">
              <thead><tr><th>Card</th><th>Brand</th><th>Issuer</th><th>Country</th><th>Expiry</th><th>CVV</th><th>Price</th><th>Source</th><th>Captured</th></tr></thead>
              <tbody>{data.items.map((c: any) => (
                <tr key={c.id} className="click" onClick={() => c.alert_id && nav(`/alerts/${c.alert_id}`)}>
                  <td className="mono">{c.pan_masked}</td><td>{c.brand}</td><td className="muted">{c.issuer ?? '-'}</td><td>{c.country ?? '-'}</td><td>{c.expiry ?? '-'}</td><td>{c.has_cvv ? <Tag>yes</Tag> : '-'}</td><td>{c.price ? `$${c.price}` : '-'}</td><td className="muted">{c.source_name}</td><td className="muted">{timeAgo(c.captured_at)}</td>
                </tr>))}</tbody></table></div>
          )}
          {data && <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
        </Card>
        <div className="note small">Full card numbers are never stored: only the BIN and last four digits are kept after redaction at ingestion.</div>
      </div>
      <Card title="Cards by BIN"><BarList rows={data?.byBin ?? []} format={(s) => s} /></Card>
    </div>
  );
}

function Items({ group }: { group: 'stealer_logs' | 'leaks' }) {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [matched, setMatched] = useState(false);
  const [page, setPage] = useState(1);
  const { data, error, loading } = useApi<any>(`/exposures/items${qs({ group, q, matched: matched ? 'true' : '', page })}`);
  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="toolbar">
        <input type="search" placeholder="Filter by title or content" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} style={{ maxWidth: 320 }} aria-label="Filter items" />
        <label className="row small"><input type="checkbox" checked={matched} onChange={(e) => { setMatched(e.target.checked); setPage(1); }} /> Only items matching my watchlist</label>
      </div>
      <ErrorBox error={error} />
      <Card pad={false}>
        {loading && !data ? <Loading /> : !data?.items.length ? <Empty title="Nothing here yet" /> : (
          <div className="table-wrap"><table className="tbl">
            <thead><tr><th>Item</th><th>Type</th><th>Source</th><th>Credentials</th><th>Published</th><th>Alert</th></tr></thead>
            <tbody>{data.items.map((i: any) => (
              <tr key={i.id} className="click" onClick={() => i.alert_id && nav(`/alerts/${i.alert_id}`)}>
                <td><div className="title">{i.title}</div><div className="sub">{i.author ?? 'anonymous'}</div></td>
                <td><Tag>{pretty(i.kind)}</Tag></td><td className="muted">{i.source_name}</td>
                <td>{i.cred_count ? <>{num(i.cred_count)}{i.cookie_count ? <span className="faint small"> · {num(i.cookie_count)} sessions</span> : null}</> : <span className="faint">-</span>}</td>
                <td className="muted">{fmtDate(i.published_at)}</td>
                <td>{i.alert_severity ? <SeverityBadge severity={i.alert_severity} /> : <StatusBadge status="pending" />}</td>
              </tr>))}</tbody></table></div>
        )}
        {data && <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
      </Card>
    </div>
  );
}
