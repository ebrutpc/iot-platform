import { act, render, screen, within } from '@testing-library/react';
import { fakeApi } from '../test/fake-api';
import { DevicesPage } from './DevicesPage';

const devices = {
  devices: {
    nodes: [
      {
        id: 'd1',
        sensorId: 'cold_room_1',
        name: 'Cold room',
        status: 'ACTIVE',
        connectivity: { status: 'ONLINE', lastSeenAt: '2026-12-06T10:00:00Z' },
      },
      {
        id: 'd2',
        sensorId: 'freezer_1',
        name: 'Freezer',
        status: 'ACTIVE',
        connectivity: { status: 'UNKNOWN', lastSeenAt: null },
      },
    ],
    pageInfo: { hasNextPage: false, endCursor: null },
  },
};

describe('DevicesPage', () => {
  it('lists the devices with their connectivity and links to each', async () => {
    const { api } = fakeApi({ 'devices(': () => devices });
    render(<DevicesPage api={api} />);

    const row = (await screen.findByText('Cold room')).closest('tr')!;
    expect(within(row).getByText('Online')).toBeTruthy();
    expect(within(row).getByRole('link', { name: 'Cold room' }).getAttribute('href')).toBe(
      '#/devices/d1',
    );
    expect(screen.getByText('Unknown')).toBeTruthy();
  });

  it('updates a device when its connectivity changes', async () => {
    const { api, emit } = fakeApi({ 'devices(': () => devices });
    render(<DevicesPage api={api} />);
    await screen.findByText('Freezer');

    act(() =>
      emit('deviceConnectivityChanged', {
        deviceConnectivityChanged: {
          deviceId: 'd1',
          status: 'OFFLINE',
          lastSeenAt: '2026-12-06T10:01:00Z',
        },
      }),
    );

    const row = screen.getByText('Cold room').closest('tr')!;
    expect(within(row).getByText('Offline')).toBeTruthy();
  });
});
