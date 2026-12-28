import type { Db } from './db.js';
import { getSetting } from './db.js';
import { id as mkid } from './util.js';

export interface DirectoryUser {
  id: string;
  upn: string;
  displayName: string;
  department?: string | null;
  jobTitle?: string | null;
  accountEnabled: boolean;
  riskLevel: string;
  mfaEnrolled: boolean;
  activeSessions: number;
  lastSignIn?: string | null;
  passwordResetRequired: boolean;
}

export type IdentityAction = 'lookup' | 'revoke_sessions' | 'force_password_reset' | 'disable_account';

export interface IdentitySettings {
  mode: 'mock' | 'graph';
  tenantId?: string;
  clientId?: string;
  clientSecret?: string;
}

export interface IdentityResult {
  email: string;
  found: boolean;
  user?: DirectoryUser;
  performed?: IdentityAction;
  message: string;
}

export function identitySettings(db: Db): IdentitySettings {
  return getSetting<IdentitySettings>(db, 'identity', { mode: 'mock' });
}

function rowToUser(r: any): DirectoryUser {
  return { id: r.id, upn: r.upn, displayName: r.display_name, department: r.department, jobTitle: r.job_title, accountEnabled: !!r.account_enabled, riskLevel: r.risk_level, mfaEnrolled: !!r.mfa_enrolled, activeSessions: r.active_sessions, lastSignIn: r.last_sign_in, passwordResetRequired: !!r.password_reset_required };
}

async function graphToken(s: IdentitySettings, f: typeof fetch): Promise<string> {
  const res = await f(`https://login.microsoftonline.com/${encodeURIComponent(s.tenantId ?? '')}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: s.clientId ?? '', client_secret: s.clientSecret ?? '', scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Entra ID token request failed (HTTP ${res.status})`);
  return ((await res.json()) as any).access_token;
}

async function graphAction(s: IdentitySettings, email: string, action: IdentityAction, f: typeof fetch): Promise<IdentityResult> {
  const token = await graphToken(s, f);
  const h = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const base = 'https://graph.microsoft.com/v1.0';
  const ur = await f(`${base}/users/${encodeURIComponent(email)}?$select=id,userPrincipalName,displayName,department,jobTitle,accountEnabled,signInActivity`, { headers: h, signal: AbortSignal.timeout(20_000) });
  if (ur.status === 404) return { email, found: false, message: 'User not found in Entra ID' };
  if (!ur.ok) throw new Error(`Graph user lookup failed (HTTP ${ur.status})`);
  const u = (await ur.json()) as any;
  let risk = 'none';
  const rr = await f(`${base}/identityProtection/riskyUsers/${u.id}`, { headers: h, signal: AbortSignal.timeout(20_000) });
  if (rr.ok) risk = ((await rr.json()) as any).riskLevel ?? 'none';
  const user: DirectoryUser = { id: u.id, upn: u.userPrincipalName, displayName: u.displayName, department: u.department, jobTitle: u.jobTitle, accountEnabled: !!u.accountEnabled, riskLevel: risk, mfaEnrolled: true, activeSessions: 0, lastSignIn: u.signInActivity?.lastSignInDateTime ?? null, passwordResetRequired: false };
  if (action === 'revoke_sessions') {
    const r = await f(`${base}/users/${u.id}/revokeSignInSessions`, { method: 'POST', headers: h, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`revokeSignInSessions failed (HTTP ${r.status})`);
    return { email, found: true, user, performed: action, message: 'Sign-in sessions revoked via Microsoft Graph' };
  }
  if (action === 'force_password_reset') {
    const r = await f(`${base}/users/${u.id}`, { method: 'PATCH', headers: h, body: JSON.stringify({ passwordProfile: { forceChangePasswordNextSignIn: true } }), signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`password reset flag failed (HTTP ${r.status})`);
    return { email, found: true, user, performed: action, message: 'User must change password at next sign-in' };
  }
  if (action === 'disable_account') {
    const r = await f(`${base}/users/${u.id}`, { method: 'PATCH', headers: h, body: JSON.stringify({ accountEnabled: false }), signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`disable account failed (HTTP ${r.status})`);
    return { email, found: true, user: { ...user, accountEnabled: false }, performed: action, message: 'Account disabled' };
  }
  return { email, found: true, user, message: 'Verified in Entra ID' };
}

export async function runIdentityAction(db: Db, email: string, action: IdentityAction, f: typeof fetch = fetch): Promise<IdentityResult> {
  const s = identitySettings(db);
  if (s.mode === 'graph' && s.tenantId && s.clientId && s.clientSecret) return graphAction(s, email, action, f);
  const row = db.prepare('SELECT * FROM identity_users WHERE upn = ? COLLATE NOCASE').get(email) as any;
  if (!row) return { email, found: false, message: 'No matching user in the (mock) directory' };
  switch (action) {
    case 'revoke_sessions':
      db.prepare('UPDATE identity_users SET active_sessions = 0 WHERE id = ?').run(row.id);
      return { email, found: true, user: rowToUser({ ...row, active_sessions: 0 }), performed: action, message: `Revoked ${row.active_sessions} active sign-in session(s)` };
    case 'force_password_reset':
      db.prepare('UPDATE identity_users SET password_reset_required = 1, risk_level = ? WHERE id = ?').run('none', row.id);
      return { email, found: true, user: rowToUser({ ...row, password_reset_required: 1, risk_level: 'none' }), performed: action, message: 'User must change password at next sign-in' };
    case 'disable_account':
      db.prepare('UPDATE identity_users SET account_enabled = 0, active_sessions = 0 WHERE id = ?').run(row.id);
      return { email, found: true, user: rowToUser({ ...row, account_enabled: 0, active_sessions: 0 }), performed: action, message: 'Account disabled' };
    default:
      return { email, found: true, user: rowToUser(row), message: 'Verified in directory' };
  }
}

export function seedIdentityUser(db: Db, u: { upn: string; displayName: string; department?: string; jobTitle?: string; risk?: string; sessions?: number }) {
  db.prepare('INSERT OR IGNORE INTO identity_users(id, upn, display_name, department, job_title, risk_level, active_sessions, last_sign_in) VALUES(?,?,?,?,?,?,?,?)').run(
    mkid('usr_'), u.upn, u.displayName, u.department ?? null, u.jobTitle ?? null, u.risk ?? 'none', u.sessions ?? 1, new Date(Date.now() - 3600_000 * 5).toISOString(),
  );
}
