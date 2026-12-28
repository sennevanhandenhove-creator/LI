import { useState } from 'react';
import { api, useApi } from '../api';
import { useAuth } from '../auth';
import { Card, Empty, ErrorBox, Field, Loading, Modal, StatusBadge, Tag } from '../components/ui';
import { fmtDateTime, pretty, timeAgo } from '../format';

const COLUMNS: [string, string][] = [['draft', 'Draft'], ['submitted', 'Submitted'], ['in_progress', 'In progress'], ['completed', 'Completed']];
const KIND_LABEL: Record<string, string> = { takedown: 'Takedown', reacquire_logs: 'Log recovery', actor_engagement: 'Actor engagement' };
const PRIO: Record<string, string> = { critical: 'sev-critical', high: 'sev-high', medium: 'sev-medium', low: 'sev-low' };

export default function Response() {
  const [kind, setKind] = useState('');
  const { data, error, loading, reload } = useApi<any>(`/requests${kind ? `?kind=${kind}` : ''}`);
  const [open, setOpen] = useState<string | null>(null);
  const items: any[] = data?.items ?? [];
  const closed = items.filter((r) => r.status === 'rejected' || r.status === 'cancelled');
  return (
    <div className="page">
      <div className="page-head"><div><h1>Takedown &amp; recovery</h1><p>Track requests to remove listings, recover stolen logs and engage threat actors. Requests are created from an alert.</p></div></div>
      <div className="chips">
        <button className={`chip ${kind === '' ? 'on' : ''}`} onClick={() => setKind('')}>All</button>
        {Object.entries(KIND_LABEL).map(([k, l]) => <button key={k} className={`chip ${kind === k ? 'on' : ''}`} onClick={() => setKind(k)}>{l}</button>)}
      </div>
      <div className="note small">Umbra manages the workflow, notice templates and audit trail. Submission to hosting providers and analyst-mediated engagement happen outside the platform; record their progress here.</div>
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : (
        <div className="kanban">
          {COLUMNS.map(([s, label]) => {
            const col = items.filter((r) => r.status === s);
            return (
              <div key={s} className="kcol">
                <div className="kcol-head"><b>{label}</b><span className="muted">{col.length}</span></div>
                {col.length === 0 && <div className="faint small" style={{ padding: 8 }}>Nothing here</div>}
                {col.map((r) => (
                  <div key={r.id} className="card card-pad kcard" onClick={() => setOpen(r.id)}>
                    <div className="row" style={{ marginBottom: 6 }}><Tag>{KIND_LABEL[r.kind]}</Tag><span className="sp" /><span className={`badge ${PRIO[r.priority]}`}>{r.priority}</span></div>
                    <div style={{ fontWeight: 600, lineHeight: 1.3 }}>{r.title}</div>
                    <div className="faint small" style={{ marginTop: 6 }}>#{r.number}{r.alert_number ? ` · DWM-${r.alert_number}` : ''} · {r.target_host ?? '-'} · {timeAgo(r.updated_at)}</div>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}
      {closed.length > 0 && <Card title="Rejected & cancelled" pad={false}>{closed.map((r) => <div key={r.id} className="list-row" onClick={() => setOpen(r.id)}><div style={{ flex: 1 }}><div className="t">{r.title}</div><div className="m">#{r.number} · {KIND_LABEL[r.kind]}</div></div><StatusBadge status={r.status} /></div>)}</Card>}
      {!loading && items.length === 0 && <Card><Empty title="No requests yet">Open an alert and choose a response action to create one.</Empty></Card>}
      {open && <RequestModal id={open} onClose={() => setOpen(null)} onChanged={reload} />}
    </div>
  );
}

function RequestModal({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { data, reload } = useApi<any>(`/requests/${id}`);
  const { can } = useAuth();
  const [comment, setComment] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [err, setErr] = useState('');
  if (!data) return <Modal title="Loading…" onClose={onClose}><Loading /></Modal>;
  const { request: r, events, transitions } = data;
  async function patch(body: Record<string, unknown>) {
    setErr('');
    try {
      await api(`/requests/${id}`, { method: 'PATCH', body });
      setComment('');
      reload();
      onChanged();
    } catch (e: any) {
      setErr(e.message);
    }
  }
  const LABEL: Record<string, string> = { submitted: 'Mark as submitted', in_progress: 'Mark in progress', completed: 'Mark completed', rejected: 'Mark rejected', cancelled: 'Cancel request', draft: 'Reopen as draft' };
  return (
    <Modal title={`#${r.number} · ${r.title}`} onClose={onClose} width={760}>
      <div className="row wrap" style={{ marginBottom: 12 }}><StatusBadge status={r.status} /><Tag>{KIND_LABEL[r.kind]}</Tag><span className={`badge ${PRIO[r.priority]}`}>{r.priority}</span>{r.alert_number && <span className="muted small">Alert DWM-{r.alert_number}</span>}<span className="sp" /><span className="faint small">Created {fmtDateTime(r.created_at)} by {r.created_by}</span></div>
      <dl className="kv"><dt>Target</dt><dd className="mono">{r.target_url ?? '-'}</dd><dt>Provider</dt><dd>{r.provider ?? <span className="faint">not set</span>}</dd>{r.reason && <><dt>Reason</dt><dd>{r.reason}</dd></>}</dl>
      <Field label={r.kind === 'takedown' ? 'Notice to send to the provider' : 'Briefing'}>
        <textarea className="mono" style={{ minHeight: 190 }} value={notice ?? r.notice ?? ''} onChange={(e) => setNotice(e.target.value)} readOnly={!can('analyst')} />
      </Field>
      {notice !== null && notice !== r.notice && <button className="btn sm" style={{ marginTop: 8 }} onClick={() => patch({ notice }).then(() => setNotice(null))}>Save notice</button>}
      {can('analyst') && (
        <div style={{ marginTop: 16 }}>
          <Field label="Comment / outcome"><input type="text" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="e.g. Sent to abuse@provider.example, ticket 48211" /></Field>
          <div className="row wrap" style={{ marginTop: 10 }}>
            {transitions.map((t: string) => <button key={t} className={`btn ${t === 'completed' || t === 'submitted' ? 'primary' : ''}`} onClick={() => patch({ status: t, comment: comment || undefined })}>{LABEL[t]}</button>)}
            {comment && <button className="btn ghost" onClick={() => patch({ comment })}>Add note only</button>}
          </div>
        </div>
      )}
      {err && <div className="err" style={{ marginTop: 10 }}>{err}</div>}
      <div className="divider" style={{ margin: '16px 0' }} />
      <div className="timeline">{events.map((e: any) => <div key={e.id} className="tl-item"><div className="tl-dot" /><div><div className="small"><b>{e.actor}</b> <span className="muted">{pretty(e.type)}</span></div>{e.body && <div className="small">{e.body}</div>}<div className="faint small">{fmtDateTime(e.at)}</div></div></div>)}</div>
    </Modal>
  );
}
