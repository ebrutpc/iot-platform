import { useEffect, useState } from 'react';
import type { Api } from '../api/client';
import { LineChart } from '../components/LineChart';
import { StatusBadge } from '../components/StatusBadge';
import { formatTime } from '../lib/format';
import { appendLive, type Reading } from '../lib/live-buffer';
import { useAsync } from '../lib/use-async';

interface DeviceDetail {
  id: string;
  sensorId: string;
  name: string;
  status: string;
  connectivity: { status: string; lastSeenAt: string | null };
  readings: { time: string; temperature: number; humidity: number; samples: number }[];
}

const RANGES = {
  '1h': { label: 'Last hour', hours: 1, bucket: 'RAW' },
  '24h': { label: 'Last 24 hours', hours: 24, bucket: 'MINUTE' },
  '7d': { label: 'Last 7 days', hours: 24 * 7, bucket: 'HOUR' },
} as const;
type RangeKey = keyof typeof RANGES;

const DEVICE = `query ($id: ID!, $from: DateTime!, $to: DateTime!, $bucket: ReadingBucket!) {
  device(id: $id) {
    id sensorId name status
    connectivity { status lastSeenAt }
    readings(from: $from, to: $to, bucket: $bucket) { time temperature humidity samples }
  }
}`;
const LIVE = `subscription ($deviceId: ID!) {
  telemetryReceived(deviceId: $deviceId) { measuredAt temperature humidity }
}`;
const CONNECTIVITY = `subscription ($deviceId: ID) {
  deviceConnectivityChanged(deviceId: $deviceId) { status lastSeenAt }
}`;

/** Live window: the last few minutes of readings as they arrive. */
const LIVE_POINTS = 120;

export function DevicePage({ api, id }: { api: Api; id: string }) {
  const [range, setRange] = useState<RangeKey>('24h');
  const [live, setLive] = useState<Reading[]>([]);

  const device = useAsync(() => {
    const to = new Date();
    const from = new Date(to.getTime() - RANGES[range].hours * 3_600_000);
    return api
      .query<{ device: DeviceDetail }>(DEVICE, {
        id,
        from: from.toISOString(),
        to: to.toISOString(),
        bucket: RANGES[range].bucket,
      })
      .then((d) => d.device);
  }, [api, id, range]);

  useEffect(() => {
    setLive([]);
    const stopReadings = api.subscribe<{ telemetryReceived: Reading }>(
      LIVE,
      { deviceId: id },
      {
        next: ({ telemetryReceived }) =>
          setLive((buffer) => appendLive(buffer, telemetryReceived, LIVE_POINTS)),
      },
    );
    const stopConnectivity = api.subscribe<{
      deviceConnectivityChanged: DeviceDetail['connectivity'];
    }>(
      CONNECTIVITY,
      { deviceId: id },
      {
        next: ({ deviceConnectivityChanged }) =>
          device.setData((d) => d && { ...d, connectivity: deviceConnectivityChanged }),
      },
    );
    return () => {
      stopReadings();
      stopConnectivity();
    };
  }, [api, id]);

  if (device.error)
    return (
      <p role="alert" className="error">
        {device.error.message}
      </p>
    );
  if (!device.data) return <p className="muted">Loading device…</p>;

  const { data } = device;
  const latest = live[live.length - 1] ?? data.readings[data.readings.length - 1];
  const history = data.readings.map((r) => ({
    t: Date.parse(r.time),
    temperature: r.temperature,
    humidity: r.humidity,
  }));
  const liveSeries = live.map((r) => ({
    t: Date.parse(r.measuredAt),
    temperature: r.temperature,
    humidity: r.humidity,
  }));

  return (
    <section>
      <header className="page-header">
        <div>
          <h2>{data.name}</h2>
          <span className="mono muted">{data.sensorId}</span>
        </div>
        <div className="row">
          <StatusBadge status={data.connectivity.status} />
          <span className="muted">last seen {formatTime(data.connectivity.lastSeenAt)}</span>
        </div>
      </header>

      <div className="tiles">
        <div className="tile">
          <span className="muted">Temperature</span>
          <strong data-testid="current-temperature">
            {latest ? `${latest.temperature.toFixed(1)} °C` : '—'}
          </strong>
        </div>
        <div className="tile">
          <span className="muted">Humidity</span>
          <strong data-testid="current-humidity">
            {latest ? `${latest.humidity.toFixed(1)} %` : '—'}
          </strong>
        </div>
      </div>

      <h3>
        Live <span className="pulse" aria-hidden />
      </h3>
      <div className="grid-2">
        <LineChart
          label="Live temperature"
          unit="°C"
          points={liveSeries.map((r) => ({ t: r.t, v: r.temperature }))}
        />
        <LineChart
          label="Live humidity"
          unit="%"
          points={liveSeries.map((r) => ({ t: r.t, v: r.humidity }))}
        />
      </div>

      <header className="page-header">
        <h3>History</h3>
        <div className="segmented" role="group" aria-label="Range">
          {(Object.keys(RANGES) as RangeKey[]).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={range === key}
              onClick={() => setRange(key)}
            >
              {RANGES[key].label}
            </button>
          ))}
        </div>
      </header>
      <div className="grid-2">
        <LineChart
          label="Temperature history"
          unit="°C"
          points={history.map((r) => ({ t: r.t, v: r.temperature }))}
        />
        <LineChart
          label="Humidity history"
          unit="%"
          points={history.map((r) => ({ t: r.t, v: r.humidity }))}
        />
      </div>
    </section>
  );
}
