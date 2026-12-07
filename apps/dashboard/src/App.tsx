import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Api } from './api/client';
import type { Session } from './api/session';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { DevicePage } from './pages/DevicePage';
import { DevicesPage } from './pages/DevicesPage';
import { LoginPage } from './pages/LoginPage';
import { LogsPage } from './pages/LogsPage';
import { href, parseRoute, type Route } from './lib/route';
import { useAsync } from './lib/use-async';

interface Me {
  id: string;
  email: string;
  displayName: string;
  role: 'SYSTEM_ADMIN' | 'COMPANY_ADMIN' | 'USER';
}

function useRoute(): Route {
  const hash = useSyncExternalStore(
    (onChange) => {
      window.addEventListener('hashchange', onChange);
      return () => window.removeEventListener('hashchange', onChange);
    },
    () => window.location.hash,
  );
  return parseRoute(hash);
}

function useSignedIn(session: Session): boolean {
  const [signedIn, setSignedIn] = useState(() => session.current() !== null);
  useEffect(() => session.onChange((tokens) => setSignedIn(tokens !== null)), [session]);
  return signedIn;
}

export function App({ api, session }: { api: Api; session: Session }) {
  const signedIn = useSignedIn(session);
  return signedIn ? <Shell api={api} /> : <LoginPage api={api} />;
}

const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

function Shell({ api }: { api: Api }) {
  const route = useRoute();
  const me = useAsync(
    () => api.query<{ me: Me }>('query { me { id email displayName role } }').then((d) => d.me),
    [api],
  );
  const isAdmin = me.data?.role === 'SYSTEM_ADMIN' || me.data?.role === 'COMPANY_ADMIN';

  const links: { route: Route; label: string; show: boolean }[] = [
    { route: { name: 'devices' }, label: 'Devices', show: true },
    { route: { name: 'logs' }, label: 'Logs', show: true },
    { route: { name: 'analytics' }, label: 'Analytics', show: isAdmin },
  ];
  const active = route.name === 'device' ? 'devices' : route.name;

  return (
    <div className="layout">
      <nav className="nav">
        <strong className="brand">IoT Platform</strong>
        {links
          .filter((link) => link.show)
          .map((link) => (
            <a
              key={link.label}
              href={href(link.route)}
              aria-current={active === link.route.name ? 'page' : undefined}
            >
              {link.label}
            </a>
          ))}
        <span className="spacer" />
        {me.data && (
          <span className="muted" title={me.data.role}>
            {me.data.email}
          </span>
        )}
        <button type="button" className="secondary" onClick={() => void api.logout()}>
          Sign out
        </button>
      </nav>
      <main className="content">
        {route.name === 'devices' && <DevicesPage api={api} />}
        {route.name === 'device' && <DevicePage api={api} id={route.id} />}
        {route.name === 'logs' && <LogsPage api={api} />}
        {route.name === 'analytics' &&
          (isAdmin ? (
            <AnalyticsPage api={api} timeZone={TIME_ZONE} />
          ) : (
            <p className="muted">Only administrators see analytics.</p>
          ))}
      </main>
    </div>
  );
}
