import { useEffect } from 'react';
import type { Api } from '../api/client';
import { StatusBadge } from '../components/StatusBadge';
import { formatTime } from '../lib/format';
import { href } from '../lib/route';
import { useAsync } from '../lib/use-async';

interface DeviceRow {
  id: string;
  sensorId: string;
  name: string;
  status: string;
  connectivity: { status: string; lastSeenAt: string | null };
}

const DEVICES = `query { devices(first: 100) {
  nodes { id sensorId name status connectivity { status lastSeenAt } }
  pageInfo { hasNextPage endCursor }
} }`;
const CONNECTIVITY = `subscription { deviceConnectivityChanged { deviceId status lastSeenAt } }`;

export function DevicesPage({ api }: { api: Api }) {
  const devices = useAsync(
    () => api.query<{ devices: { nodes: DeviceRow[] } }>(DEVICES).then((d) => d.devices.nodes),
    [api],
  );

  useEffect(
    () =>
      api.subscribe<{
        deviceConnectivityChanged: { deviceId: string; status: string; lastSeenAt: string };
      }>(
        CONNECTIVITY,
        {},
        {
          next: ({ deviceConnectivityChanged: change }) =>
            devices.setData((rows) =>
              rows?.map((row) =>
                row.id === change.deviceId
                  ? {
                      ...row,
                      connectivity: { status: change.status, lastSeenAt: change.lastSeenAt },
                    }
                  : row,
              ),
            ),
        },
      ),
    [api],
  );

  if (devices.error)
    return (
      <p role="alert" className="error">
        {devices.error.message}
      </p>
    );
  if (!devices.data) return <p className="muted">Loading devices…</p>;

  const online = devices.data.filter((d) => d.connectivity.status === 'ONLINE').length;
  return (
    <section>
      <header className="page-header">
        <h2>Devices</h2>
        <span className="muted">
          {online} of {devices.data.length} online
        </span>
      </header>
      {devices.data.length === 0 ? (
        <p className="muted">
          No devices yet. Register one with the registerDevice mutation or run the simulator.
        </p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Sensor</th>
              <th>Connectivity</th>
              <th>Last seen</th>
            </tr>
          </thead>
          <tbody>
            {devices.data.map((device) => (
              <tr key={device.id} className={device.status === 'DEACTIVATED' ? 'muted' : undefined}>
                <td>
                  <a href={href({ name: 'device', id: device.id })}>{device.name}</a>
                </td>
                <td className="mono">{device.sensorId}</td>
                <td>
                  <StatusBadge status={device.connectivity.status} />
                </td>
                <td>{formatTime(device.connectivity.lastSeenAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
