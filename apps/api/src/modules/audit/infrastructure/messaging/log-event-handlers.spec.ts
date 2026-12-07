import { randomUUID } from 'node:crypto';
import type Pulsar from 'pulsar-client';
import { InMemoryLogRepository } from '../../application/testing/in-memory-adapters.js';
import { RecordLogEntry } from '../../application/use-cases/record-log-entry.js';
import { connectivityLogHandler, rejectedTelemetryLogHandler } from './log-event-handlers.js';

const message = (body: unknown) =>
  ({ getData: () => Buffer.from(JSON.stringify(body)) }) as Pulsar.Message;

const change = (overrides: object = {}) => ({
  eventId: randomUUID(),
  tenantId: 'tenant-a',
  deviceId: 'device-1',
  status: 'OFFLINE',
  previousStatus: 'ONLINE',
  reason: 'TIMEOUT',
  changedAt: '2026-12-05T10:00:00.000Z',
  lastSeenAt: '2026-12-05T09:58:00.000Z',
  ...overrides,
});

const rejection = {
  eventId: randomUUID(),
  receivedAt: '2026-12-05T10:00:00.000Z',
  topic: 't/tenant-a/d/sensor-1/telemetry',
  tenantId: 'tenant-a',
  deviceId: 'device-1',
  reason: 'OUT_OF_RANGE',
  detail: 'temperature must be between -50 and 150',
  payload: 'x'.repeat(2_000),
};

function setup() {
  const logs = new InMemoryLogRepository();
  const record = new RecordLogEntry(logs);
  return {
    logs,
    connectivity: connectivityLogHandler(record),
    rejected: rejectedTelemetryLogHandler(record),
  };
}

describe('audit log handlers', () => {
  it('logs a device going offline as a warning, with why', async () => {
    const { logs, connectivity } = setup();
    const event = change();

    await connectivity(message(event));

    expect(logs.entries).toEqual([
      {
        id: event.eventId,
        tenantId: 'tenant-a',
        deviceId: 'device-1',
        occurredAt: new Date('2026-12-05T10:00:00.000Z'),
        level: 'WARN',
        kind: 'DEVICE_OFFLINE',
        message: 'Device went offline: no heartbeat for too long',
        details: {
          previousStatus: 'ONLINE',
          reason: 'TIMEOUT',
          lastSeenAt: '2026-12-05T09:58:00.000Z',
        },
      },
    ]);
  });

  it('logs a device coming online as information', async () => {
    const { logs, connectivity } = setup();

    await connectivity(
      message(change({ status: 'ONLINE', previousStatus: 'UNKNOWN', reason: 'HEARTBEAT' })),
    );

    expect(logs.entries[0]).toMatchObject({
      level: 'INFO',
      kind: 'DEVICE_ONLINE',
      message: 'Device went online',
    });
  });

  it('logs rejected telemetry as a warning, keeping a bounded part of the payload', async () => {
    const { logs, rejected } = setup();

    await rejected(message(rejection));

    expect(logs.entries[0]).toMatchObject({
      id: rejection.eventId,
      tenantId: 'tenant-a',
      level: 'WARN',
      kind: 'TELEMETRY_REJECTED',
      message: 'Telemetry rejected (OUT_OF_RANGE): temperature must be between -50 and 150',
      details: { reason: 'OUT_OF_RANGE', topic: rejection.topic },
    });
    expect(logs.entries[0]!.details.payload).toHaveLength(500);
  });

  it('stores a redelivered event once', async () => {
    const { logs, rejected } = setup();

    await rejected(message(rejection));
    await rejected(message(rejection));

    expect(logs.entries).toHaveLength(1);
  });

  it('rejects a message that breaks its contract (it ends up in the dead letter topic)', async () => {
    const { connectivity } = setup();

    await expect(connectivity(message({ ...change(), status: '?' }))).rejects.toThrow(
      /device.connectivity-changed.v1/,
    );
  });
});
