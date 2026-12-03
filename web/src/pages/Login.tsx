import { useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ApiError, api } from '../api';
import { ThemeToggle, useTheme } from '../components/theme';

export default function Login({ onLogin }: { onLogin: (s: any) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [theme, toggleTheme] = useTheme();
  const navigate = useNavigate();
  const state = (useLocation().state ?? {}) as { next?: string; expired?: boolean };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/auth/login', { method: 'POST', json: { email, password } });
      onLogin(await api('/me'));
      navigate(state.next && state.next !== '/login' ? state.next : '/inbox', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Sign in failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="login">
      <section className="login-form-panel">
        <div style={{ position: 'absolute', top: '1rem', right: '1rem' }}>
          <ThemeToggle theme={theme} onToggle={toggleTheme} />
        </div>
        <div className="login-logo">
          <span className="login-logo-mark" aria-hidden="true">▤</span>
          <span className="login-logo-text">FaxBridge</span>
        </div>

        <h1 className="login-heading">Welcome back</h1>
        <p className="login-sub">
          Store-and-forward document delivery with approval and audit.
        </p>

        {state.expired && (
          <div role="status" className="alert alert-warn">
            <p>Your session expired. Sign in to continue where you left off.</p>
          </div>
        )}

        <form onSubmit={submit} className="login-form">
          <label>
            Email
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="username"
              placeholder="you@institution.co.za"
              required
            />
          </label>

          <label>
            Password
            <span className="pw-wrap">
              <input
                type={showPw ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                placeholder="••••••••"
                required
              />
              <button
                type="button"
                className="pw-toggle"
                onClick={() => setShowPw((v) => !v)}
                aria-label={showPw ? 'Hide password' : 'Show password'}
              >
                {showPw ? 'Hide' : 'Show'}
              </button>
            </span>
          </label>

          {error && <p role="alert" className="error">{error}</p>}

          <button className="btn btn-primary" disabled={busy} style={{ width: '100%' }}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        {import.meta.env.DEV && (
          <p className="login-form-footer">
            Local dev accounts:<br />
            <code>sender@demo.test</code> · <code>approver@demo.test</code> · <code>admin@demo.test</code><br />
            Password: <code>demo1234</code>
          </p>
        )}
      </section>

      <aside className="login-image-panel" aria-hidden="true">
        <div className="login-image-panel-inner">
          <div className="login-image-graphic">
            <svg viewBox="0 0 400 400" fill="none" stroke="currentColor" strokeWidth="1.5">
              <rect x="70" y="90" width="260" height="180" rx="8" />
              <rect x="90" y="70" width="260" height="180" rx="8" opacity=".7" />
              <rect x="110" y="50" width="260" height="180" rx="8" opacity=".4" />
              <line x1="130" y1="130" x2="290" y2="130" />
              <line x1="130" y1="155" x2="270" y2="155" />
              <line x1="130" y1="180" x2="250" y2="180" />
              <line x1="130" y1="205" x2="280" y2="205" />
              <circle cx="310" cy="270" r="34" />
              <path d="M296 270 l10 10 l18 -20" />
            </svg>
          </div>

          <div className="login-panel-branding">
            {/* <p className="panel-brand">FaxBridge</p> */}
            <p className="panel-tagline">
              Turn inbound faxes into clean, approved, auditable data.
            </p>
            <ul className="login-panel-points">
              <li>Nothing delivers without approval</li>
              <li>Retries survive connectivity loss</li>
              <li>Every step recorded, nothing lost</li>
            </ul>
            <p className="login-panel-footnote">
              Delivery is simulated until a real provider is verified.<br />
              Every surface labels it.
            </p>
          </div>
        </div>
      </aside>
    </main>
  );
}