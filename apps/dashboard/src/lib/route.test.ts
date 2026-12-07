import { href, parseRoute } from './route';

describe('routes', () => {
  it.each([
    ['', { name: 'devices' }],
    ['#/', { name: 'devices' }],
    ['#/devices', { name: 'devices' }],
    ['#/devices/abc-1', { name: 'device', id: 'abc-1' }],
    ['#/logs', { name: 'logs' }],
    ['#/analytics', { name: 'analytics' }],
    ['#/nowhere', { name: 'devices' }],
  ])('%s → %o', (hash, route) => {
    expect(parseRoute(hash)).toEqual(route);
  });

  it('builds links that parse back', () => {
    for (const route of [
      { name: 'devices' },
      { name: 'device', id: 'x 1' },
      { name: 'logs' },
      { name: 'analytics' },
    ] as const) {
      expect(parseRoute(href(route))).toEqual(route);
    }
  });
});
