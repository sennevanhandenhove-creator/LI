import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Bell, Cookie, MessageSquare, Send, ShieldCheck, UserX } from 'lucide-react';
import { api, useApi } from '../api';
import { useAuth } from '../auth';
import { Card, CategoryBadge, Empty, ErrorBox, Field, Loading, Modal, SeverityBadge, StatusBadge, Tag, useToast } from '../components/ui';
import { SEV_COLOR, defang, fmtDateTime, pretty, timeAgo } from '../format';

const STATUS_ACTIONS: [string, string][] = [['in_review', 'Start review'], ['escalated', 'Escalate'], ['resolved', 'Resolve'], ['false_positive', 'False positive']];
const REQ_KINDS: Record<string, { label: string; help: string }> = {
  takedown: { label: 'Takedown request', help: 'Ask the hosting provider, registrar or platform to remove the listing.' },
  reacquire_logs: { label: 'Recover stealer logs', help: 'Open an analyst-mediated workflow to obtain the logs through an authorised channel.' },
  actor_engagement: { label: 'Engage threat actor', help: 'Brief analysts to anonymously verify the claim. No automated contact is made.' },
};

export default function AlertDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<any>(`/alerts/${id}`);
  const meta = useApi<any>('/alerts-meta');
  const channels = useApi<any>('/channels');
  const [comment, setComment] = useState('');
  const [reqKind, setReqKind] = useState<string | null>(null);
  const [identity, setIdentity] = useState<any[] | null>(null);
  const [busy, setBusy] = useState(false);

  if (loading && !data) return <Loading />;
  if (!data) return <ErrorBox error={error} />;
  const { alert: a, item, credentials, cards, victim, indicators, actor, events, requests, deliveries } = data;
  const color = SEV_COLOR[a.severity];

  async function patch(body: Record<string, unknown>) {
    await api(`/alerts/${a.id}`, { method: 'PATCH', body });
    reload();
  }
  async function addComment() {
    if (!comment.trim()) return;
    await api(`/alerts/${a.id}/comments`, { method: 'POST', body: { body: comment } });
    setComment('');
    reload();
  }
  async function identityAction(action: string) {
    setBusy(true);
    try {
      const r = await api(`/alerts/${a.id}/identity`, { method: 'POST', body: { action } });
      setIdentity(r.results);
      if (action !== 'lookup') toast.push({ title: 'Identity action completed', body: r.results.map((x: any) => x.message).join(' · '), kind: 'ok' });
      reload();
    } catch (e: any) {
      toast.push({ title: 'Identity action failed', body: e.message, kind: 'crit' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <div className="row"><button className="btn ghost sm" onClick={() => nav(-1)}><ArrowLeft size={15} /> Back</button></div>
      <div className="row" style={{ alignItems: 'flex-start', gap: 18 }}>
        <div className="score-ring" style={{ color, borderColor: color }} title="Risk score">{a.score}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="row wrap" style={{ marginBottom: 6 }}><SeverityBadge severity={a.severity} /><StatusBadge status={a.status} /><CategoryBadge category={a.category} /><span className="muted">DWM-{a.number}</span>{item?.synthetic ? <Tag synthetic>Synthetic</Tag> : null}</div>
          <h1 style={{ lineHeight: 1.25 }}>{a.title}</h1>
          <div className="muted" style={{ marginTop: 4 }}>Raised {fmtDateTime(a.created_at)} · Asset <b style={{ color: 'var(--text)' }}>{a.asset_label || a.asset_value}</b> ({pretty(a.asset_type)})</div>
        </div>
      </div>

      <div className="grid g-main" style={{ alignItems: 'start' }}>
        <div className="col" style={{ gap: 16 }}>
          <Card title="Why this alert fired">
            <p style={{ margin: '0 0 12px' }}>{a.summary}</p>
            {a.matched.map((h: any, i: number) => (
              <div key={i} className="quote" style={{ marginBottom: 8 }}><span className="badge plain" style={{ marginRight: 8 }}>{h.field}</span>
                {highlight(h.snippet, h.term)}</div>
            ))}
            <div className="divider" style={{ margin: '14px 0' }} />
            <div className="muted small" style={{ marginBottom: 6 }}>Score breakdown</div>
            {a.score_breakdown.map((b: any, i: number) => (
              <div key={i} className="row small" style={{ padding: '2px 0' }}><span>{b.label}</span><span className="sp" /><b style={{ color: b.delta < 0 ? 'var(--ok)' : 'var(--text)' }}>{b.delta > 0 ? '+' : ''}{b.delta}</b></div>
            ))}
          </Card>

          {item && (
            <Card title="Source item" sub={`${item.source_name} · ${pretty(item.kind)}`}>
              <dl className="kv" style={{ margin: 0 }}>
                <dt>Title</dt><dd>{item.title}</dd>
                <dt>Author</dt><dd>{actor ? <Link to={`/actors/${actor.id}`}>{actor.handle}</Link> : item.author ?? <span className="faint">anonymous</span>}{actor && <span className="muted"> · risk {actor.risk} · {pretty(actor.kind)}</span>}</dd>
                <dt>Published</dt><dd>{fmtDateTime(item.published_at)}</dd>
                <dt>Location</dt><dd className="mono">{defang(item.url)} {item.source_onion ? <Tag>onion</Tag> : null}</dd>
              </dl>
              <div className="divider" style={{ margin: '14px 0' }} />
              <div className="muted small" style={{ marginBottom: 6 }}>Captured listing snapshot</div>
              <img src={`/api/v1/items/${item.id}/snapshot.svg`} alt="Snapshot of the captured listing" style={{ width: '100%', borderRadius: 10, border: '1px solid var(--line)' }} />
              {indicators.length > 0 && (<><div className="muted small" style={{ margin: '14px 0 6px' }}>Indicators ({indicators.length})</div><div className="chips">{indicators.slice(0, 24).map((i: any, k: number) => <span key={k} className="badge plain mono" title={i.type}>{i.type}: {i.value.length > 40 ? i.value.slice(0, 38) + '…' : i.value}</span>)}</div></>)}
            </Card>
          )}

          {victim && (
            <Card title="Ransomware leak-site posting">
              <dl className="kv" style={{ margin: 0 }}>
                <dt>Victim</dt><dd>{victim.victim} <span className="muted">({victim.domain})</span></dd><dt>Group</dt><dd>{victim.group_name}</dd><dt>Sector / country</dt><dd>{victim.sector} · {victim.country}</dd>
                <dt>Claimed data</dt><dd>{victim.data_size ?? '-'}</dd><dt>Claim URL</dt><dd className="mono">{defang(victim.claim_url)}</dd>
              </dl>
            </Card>
          )}

          {credentials.length > 0 && (
            <Card title={`Credentials in this exposure (${credentials.length})`} sub={data.credentialDisplay === 'masked' ? 'Passwords are masked per your data-handling policy' : 'Clear-text display enabled by policy - access is audited'} pad={false}
              actions={can('analyst') && data.identityCandidates.length > 0 ? <span className="badge st-new">{data.identityCandidates.length} org accounts</span> : null}>
              <div className="table-wrap" style={{ maxHeight: 340 }}>
                <table className="tbl">
                  <thead><tr><th>Account</th><th>Service</th><th>Password</th><th>Session</th><th>Stealer</th><th>Identity</th></tr></thead>
                  <tbody>
                    {credentials.map((c: any) => (
                      <tr key={c.id}>
                        <td>{c.email ?? c.username}{data.identityCandidates.includes(c.email) && <span className="badge st-new" style={{ marginLeft: 6 }}>org</span>}</td>
                        <td className="muted">{c.domain}</td>
                        <td>{c.has_password ? <span className="pw">{c.password}</span> : <span className="faint">-</span>}</td>
                        <td>{c.has_cookies ? <span className="badge sev-high"><Cookie size={11} /> {c.cookie_count} cookies</span> : <span className="faint">-</span>}</td>
                        <td className="muted">{c.stealer_family ?? '-'}</td>
                        <td><StatusBadge status={c.identity_status === 'unchecked' ? 'pending' : c.identity_status === 'not_found' ? 'failed' : 'ok'} /> <span className="faint small">{pretty(c.identity_status)}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          {cards.length > 0 && (
            <Card title={`Payment cards (${cards.length})`} sub="Only BIN and last four digits are stored" pad={false}>
              <table className="tbl"><thead><tr><th>Card</th><th>Brand</th><th>Issuer</th><th>Country</th><th>Expiry</th><th>CVV</th><th>Price</th></tr></thead>
                <tbody>{cards.map((c: any) => <tr key={c.id}><td className="mono">{c.bin}******{c.last4}</td><td>{c.brand}</td><td>{c.issuer}</td><td>{c.country}</td><td>{c.expiry}</td><td>{c.has_cvv ? 'yes' : 'no'}</td><td>{c.price ? `$${c.price}` : '-'}</td></tr>)}</tbody></table>
            </Card>
          )}
        </div>

        <div className="col" style={{ gap: 16 }}>
          {can('analyst') && (
            <Card title="Triage">
              <div className="grid g2" style={{ gap: 8 }}>
                {STATUS_ACTIONS.map(([s, l]) => <button key={s} className={`btn ${a.status === s ? 'primary' : ''}`} disabled={a.status === s} onClick={() => patch({ status: s })}>{l}</button>)}
              </div>
              {a.status !== 'new' && <button className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => patch({ status: 'new' })}>Reopen as new</button>}
              <div style={{ marginTop: 12 }}>
                <Field label="Assignee">
                  <select value={a.assignee_id ?? ''} onChange={(e) => patch({ assignee_id: e.target.value || null })}>
                    <option value="">Unassigned</option>
                    {(meta.data?.users ?? []).filter((u: any) => u.role !== 'viewer').map((u: any) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                </Field>
              </div>
              <div style={{ marginTop: 12 }}>
                <Field label="Severity override"><select value={a.severity} onChange={(e) => patch({ severity: e.target.value })}>{['critical', 'high', 'medium', 'low', 'info'].map((s) => <option key={s} value={s}>{pretty(s)}</option>)}</select></Field>
              </div>
            </Card>
          )}

          {can('analyst') && (
            <Card title="Respond">
              <div className="col" style={{ gap: 8 }}>
                {Object.entries(REQ_KINDS).map(([k, v]) => (
                  <button key={k} className="btn" style={{ justifyContent: 'flex-start' }} onClick={() => setReqKind(k)} title={v.help}><ShieldCheck size={15} /> {v.label}</button>
                ))}
                {(channels.data?.items ?? []).filter((c: any) => c.enabled).length > 0 && (
                  <select defaultValue="" onChange={async (e) => { if (!e.target.value) return; await api(`/alerts/${a.id}/notify`, { method: 'POST', body: { channel_id: e.target.value } }); toast.push({ title: 'Sent to integration', kind: 'ok' }); e.target.value = ''; reload(); }} aria-label="Send to channel">
                    <option value="">Send to integration…</option>
                    {channels.data.items.filter((c: any) => c.enabled).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                )}
              </div>
              {requests.length > 0 && <><div className="divider" style={{ margin: '12px 0' }} />{requests.map((r: any) => <div key={r.id} className="row small" style={{ padding: '3px 0' }}><Link to="/response">#{r.number}</Link><span className="muted">{pretty(r.kind)}</span><span className="sp" /><StatusBadge status={r.status} /></div>)}</>}
            </Card>
          )}

          {data.identityCandidates.length > 0 && can('analyst') && (
            <Card title="Identity remediation" sub="Entra ID / Active Directory">
              <div className="muted small" style={{ marginBottom: 8 }}>{data.identityCandidates.length} organisation account(s) found in this exposure.</div>
              <div className="col" style={{ gap: 8 }}>
                <button className="btn" disabled={busy} onClick={() => identityAction('lookup')}><UserX size={15} /> Verify accounts</button>
                <button className="btn" disabled={busy} onClick={() => identityAction('revoke_sessions')}>Revoke sign-in sessions</button>
                <button className="btn" disabled={busy} onClick={() => identityAction('force_password_reset')}>Force password reset</button>
              </div>
              {identity && (
                <div style={{ marginTop: 12 }}>
                  {identity.map((r: any) => (
                    <div key={r.email} className="quote" style={{ marginBottom: 6 }}>
                      <b style={{ color: 'var(--text)' }}>{r.email}</b>
                      {r.user ? <div className="small">{r.user.displayName} · {r.user.jobTitle ?? r.user.department} · risk {r.user.riskLevel} · {r.user.activeSessions} active session(s){r.user.accountEnabled ? '' : ' · disabled'}</div> : null}
                      <div className="small">{r.message}</div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          <Card title="Activity" pad={false}>
            <div className="card-pad">
              <div className="timeline">
                {events.map((e: any) => (
                  <div key={e.id} className="tl-item">
                    <div className="tl-dot">{e.type === 'comment' ? <MessageSquare size={13} /> : e.type === 'notify' ? <Send size={13} /> : <Bell size={13} />}</div>
                    <div><div className="small"><b>{e.actor}</b> <span className="muted">{timelineText(e)}</span></div>{e.body && e.type !== 'status_change' && <div className="small" style={{ marginTop: 2 }}>{e.body}</div>}{e.type === 'status_change' && e.body && <div className="small muted">{e.body}</div>}<div className="faint small">{timeAgo(e.at)}</div></div>
                  </div>
                ))}
              </div>
              {can('analyst') && (
                <div style={{ marginTop: 6 }}>
                  <textarea placeholder="Add a comment for the next analyst…" value={comment} onChange={(e) => setComment(e.target.value)} aria-label="Comment" />
                  <button className="btn primary sm" style={{ marginTop: 8 }} onClick={addComment} disabled={!comment.trim()}>Comment</button>
                </div>
              )}
            </div>
          </Card>

          {deliveries.length > 0 && (
            <Card title="Notifications sent" pad={false}>
              {deliveries.map((d: any) => <div key={d.id} className="list-row" style={{ cursor: 'default' }}><div style={{ flex: 1 }}><div className="t small">{d.channel_name}</div><div className="m">{timeAgo(d.created_at)}{d.error ? ` · ${d.error}` : ''}</div></div><StatusBadge status={d.status} /></div>)}
            </Card>
          )}
          {!events.length && <Empty title="No activity" />}
        </div>
      </div>

      {reqKind && <RequestModal kind={reqKind} alert={a} item={item} onClose={() => setReqKind(null)} onDone={() => { setReqKind(null); reload(); }} />}
    </div>
  );
}

function timelineText(e: any) {
  const m = e.meta ?? {};
  switch (e.type) {
    case 'created': return 'raised this alert';
    case 'status_change': return `changed status ${pretty(m.from)} → ${pretty(m.to)}`;
    case 'assign': return e.body?.toLowerCase();
    case 'severity_change': return 'changed severity';
    case 'comment': return 'commented';
    case 'notify': return 'sent a notification';
    case 'request': return e.body;
    case 'identity_action': return e.body;
    default: return e.type;
  }
}

function highlight(text: string, term: string) {
  if (!term) return text;
  const idx = text.toLowerCase().indexOf(term.toLowerCase());
  if (idx < 0) return text;
  return <>{text.slice(0, idx)}<mark>{text.slice(idx, idx + term.length)}</mark>{text.slice(idx + term.length)}</>;
}

function RequestModal({ kind, alert, item, onClose, onDone }: { kind: string; alert: any; item: any; onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState(alert.title);
  const [target, setTarget] = useState(item?.url ?? '');
  const [reason, setReason] = useState('');
  const [priority, setPriority] = useState(alert.severity === 'critical' ? 'critical' : 'high');
  const [err, setErr] = useState('');
  async function submit() {
    try {
      await api('/requests', { method: 'POST', body: { kind, alert_id: alert.id, title, target_url: target || null, reason: reason || null, priority } });
      onDone();
    } catch (e: any) {
      setErr(e.message);
    }
  }
  return (
    <Modal title={REQ_KINDS[kind].label} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={submit}>Create draft</button></>}>
      <p className="muted" style={{ marginTop: 0 }}>{REQ_KINDS[kind].help} The request is created as a draft; a notice template is generated that you can edit before submission.</p>
      <div className="form-grid">
        <Field label="Title" full><input type="text" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Target URL" full><input type="text" value={target} onChange={(e) => setTarget(e.target.value)} /></Field>
        <Field label="Priority"><select value={priority} onChange={(e) => setPriority(e.target.value)}>{['critical', 'high', 'medium', 'low'].map((p) => <option key={p}>{p}</option>)}</select></Field>
        <Field label="Reason / context" full><textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why should this be removed or investigated?" /></Field>
      </div>
      {err && <div className="err" style={{ marginTop: 12 }}>{err}</div>}
    </Modal>
  );
}
