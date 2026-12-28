import { FormEvent, useEffect, useState } from 'react';
import { Eye } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';

export default function Login() {
  const { refresh } = useAuth();
  const [cfg, setCfg] = useState<any>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api('/auth/config').then((c) => { setCfg(c); if (c.adminEmail) setEmail(c.adminEmail); if (c.demoPasswordHint) setPassword(c.demoPasswordHint); }).catch(() => {}); }, []);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/auth/login', { method: 'POST', body: { email, password } });
      await refresh();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="login-wrap">
      <form className="card login-card" onSubmit={submit}>
        <div className="brand" style={{ padding: 0 }}><div className="brand-mark"><Eye size={18} color="#fff" /></div>Umbra</div>
        <h1>Sign in</h1>
        <p className="muted" style={{ margin: '0 0 20px' }}>Dark web monitoring for your organisation.</p>
        <div className="col" style={{ gap: 14 }}>
          <label className="field">Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus required /></label>
          <label className="field">Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
          {error && <div className="err">{error}</div>}
          <button className="btn primary" disabled={busy} style={{ justifyContent: 'center' }}>{busy ? 'Signing in…' : 'Sign in'}</button>
          {cfg?.demo && <div className="note small">Demo mode: the form is pre-filled with the seeded administrator. All indexed data is synthetic.</div>}
        </div>
      </form>
    </div>
  );
}
