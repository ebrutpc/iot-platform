import { render, screen } from '@testing-library/react';
import { fakeApi } from '../test/fake-api';
import { AnalyticsPage } from './AnalyticsPage';

const hours = (f: (h: number) => number) => Array.from({ length: 24 }, (_, h) => f(h));

const analytics = {
  logViewAnalytics: {
    from: '2026-11-08',
    to: '2026-12-06',
    timeZone: 'Europe/Istanbul',
    totalViews: 42,
    hourly: hours((h) => (h === 9 ? 10 : 1)),
    heatmap: Array.from({ length: 7 }, () => hours(() => 0)),
    forecast: hours((h) => (h === 9 ? 3.5 : 0.2)),
    peakHours: [9, 14, 16],
  },
  logViews: { nodes: [{ userId: 'u1', action: 'viewed_logs', timestamp: '2026-12-06T09:15:00Z' }] },
};

describe('AnalyticsPage', () => {
  it('shows totals, charts and tomorrow’s peak hours in the browser’s time zone', async () => {
    const { api, queries } = fakeApi({ logViewAnalytics: () => analytics });
    render(<AnalyticsPage api={api} timeZone="Europe/Istanbul" />);

    expect(await screen.findByTestId('total-views')).toHaveProperty('textContent', '42');
    expect(screen.getByTestId('peak-hours').textContent).toBe('09:00, 14:00, 16:00');
    expect(screen.getByLabelText('Views per hour').querySelectorAll('rect')).toHaveLength(24);
    expect(
      screen.getByLabelText('Views by weekday and hour').querySelectorAll('[data-cell]'),
    ).toHaveLength(168);
    expect(queries[0]!.variables).toMatchObject({ timeZone: 'Europe/Istanbul', days: 28 });
  });
});
