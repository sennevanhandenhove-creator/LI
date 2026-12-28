import { useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { Activity, BarChart3, Bell, ClipboardList, Eye, FileText, KeyRound, LayoutDashboard, LogOut, Radar, Radio, Search, Settings as SettingsIcon, ShieldAlert, Skull, Users } from 'lucide-react';
import { AuthProvider, useAuth } from './auth';
import { ToastProvider, useToast } from './components/ui';
import { api } from './api';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Alerts from './pages/Alerts';
import AlertDetail from './pages/AlertDetail';
import Exposures from './pages/Exposures';
import Assets from './pages/Assets';
import SearchPage from './pages/Search';
import Sources from './pages/Sources';
import Actors from './pages/Actors';
import Ransomware from './pages/Ransomware';
import Response from './pages/Response';
import Reports from './pages/Reports';
import SettingsPage from './pages/Settings';

function Shell() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    api('/dashboard?days=7').then((d: any) => setOpen(d.kpis.criticalOpen)).catch(() => {});
    const es = new EventSource('/api/v1/stream');
    es.onmessage = (m) => {
      const ev = JSON.parse(m.data);
      if (ev.type === 'alert.created') {
        toast.push({ title: `New ${ev.alert.severity} alert`, body: ev.alert.title, kind: ev.alert.severity === 'critical' ? 'crit' : 'info', href: `/alerts/${ev.alert.id}` });
        setOpen((n) => (n ?? 0) + (['critical', 'high'].includes(ev.alert.severity) ? 1 : 0));
      }
    };
    return () => es.close();
  }, [toast]);

  const L = ({ to, icon, children, count }: { to: string; icon: React.ReactNode; children: React.ReactNode; count?: number | null }) => (
    <NavLink to={to} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>{icon}<span>{children}</span>{count ? <span className="count">{count}</span> : null}</NavLink>
  );

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><Eye size={18} color="#fff" /></div>Umbra</div>
        <L to="/" icon={<LayoutDashboard size={17} />}>Dashboard</L>
        <div className="nav-label">Detect</div>
        <L to="/alerts" icon={<Bell size={17} />} count={open}>Alerts</L>
        <L to="/exposures" icon={<KeyRound size={17} />}>Exposures</L>
        <L to="/search" icon={<Search size={17} />}>Dark web search</L>
        <L to="/ransomware" icon={<Skull size={17} />}>Ransomware</L>
        <L to="/actors" icon={<Users size={17} />}>Threat actors</L>
        <div className="nav-label">Respond</div>
        <L to="/response" icon={<ShieldAlert size={17} />}>Takedown &amp; recovery</L>
        <L to="/reports" icon={<FileText size={17} />}>Reports</L>
        <div className="nav-label">Configure</div>
        <L to="/assets" icon={<Radar size={17} />}>Watchlist</L>
        <L to="/sources" icon={<Radio size={17} />}>Sources</L>
        <L to="/settings" icon={<SettingsIcon size={17} />}>Settings</L>
        <div className="sidebar-foot">
          <div className="row" style={{ marginBottom: 6 }}><span className="live-dot" /> Live monitoring</div>
          <div style={{ color: 'var(--text)', fontWeight: 600 }}>{user?.name}</div>
          <div className="row"><span className="faint">{user?.role}</span><span className="sp" /><button className="btn ghost sm" onClick={() => logout()} title="Sign out"><LogOut size={14} /> Sign out</button></div>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <form className="search-box" onSubmit={(e) => { e.preventDefault(); if (q.trim()) nav(`/search?q=${encodeURIComponent(q.trim())}`); }}>
            <Search size={16} />
            <input aria-label="Search the dark web index" placeholder="Search indexed sources: domain:example.com, email:, iban:, bin:, ssn:, ip:, hash:" value={q} onChange={(e) => setQ(e.target.value)} />
          </form>
          <span className="sp" />
          <span className="badge synthetic" title="Seeded demo data is synthetic. No real stolen data is included."><Activity size={12} /> Demo data</span>
        </header>
        <main className="content">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/alerts" element={<Alerts />} />
            <Route path="/alerts/:id" element={<AlertDetail />} />
            <Route path="/exposures" element={<Exposures />} />
            <Route path="/assets" element={<Assets />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/sources" element={<Sources />} />
            <Route path="/actors" element={<Actors />} />
            <Route path="/actors/:id" element={<Actors />} />
            <Route path="/ransomware" element={<Ransomware />} />
            <Route path="/response" element={<Response />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/reports/:id" element={<Reports />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}

function Gate() {
  const { user, loading } = useAuth();
  const nav = useNavigate();
  if (loading) return <div className="login-wrap"><span className="spinner" /></div>;
  if (!user) return <Login />;
  return <ToastProvider onNavigate={(h) => nav(h)}><Shell /></ToastProvider>;
}

export default function App() {
  return <AuthProvider><Gate /></AuthProvider>;
}
void BarChart3; void ClipboardList;
