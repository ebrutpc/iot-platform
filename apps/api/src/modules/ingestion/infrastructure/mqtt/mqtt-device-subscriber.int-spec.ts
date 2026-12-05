import type { MqttClient } from 'mqtt';
import type { StartedTestContainer } from 'testcontainers';
import {
  addBrokerClient,
  connectDevice,
  discardSession,
  publish,
  startMosquitto,
} from '../../../../../test/support/mosquitto.js';
import type { InboundMessage } from '../../application/ports.js';
import type { IngestionOutcome } from '../../application/support/ingestion-outcome.js';
import { MqttDeviceSubscriber } from './mqtt-device-subscriber.js';

const INGESTION = { username: 'iot-backend', password: 'ingestion-test-pw' };
const DEVICE = { username: 'temp_sensor_01', password: 'device-test-pw' };
const TOPIC = 't/tenant-1/d/temp_sensor_01/telemetry';
const ACCEPTED: IngestionOutcome = { status: 'accepted', eventId: 'e-1' };

/** Stand-in for IngestTelemetry: records calls, answers with `behaviour`. */
function ingestion(
  behaviour: (call: number) => Promise<IngestionOutcome> = () => Promise.resolve(ACCEPTED),
) {
  const calls: { topic: string; payload: string }[] = [];
  return {
    calls,
    async execute(message: InboundMessage): Promise<IngestionOutcome> {
      calls.push({ topic: message.topic, payload: Buffer.from(message.payload).toString() });
      return behaviour(calls.length);
    },
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 1000));

describe('MqttDeviceSubscriber (real Mosquitto)', () => {
  let broker: { container: StartedTestContainer; url: string };
  let device: MqttClient;
  const running: MqttDeviceSubscriber[] = [];
  const sessions = new Set<string>();

  async function subscriber(
    ingest: ReturnType<typeof ingestion>,
    clientId = 'iot-ingestion-test',
  ): Promise<MqttDeviceSubscriber> {
    const instance = new MqttDeviceSubscriber(
      { url: broker.url, ...INGESTION, clientId, sessionExpirySeconds: 300, retryDelaysMs: [20] },
      ingest,
    );
    running.push(instance);
    sessions.add(clientId);
    await instance.start();
    return instance;
  }

  beforeAll(async () => {
    broker = await startMosquitto();
    await addBrokerClient(broker.url, {
      ...INGESTION,
      acls: [{ acltype: 'subscribePattern', topic: '$share/ingestion/t/#' }],
    });
    await addBrokerClient(broker.url, {
      ...DEVICE,
      acls: [{ acltype: 'publishClientSend', topic: 't/tenant-1/d/temp_sensor_01/#' }],
    });
    device = await connectDevice(broker.url, DEVICE.username, DEVICE.password);
  });

  afterEach(async () => {
    await Promise.all(running.splice(0).map((s) => s.stop()));
    // Offline persistent sessions still get a share of the stream: start each test clean.
    for (const clientId of sessions) {
      await discardSession(broker.url, INGESTION.username, INGESTION.password, clientId);
    }
    sessions.clear();
  });

  afterAll(async () => {
    await device?.endAsync(true);
    await broker?.container.stop();
  });

  it('hands each telemetry message to ingestion and acknowledges it once handled', async () => {
    const first = ingestion();
    const instance = await subscriber(first);

    await publish(device, TOPIC, '{"n":1}');
    await vi.waitFor(() => expect(first.calls).toEqual([{ topic: TOPIC, payload: '{"n":1}' }]));
    await settle();
    await instance.stop();

    // Acknowledged: a new session of the same client gets nothing again.
    const second = ingestion();
    await subscriber(second);
    await settle();
    expect(second.calls).toEqual([]);
  });

  it('withholds the acknowledgement and retries while ingestion fails', async () => {
    const flaky = ingestion((call) =>
      call < 3 ? Promise.reject(new Error('pulsar unavailable')) : Promise.resolve(ACCEPTED),
    );
    const instance = await subscriber(flaky);

    await publish(device, TOPIC, '{"n":2}');

    await vi.waitFor(() => expect(flaky.calls).toHaveLength(3));
    expect(new Set(flaky.calls.map((c) => c.payload))).toEqual(new Set(['{"n":2}']));
    await settle();
    await instance.stop();
    const after = ingestion();
    await subscriber(after);
    await settle();
    expect(after.calls).toEqual([]);
  });

  it('gets an unacknowledged message again after a restart (at-least-once)', async () => {
    const down = ingestion(() => Promise.reject(new Error('pulsar unavailable')));
    const instance = await subscriber(down);
    await publish(device, TOPIC, '{"n":3}');
    await vi.waitFor(() => expect(down.calls.length).toBeGreaterThan(0));

    await instance.stop();
    const recovered = ingestion();
    await subscriber(recovered);

    await vi.waitFor(() => expect(recovered.calls).toEqual([{ topic: TOPIC, payload: '{"n":3}' }]));
  });

  it('shares the subscription, so several instances split the stream', async () => {
    const a = ingestion();
    const b = ingestion();
    await subscriber(a, 'iot-ingestion-a');
    await subscriber(b, 'iot-ingestion-b');

    for (let n = 0; n < 10; n++) await publish(device, TOPIC, `{"n":${n}}`);

    await vi.waitFor(() => expect(a.calls.length + b.calls.length).toBe(10));
    expect(a.calls.length).toBeGreaterThan(0);
    expect(b.calls.length).toBeGreaterThan(0);
  });

  it('receives telemetry, heartbeats and status messages, nothing else', async () => {
    const only = ingestion();
    await subscriber(only, 'iot-ingestion-filter');

    await publish(device, 't/tenant-1/d/temp_sensor_01/firmware', '{}');
    await publish(device, 't/tenant-1/d/temp_sensor_01/heartbeat', '');
    await publish(device, 't/tenant-1/d/temp_sensor_01/status', 'offline');
    await publish(device, TOPIC, '{"n":"t"}');

    await vi.waitFor(() => expect(only.calls).toHaveLength(3));
    await settle();
    expect(only.calls.map((c) => c.topic.split('/').pop())).toEqual([
      'heartbeat',
      'status',
      'telemetry',
    ]);
  });
});
