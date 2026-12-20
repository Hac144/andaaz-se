import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { BookOpen, Home, Mic } from 'lucide-react';
import Logo from './Logo.jsx';
import { getStatus } from '../lib/api.js';

const nav = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/cookbook', label: 'Cookbook', icon: BookOpen },
  { to: '/record', label: 'Record', icon: Mic },
];

function ServerBadge() {
  const [status, setStatus] = useState(undefined); // undefined = checking, null = offline

  useEffect(() => {
    let alive = true;
    getStatus().then((s) => alive && setStatus(s));
    return () => {
      alive = false;
    };
  }, []);

  if (status === undefined) return null;
  const online = !!status;
  const aws = online && status.mode === 'aws';
  // "connected" only after a real AWS call has succeeded in this server session.
  const proven = aws && (status.aws?.transcribe?.lastOkAt || status.aws?.bedrock?.lastOkAt);
  const label = !online ? 'Local mode' : aws ? (proven ? 'AWS connected' : 'AWS configured') : 'Server: demo mode';
  return (
    <span
      title={
        online
          ? aws
            ? proven
              ? 'The backend has successfully called AWS (Transcribe / Bedrock) in this session.'
              : 'The backend is set up to use AWS, but no AWS call has succeeded yet in this session.'
            : 'Backend is running in demo mode, without AWS. Transcription and AI are not available.'
          : 'Backend not reachable. Everything runs in this browser.'
      }
      className={`chip hidden sm:inline-flex ${proven ? 'bg-leaf-100 text-leaf-800' : 'bg-saffron-100 text-saffron-700'}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${proven ? 'bg-leaf-500' : 'bg-saffron-500'}`} />
      {label}
    </span>
  );
}

export default function Layout() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-cream-300/60 bg-cream-50/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link to="/" aria-label="Andaaz Se home">
            <Logo />
          </Link>
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            {nav.map(({ to, label, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  `rounded-full px-4 py-2 text-sm font-semibold transition ${
                    isActive ? 'bg-leaf-100 text-leaf-800' : 'text-ink-soft hover:bg-cream-200'
                  }`
                }
              >
                {label}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <ServerBadge />
            <Link to="/record" className="btn-primary !min-h-[40px] !px-4">
              <Mic className="h-4 w-4" /> <span className="hidden xs:inline sm:inline">Record</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 pb-24 md:pb-0">
        <Outlet />
      </main>

      <footer className="hidden border-t border-cream-300/60 py-8 text-center text-sm text-ink-faint md:block">
        Andaaz Se · Hackathon build · Made so that no one’s “andaaz” is lost.
      </footer>

      {/* Mobile bottom navigation */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 border-t border-cream-300/70 bg-cream-50/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
        aria-label="Main"
      >
        <ul className="mx-auto grid max-w-md grid-cols-3">
          {nav.map(({ to, label, icon: Icon, end }) => (
            <li key={to}>
              <NavLink
                to={to}
                end={end}
                className={({ isActive }) =>
                  `flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-semibold ${
                    isActive ? 'text-leaf-700' : 'text-ink-faint'
                  }`
                }
              >
                <Icon className="h-5 w-5" />
                {label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
