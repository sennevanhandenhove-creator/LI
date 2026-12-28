import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { X, ChevronLeft, ChevronRight } from 'lucide-react';
import { CAT_COLOR, num, pretty } from '../format';

export function SeverityBadge({ severity }: { severity: string }) {
  return <span className={`badge sev-${severity}`}><span className="dot" style={{ background: 'currentColor' }} />{pretty(severity)}</span>;
}
export function StatusBadge({ status }: { status: string }) {
  return <span className={`badge st-${status}`}>{pretty(status)}</span>;
}
export function CategoryBadge({ category }: { category: string }) {
  const c = CAT_COLOR[category] ?? '#8b8fa3';
  return <span className="badge plain" style={{ color: c, borderColor: c + '55', background: c + '14' }}>{pretty(category)}</span>;
}
export function Tag({ children, synthetic }: { children: ReactNode; synthetic?: boolean }) {
  return <span className={`badge ${synthetic ? 'synthetic' : 'plain'}`}>{children}</span>;
}

export function Card({ title, sub, actions, children, pad = true, className = '' }: { title?: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode; pad?: boolean; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <div className="card-head">
          <div><h2>{title}</h2>{sub && <div className="sub">{sub}</div>}</div>
          <div className="row">{actions}</div>
        </div>
      )}
      <div className={pad ? 'card-pad' : ''}>{children}</div>
    </section>
  );
}

export function Kpi({ label, value, hint, icon, color = '#7c6af2' }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode; color?: string }) {
  return (
    <div className="card kpi">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {hint && <div className="hint">{hint}</div>}
      {icon && <div className="icon" style={{ background: color + '1f', color }}>{icon}</div>}
    </div>
  );
}

export function Loading() {
  return <div className="loading"><span className="spinner" /></div>;
}
export function ErrorBox({ error }: { error: string | null }) {
  return error ? <div className="err">{error}</div> : null;
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><div style={{ fontWeight: 600, color: 'var(--text)', marginBottom: 4 }}>{title}</div>{children}</div>;
}

export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total ? (page - 1) * pageSize + 1 : 0;
  return (
    <div className="pager">
      <span>{num(from)}-{num(Math.min(total, page * pageSize))} of {num(total)}</span>
      <div className="row">
        <button className="btn sm icon" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft size={16} /></button>
        <span>Page {page} / {pages}</span>
        <button className="btn sm icon" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page"><ChevronRight size={16} /></button>
      </div>
    </div>
  );
}

export function Modal({ title, onClose, children, footer, width }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="modal-mask" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={width ? { width } : undefined} role="dialog" aria-modal="true">
        <div className="modal-head"><h2>{title}</h2><button className="btn ghost icon" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Drawer({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="drawer-mask" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer">
        <div className="card-head" style={{ position: 'sticky', top: 0, background: 'var(--panel)', zIndex: 2 }}>
          <h2>{title}</h2>
          <button className="btn ghost icon" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="card-pad">{children}</div>
      </aside>
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: ReactNode }[]; value: T; onChange: (t: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => <button key={t.id} role="tab" aria-selected={value === t.id} className={`tab ${value === t.id ? 'on' : ''}`} onClick={() => onChange(t.id)}>{t.label}</button>)}
    </div>
  );
}

export function BarList({ rows, color, format = (s: string) => pretty(s), onClick }: { rows: { name: string; value: number }[]; color?: string; format?: (s: string) => string; onClick?: (name: string) => void }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <div className="muted small">No data</div>;
  return (
    <div>
      {rows.map((r) => (
        <div className="bar-row" key={r.name} style={onClick ? { cursor: 'pointer' } : undefined} onClick={() => onClick?.(r.name)}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={format(r.name)}>{format(r.name)}</span>
          <div className="bar-track"><div className="bar-fill" style={{ width: `${(r.value / max) * 100}%`, background: color }} /></div>
          <span className="muted" style={{ textAlign: 'right' }}>{num(r.value)}</span>
        </div>
      ))}
    </div>
  );
}

export function Field({ label, help, children, full }: { label: ReactNode; help?: ReactNode; children: ReactNode; full?: boolean }) {
  return <label className={`field ${full ? 'full' : ''}`}>{label}{children}{help && <span className="help">{help}</span>}</label>;
}

interface Toast { id: number; title: string; body?: string; kind?: 'crit' | 'ok' | 'info'; href?: string }
const ToastCtx = createContext<{ push: (t: Omit<Toast, 'id'>) => void }>({ push: () => {} });
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children, onNavigate }: { children: ReactNode; onNavigate?: (href: string) => void }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, 'id'>) => {
    const id = Date.now() + Math.random();
    setToasts((x) => [...x.slice(-3), { ...t, id }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), 7000);
  }, []);
  return (
    <ToastCtx.Provider value={{ push }}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind ?? ''}`} onClick={() => { if (t.href) onNavigate?.(t.href); setToasts((x) => x.filter((y) => y.id !== t.id)); }}>
            <div className="tt">{t.title}</div>{t.body && <div className="muted small">{t.body}</div>}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function ConfirmButton({ onConfirm, children, className = 'btn danger sm', message = 'Are you sure?' }: { onConfirm: () => void; children: ReactNode; className?: string; message?: string }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3500);
    return () => clearTimeout(t);
  }, [armed]);
  return <button className={className} onClick={() => (armed ? (setArmed(false), onConfirm()) : setArmed(true))} title={message}>{armed ? 'Click to confirm' : children}</button>;
}
