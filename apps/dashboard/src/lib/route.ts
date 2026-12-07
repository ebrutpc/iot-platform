/** Hash routes: the dashboard is static files, so no server-side routing is needed. */
export type Route =
  { name: 'devices' } | { name: 'device'; id: string } | { name: 'logs' } | { name: 'analytics' };

export function parseRoute(hash: string): Route {
  const [section, id] = hash.replace(/^#\/?/, '').split('/');
  if (section === 'devices' && id) return { name: 'device', id: decodeURIComponent(id) };
  if (section === 'logs') return { name: 'logs' };
  if (section === 'analytics') return { name: 'analytics' };
  return { name: 'devices' };
}

export function href(route: Route): string {
  return route.name === 'device' ? `#/devices/${encodeURIComponent(route.id)}` : `#/${route.name}`;
}
