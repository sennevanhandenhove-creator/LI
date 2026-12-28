import { useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { ArrowLeft, Download, FileText, Plus, Trash2 } from 'lucide-react';
import { api, download, useApi } from '../api';
import { useAuth } from '../auth';
import { Card, ConfirmButton, ErrorBox, Kpi, Loading, useToast } from '../components/ui';
import { HBars } from '../components/Charts';
import { fmtDateTime, pretty, timeAgo } from '../format';

export default function Reports() {
  const { id } = useParams();
  return id ? <ReportView id={id} /> : <ReportList />;
}

function ReportList() {
  const { data, error, loading, reload } = useApi<any>('/reports');
  const channels = useApi<any>('/channels');
  const { can } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const [days, setDays] = useState(30);
  const [busy, setBusy] = useState('');
  const [sch, setSch] = useState({ type: 'executive', frequency: 'weekly', period_days: 7, channel_id: '' });

  async function generate(type: string) {
    setBusy(type);
    try {
      const r = await api('/reports', { method: 'POST', body: { type, days } });
      nav(`/reports/${r.id}`);
    } catch (e: any) {
      toast.push({ title: 'Could not generate', body: e.message, kind: 'crit' });
    } finally {
      setBusy('');
    }
  }
  async function addSchedule() {
    await api('/report-schedules', { method: 'POST', body: { type: sch.type, frequency: sch.frequency, period_days: Number(sch.period_days), channel_ids: sch.channel_id ? [sch.channel_id] : [] } });
    toast.push({ title: 'Schedule created', kind: 'ok' });
    reload();
  }
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Reports</h1><p>Generate executive and operational reports, export them as HTML, CSV or JSON, or schedule delivery to your channels.</p></div>
        <div className="chips">{[7, 30, 90].map((n) => <button key={n} className={`chip ${days === n ? 'on' : ''}`} onClick={() => setDays(n)}>{n} days</button>)}</div>
      </div>
      <ErrorBox error={error} />
      <div className="grid g4">
        {(data?.types ?? []).map((t: any) => (
          <div key={t.type} className="card card-pad col" style={{ gap: 8 }}>
            <div className="row"><FileText size={16} color="#7c6af2" /><b>{t.label}</b></div>
            <div className="muted small" style={{ flex: 1 }}>{t.description}</div>
            {can('analyst') && <button className="btn primary sm" disabled={!!busy} onClick={() => generate(t.type)}><Plus size={14} /> {busy === t.type ? 'Generating…' : 'Generate'}</button>}
          </div>
        ))}
      </div>
      <div className="grid g-main" style={{ alignItems: 'start' }}>
        <Card title="Generated reports" pad={false}>
          {loading && !data ? <Loading /> : (data?.items ?? []).length === 0 ? <div className="empty">No reports yet.</div> : data.items.map((r: any) => (
            <Link key={r.id} to={`/reports/${r.id}`} className="list-row" style={{ color: 'inherit' }}><FileText size={16} color="#8b8fa3" /><div style={{ flex: 1 }}><div className="t">{r.title}</div><div className="m">{pretty(r.type)} · {r.params.days ?? ''} days · {timeAgo(r.created_at)} · {r.created_by}</div></div></Link>
          ))}
        </Card>
        <Card title="Scheduled reports" sub="Delivered to the selected channel">
          {(data?.schedules ?? []).map((s: any) => (
            <div key={s.id} className="row small" style={{ padding: '5px 0' }}>
              <div style={{ flex: 1 }}><b>{pretty(s.type)}</b><div className="muted">{pretty(s.frequency)} · last {s.period_days} days{s.last_run_at ? ` · last sent ${timeAgo(s.last_run_at)}` : ''}</div></div>
              {can('admin') && <ConfirmButton className="btn ghost sm" onConfirm={async () => { await api(`/report-schedules/${s.id}`, { method: 'DELETE' }); reload(); }}><Trash2 size={13} /></ConfirmButton>}
            </div>
          ))}
          {(data?.schedules ?? []).length === 0 && <div className="muted small">No schedules.</div>}
          {can('admin') && (
            <div className="col" style={{ gap: 8, marginTop: 12 }}>
              <div className="divider" />
              <div className="grid g2" style={{ gap: 8 }}>
                <select value={sch.type} onChange={(e) => setSch({ ...sch, type: e.target.value })} aria-label="Report type">{(data?.types ?? []).map((t: any) => <option key={t.type} value={t.type}>{t.label}</option>)}</select>
                <select value={sch.frequency} onChange={(e) => setSch({ ...sch, frequency: e.target.value })} aria-label="Frequency"><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select>
              </div>
              <select value={sch.channel_id} onChange={(e) => setSch({ ...sch, channel_id: e.target.value })} aria-label="Delivery channel"><option value="">No channel (store only)</option>{(channels.data?.items ?? []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
              <button className="btn sm" onClick={addSchedule}>Add schedule</button>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

function ReportView({ id }: { id: string }) {
  const { data, error, loading } = useApi<any>(`/reports/${id}`);
  if (loading && !data) return <Loading />;
  if (!data) return <ErrorBox error={error} />;
  const r = data.content;
  return (
    <div className="page">
      <div className="row"><Link to="/reports" className="btn ghost sm"><ArrowLeft size={15} /> Reports</Link><span className="sp" />
        {['html', 'csv', 'json'].map((f) => <button key={f} className="btn sm" onClick={() => download(`/reports/${id}/export?format=${f}`)}><Download size={14} /> {f.toUpperCase()}</button>)}</div>
      <div><h1>{r.title}</h1><p className="muted" style={{ margin: '4px 0 0' }}>{r.organization} · {fmtDateTime(r.period.from)} to {fmtDateTime(r.period.to)} · generated {fmtDateTime(r.generatedAt)}</p></div>
      <div className="grid g4">{r.kpis.map((k: any) => <Kpi key={k.label} label={k.label} value={k.value} hint={k.hint} />)}</div>
      <Card title="Summary"><ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.8 }}>{r.summary.map((s: string, i: number) => <li key={i}>{s}</li>)}</ul></Card>
      {r.sections.map((s: any, i: number) => (
        <Card key={i} title={s.title} pad={s.kind !== 'table'}>
          {s.kind === 'text' && <p style={{ margin: 0 }}>{s.text}</p>}
          {s.kind === 'bars' && (s.rows.length ? <HBars data={s.rows.map((x: any) => ({ name: x.label, value: x.value }))} height={Math.max(120, s.rows.length * 34)} /> : <div className="muted">No data</div>)}
          {s.kind === 'table' && <div className="table-wrap"><table className="tbl"><thead><tr>{s.columns.map((c: string) => <th key={c}>{c}</th>)}</tr></thead><tbody>{s.rows.map((row: any[], ri: number) => <tr key={ri}>{row.map((c, ci) => <td key={ci}>{String(c)}</td>)}</tr>)}</tbody></table></div>}
        </Card>
      ))}
    </div>
  );
}
void Trash2;
