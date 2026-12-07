import { act, render, screen } from '@testing-library/react';
import { fakeApi } from '../test/fake-api';
import { DevicePage } from './DevicePage';

const device = {
  device: {
    id: 'd1',
    sensorId: 'cold_room_1',
    name: 'Cold room',
    status: 'ACTIVE',
    connectivity: { status: 'ONLINE', lastSeenAt: '2026-12-06T10:00:00Z' },
    readings: [
      { time: '2026-12-06T09:00:00Z', temperature: 4.1, humidity: 60, samples: 60 },
      { time: '2026-12-06T09:01:00Z', temperature: 4.3, humidity: 61, samples: 60 },
    ],
  },
};

describe('DevicePage', () => {
  it('shows the device and its history', async () => {
    const { api, queries } = fakeApi({ 'device(': () => device });
    render(<DevicePage api={api} id="d1" />);

    expect(await screen.findByRole('heading', { name: 'Cold room' })).toBeTruthy();
    expect(screen.getByText('cold_room_1')).toBeTruthy();
    expect(screen.getByLabelText('Temperature history').querySelector('path.line')).toBeTruthy();
    expect(queries[0]!.variables).toMatchObject({ id: 'd1', bucket: 'MINUTE' });
  });

  it('shows live readings as they arrive', async () => {
    const { api, emit, subscriptions } = fakeApi({ 'device(': () => device });
    render(<DevicePage api={api} id="d1" />);
    await screen.findByRole('heading', { name: 'Cold room' });
    expect(subscriptions[0]!.variables).toEqual({ deviceId: 'd1' });

    act(() =>
      emit('telemetryReceived', {
        telemetryReceived: {
          measuredAt: '2026-12-06T10:00:05Z',
          temperature: 5.25,
          humidity: 58.5,
        },
      }),
    );

    expect(screen.getByTestId('current-temperature').textContent).toBe('5.3 °C');
    expect(screen.getByTestId('current-humidity').textContent).toBe('58.5 %');
  });

  it('says so when the device is not visible', async () => {
    const { api } = fakeApi({
      'device(': () => {
        throw Object.assign(new Error('Device not found'), { code: 'NOT_FOUND' });
      },
    });
    render(<DevicePage api={api} id="nope" />);

    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Device not found');
  });
});
