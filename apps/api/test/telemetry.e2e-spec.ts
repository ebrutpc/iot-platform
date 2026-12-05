import type { INestApplication } from '@nestjs/common';
import type { MqttClient } from 'mqtt';
import request from 'supertest';
import { inject } from 'vitest';
import { MqttTelemetrySubscriber } from '../src/modules/ingestion/infrastructure/mqtt/mqtt-telemetry-subscriber.js';
import { READINGS_CONSUMER } from '../src/modules/telemetry/telemetry.module.js';
import type { PulsarConsumer } from '../src/platform/messaging/pulsar-consumer.js';
import { PrismaService } from '../src/platform/database/prisma.service.js';
import {
  addBrokerClient,
  BROKER_ADMIN,
  connectDevice,
  publish,
  startMosquitto,
} from './support/mosquitto.js';
import { createTestApp } from './support/test-app.js';

const ROOT = { email: 'root@iot.test', password: 'root-password-123' };
const INGESTION = { username: 'iot-backend', password: 'ingestion-e2e-pw' };
const READINGS = `query ($id: ID!, $from: DateTime!, $to: DateTime!, $bucket: ReadingBucket) {
  device(id: $id) { readings(from: $from, to: $to, bucket: $bucket) { time temperature humidity samples } }
}`;

interface ReadingRow {
  time: string;
  temperature: number;
  humidity: number;
  samples: number;
}

interface GqlResponse {
  data: Record<string, any> | null;
  errors?: { message: string; extensions: { code: string } }[];
}

describe('Telemetry: MQTT → ingestion → Pulsar → TimescaleDB → GraphQL', () => {
  const databaseUrl = inject('databaseUrl');
  const pulsarUrl = inject('pulsarUrl');
  let app: INestApplication;
  let broker: Awaited<ReturnType<typeof startMosquitto>>;
  let device: MqttClient;
  let token: string;
  let deviceId: string;
  let topic: string;
  // Whole minutes in the recent past, so that readings fall into predictable buckets.
  const hourStart = Math.floor(Date.now() / 3_600_000) * 3_600_000 - 3_600_000;
  const at = (minute: number) => hourStart / 1000 + minute * 60;

  const gql = async (query: string, variables: object = {}) => {
    const req = request(app.getHttpServer()).post('/graphql');
    if (token) req.set('authorization', `Bearer ${token}`);
    return (await req.send({ query, variables })).body as GqlResponse;
  };
  const ok = async (query: string, variables: object = {}) => {
    const res = await gql(query, variables);
    if (!res.data || res.errors) throw new Error(JSON.stringify(res.errors));
    return res.data;
  };
  const readings = (bucket = 'RAW') =>
    ok(READINGS, {
      id: deviceId,
      from: new Date(hourStart).toISOString(),
      to: new Date(hourStart + 3_600_000).toISOString(),
      bucket,
    }).then((data) => data.device.readings as ReadingRow[]);
  const send = (minute: number, temperature: number, humidity = 60) =>
    publish(
      device,
      topic,
      JSON.stringify({ sensor_id: 'cold_room_1', timestamp: at(minute), temperature, humidity }),
    );

  beforeAll(async () => {
    const prisma = new PrismaService(databaseUrl);
    await prisma.$executeRawUnsafe(
      `TRUNCATE telemetry.readings, device.device_permissions, device.devices, identity.api_keys,
                identity.refresh_tokens, identity.users, identity.tenants CASCADE`,
    );
    await prisma.$disconnect();

    broker = await startMosquitto();
    await addBrokerClient(broker.url, {
      ...INGESTION,
      acls: [{ acltype: 'subscribePattern', topic: '$share/ingestion/t/#' }],
    });
    app = await createTestApp({
      DATABASE_URL: databaseUrl,
      BOOTSTRAP_ADMIN_EMAIL: ROOT.email,
      BOOTSTRAP_ADMIN_PASSWORD: ROOT.password,
      MQTT_URL: broker.url,
      MQTT_PROVISIONER_USERNAME: BROKER_ADMIN.username,
      MQTT_PROVISIONER_PASSWORD: BROKER_ADMIN.password,
      MQTT_INGESTION_USERNAME: INGESTION.username,
      MQTT_INGESTION_PASSWORD: INGESTION.password,
      MQTT_INGESTION_CLIENT_ID: 'iot-ingestion-telemetry-e2e',
      PULSAR_URL: pulsarUrl,
    });
    await app.get(MqttTelemetrySubscriber).whenSubscribed();
    await app.get<PulsarConsumer>(READINGS_CONSUMER).whenStarted();

    token = (
      await ok('mutation ($i: LoginInput!) { login(input: $i) { accessToken } }', { i: ROOT })
    ).login.accessToken;
    const tenantId = (await ok('mutation { createTenant(input: { name: "Cold Chain" }) { id } }'))
      .createTenant.id;
    deviceId = (
      await ok(
        'mutation ($t: ID) { registerDevice(input: { sensorId: "cold_room_1", name: "Cold room", tenantId: $t }) { id } }',
        { t: tenantId },
      )
    ).registerDevice.id;
    const issued = (
      await ok(
        'mutation ($id: ID!) { issueDeviceCredentials(deviceId: $id) { username password topics { telemetry } } }',
        { id: deviceId },
      )
    ).issueDeviceCredentials;
    topic = issued.topics.telemetry;
    device = await connectDevice(broker.url, issued.username, issued.password);
  });

  afterAll(async () => {
    await device?.endAsync(true);
    await app?.close();
    await broker?.container.stop();
  });

  it('stores published readings and serves them through Device.readings', async () => {
    await send(10, 4.0);
    await send(20, 5.0);
    await send(40, 6.0);

    await vi.waitFor(async () => expect(await readings()).toHaveLength(3), { timeout: 15_000 });
    expect(await readings()).toEqual([
      {
        time: new Date((hourStart / 1000 + 600) * 1000).toISOString(),
        temperature: 4,
        humidity: 60,
        samples: 1,
      },
      {
        time: new Date((hourStart / 1000 + 1200) * 1000).toISOString(),
        temperature: 5,
        humidity: 60,
        samples: 1,
      },
      {
        time: new Date((hourStart / 1000 + 2400) * 1000).toISOString(),
        temperature: 6,
        humidity: 60,
        samples: 1,
      },
    ]);
  });

  it('stores a reading published twice only once (idempotent)', async () => {
    await send(50, 7.0);
    await send(50, 7.0);
    await send(55, 8.0); // marks the end: once it is stored, both copies were handled (key order)

    await vi.waitFor(async () => expect(await readings()).toHaveLength(5), { timeout: 15_000 });
    expect((await readings()).filter((r) => r.temperature === 7)).toHaveLength(1);
  });

  it('averages per bucket', async () => {
    const [hour] = await readings('HOUR');

    expect(hour).toEqual({
      time: new Date(hourStart).toISOString(),
      temperature: 6, // (4 + 5 + 6 + 7 + 8) / 5
      humidity: 60,
      samples: 5,
    });
  });

  it('rejects an invalid window with BAD_USER_INPUT', async () => {
    const res = await gql(READINGS, {
      id: deviceId,
      from: new Date(hourStart + 3_600_000).toISOString(),
      to: new Date(hourStart).toISOString(),
    });

    expect(res.errors?.[0]?.extensions.code).toBe('BAD_USER_INPUT');
  });
});
