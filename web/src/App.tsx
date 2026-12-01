import { createContext, useContext, useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ApiError, api, setUnauthorizedHandler, useOnline, type User } from './api';
import { Skeleton } from './components/ui';
import DocumentDetail from './pages/DocumentDetail';
import Documents from './pages/Documents';
import Inbox from './pages/Inbox';
import Login from './pages/Login';
import NewDocument from './pages/NewDocument';
import Verify from './pages/Verify';

// ── Theme ────────────────────────────────────────────────────────────────────
type Theme = 'light' | 'dark';
const STORAGE_KEY = 'fb-theme';

function getInitialTheme(): Theme {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch { /* storage blocked */ }
  return 'light'; // default
}

function applyTheme(theme: Theme) {
  document.documentElement.setAttribute('data-theme', theme);
  document.querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theme === 'dark' ? '#1a1d20' : '#0f766e');
}

function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);

  // Apply on mount and whenever theme changes
  useEffect(() => {
    applyTheme(theme);
    try { localStorage.setItem(STORAGE_KEY, theme); } catch { /* ignore */ }
  }, [theme]);

  const toggle = () => setTheme((t) => (t === 'light' ? 'dark' : 'light'));
  return [theme, toggle];
}

// ── Session context ──────────────────────────────────────────────────────────
interface Session {
  user: User;
  provider: { name: string; simulated: boolean };
}
const SessionCtx = createContext<{ session: Session; logout: () => Promise<void> } | null>(null);
export const useSession = () => useContext(SessionCtx)!;

// ── App ──────────────────────────────────────────────────────────────────────
export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(true);
  const [navOpen, setNavOpen] = useState(false);
  const [theme, toggleTheme] = useTheme();

  const location = useLocation();
  const navigate = useNavigate();
  const online = useOnline();

  // Close mobile drawer on route change
  useEffect(() => { setNavOpen(false); }, [location.pathname]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setSession(null);
      navigate('/login', { state: { next: location.pathname, expired: true }, replace: true });
    });
  });

  useEffect(() => {
    api<Session>('/me', { quiet: true })
      .then(setSession)
      .catch((e) => {
        if (!(e instanceof ApiError && e.status === 401)) console.warn(e);
      })
      .finally(() => setChecking(false));
  }, []);

  if (checking) return <main className="page"><Skeleton rows={4} /></main>;

  if (!session) {
    return (
      <Routes>
        <Route path="/verify/:code" element={<main id="main" className="page"><Verify /></main>} />
        <Route path="/login" element={<Login onLogin={(s) => setSession(s)} />} />
        <Route path="*" element={<Navigate to="/login" replace state={{ next: location.pathname }} />} />
      </Routes>
    );
  }

  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    setSession(null);
    navigate('/login');
  };
  const canUpload = session.user.role !== 'approver';

  return (
    <SessionCtx.Provider value={{ session, logout }}>
      <a className="skip" href="#main">Skip to content</a>

      <header className="topbar">
        {/* Brand */}
        <span className="login-logo-mark" aria-hidden="true">▤</span>
        <span className="login-logo-text">FaxBridge</span>

        {/* Nav links */}
        <nav
          aria-label="Main"
          className={`nav${navOpen ? ' open' : ''}`}
          id="main-nav"
        >
          <NavLink to="/inbox">Inbox</NavLink>
          <NavLink to="/documents">Documents</NavLink>
          {canUpload && <NavLink to="/new">New</NavLink>}
        </nav>

        {/* Right-side controls */}
        <div className="topbar-right">
          <span className="who">{session.user.name} · {session.user.role}</span>

          {/* Theme toggle */}
          <button
            className="theme-toggle"
            onClick={toggleTheme}
            aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
            title={theme === 'light' ? 'Dark mode' : 'Light mode'}
          >
            {theme === 'light' ? '🌙' : '☀️'}
          </button>

          <button className="btn btn-quiet" onClick={logout} aria-label="Sign out">
            Sign out
          </button>

          {/* Hamburger */}
          <button
            className="nav-toggle"
            aria-label={navOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={navOpen}
            aria-controls="main-nav"
            onClick={() => setNavOpen((o) => !o)}
          >
            {navOpen ? '✕' : '☰'}
          </button>
        </div>
      </header>

      {session.provider.simulated && (
        <div className="sim-banner" role="note">
          Simulated delivery mode — no document is transmitted to any external party.
        </div>
      )}
      {!session.provider.simulated && (
        <div className="real-banner" role="note">
          Real delivery over HTTP to a FaxBridge receiving station. This is not a telephone fax carrier.
        </div>
      )}
      {!online && (
        <div className="offline-banner" role="status">
          You are offline. Showing the last loaded data; actions are unavailable.
        </div>
      )}

      <main id="main" className="page">
        <Routes>
          <Route path="/verify/:code" element={<Verify />} />
          <Route path="/" element={<Navigate to="/inbox" replace />} />
          <Route path="/login" element={<Navigate to="/inbox" replace />} />
          <Route path="/inbox" element={<Inbox />} />
          <Route path="/documents" element={<Documents />} />
          <Route path="/documents/:id" element={<DocumentDetail online={online} />} />
          <Route path="/new" element={canUpload ? <NewDocument online={online} /> : <Navigate to="/inbox" replace />} />
          <Route path="*" element={<p>Page not found.</p>} />
        </Routes>
      </main>
    </SessionCtx.Provider>
  );
}
