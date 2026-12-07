import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fakeApi } from '../test/fake-api';
import { LogsPage } from './LogsPage';

const page = (ids: string[], hasNextPage: boolean) => ({
  logs: {
    nodes: ids.map((id) => ({
      id,
      occurredAt: '2026-12-06T10:00:00Z',
      level: 'WARN',
      kind: 'TELEMETRY_REJECTED',
      message: `entry ${id}`,
      deviceId: 'd1',
    })),
    pageInfo: { hasNextPage, endCursor: hasNextPage ? 'c1' : null },
  },
});

describe('LogsPage', () => {
  it('lists entries and loads older ones on demand', async () => {
    const { api, queries } = fakeApi({
      'logs(': (variables) => (variables.after ? page(['b'], false) : page(['a'], true)),
    });
    render(<LogsPage api={api} />);

    expect(await screen.findByText('entry a')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Load older entries' }));

    expect(await screen.findByText('entry b')).toBeTruthy();
    expect(queries[1]!.variables).toMatchObject({ after: 'c1' });
    expect(screen.queryByRole('button', { name: 'Load older entries' })).toBeNull();
  });
});
