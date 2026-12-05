import type { INestApplication } from '@nestjs/common';
import type { MqttClient } from 'mqtt';
import type Pulsar from 'pulsar-client';
import request from 'supertest';
import { inject } from 'vitest';
import { MqttTelemetrySubscriber } from '../src/modules/ingestion/infrastructure/mqtt/mqtt-telemetry-subscriber.js';
import { PrismaService } from '../src/platform/database/prisma.service.js';
import {
  addBrokerClient,
  BROKER_ADMIN,
  connectDevice,
  publish,
  startMosquitto,
} from './support/mosquitto.js';
import { listen, testPulsarClient } from './support/pulsar.js';
import { createTestApp } from './support/test-app.js';

const ROOT = { email: 'root@iot.test', password: 'root-password-123' };
const INGESTION = { username: 'iot-backend', password: 'ingestion-e2e-pw' };
const RAW = 'persistent://public/default/telemetry.raw.v1';
const INVALID = 'persistent://public/default/telemetry.invalid.v1';

describe('Telemetry ingestion: MQTT → validation → Pulsar (real broker, bus and database)', () => {
  const databaseUrl = inject('databaseUrl');
  const pulsarUrl = inject('pulsarUrl');
  let app: INestApplication;
  let broker: Awaited<ReturnType<typeof startMosquitto>>;
  let pulsar: Pulsar.Client;
  let device: MqttClient;
  let token: string;
  const ids: Record<string, string> = {};
  let telemetryTopic: string;

  const gql = async (query: string, variables: object = {}) => {
    const req = request(app.getHttpServer()).post('/graphql');
    if (token) req.set('authorization', `Bearer ${token}`);
    const res = (await req.send({ query, variables })).body as {
      data: Record<string, any> | null;
      errors?: unknown[];
    };
    if (!res.data || res.errors) throw new Error(JSON.stringify(res.errors));
    return res.data;
  };

  beforeAll(async () => {
    const prisma = new PrismaService(databaseUrl);
    await prisma.$executeRawUnsafe(
      `TRUNCATE device.device_permissions, device.devices, identity.api_keys,
                identity.refresh_tokens, identity.users, identity.tenants CASCADE`,
    );
    await prisma.$disconnect();

    broker = await startMosquitto();
    await addBrokerClient(broker.url, {
      ...INGESTION,
      acls: [{ acltype: 'subscribePattern', topic: '$share/ingestion/t/#' }],
    });
    pulsar = testPulsarClient(pulsarUrl);
    app = await createTestApp({
      DATABASE_URL: databaseUrl,
      BOOTSTRAP_ADMIN_EMAIL: ROOT.email,
      BOOTSTRAP_ADMIN_PASSWORD: ROOT.password,
      MQTT_URL: broker.url,
      MQTT_PROVISIONER_USERNAME: BROKER_ADMIN.username,
      MQTT_PROVISIONER_PASSWORD: BROKER_ADMIN.password,
      MQTT_INGESTION_USERNAME: INGESTION.username,
      MQTT_INGESTION_PASSWORD: INGESTION.password,
      MQTT_INGESTION_CLIENT_ID: 'iot-ingestion-e2e',
      PULSAR_URL: pulsarUrl,
    });
    await app.get(MqttTelemetrySubscriber).whenSubscribed();

    token = (
      await gql('mutation ($i: LoginInput!) { login(input: $i) { accessToken } }', { i: ROOT })
    ).login.accessToken;
    ids.tenant = (
      await gql('mutation { createTenant(input: { name: "Acme" }) { id } }')
    ).createTenant.id;
    ids.device = (
      await gql(
        'mutation ($t: ID) { registerDevice(input: { sensorId: "temp_sensor_01", name: "Cold room", tenantId: $t }) { id } }',
        { t: ids.tenant },
      )
    ).registerDevice.id;
    const issued = (
      await gql(
        'mutation ($id: ID!) { issueDeviceCredentials(deviceId: $id) { username password topics { telemetry } } }',
        { id: ids.device },
      )
    ).issueDeviceCredentials;
    telemetryTopic = issued.topics.telemetry;
    device = await connectDevice(broker.url, issued.username, issued.password);
  });

  afterAll(async () => {
    await device?.endAsync(true);
    await app?.close();
    await pulsar?.close();
    await broker?.container.stop();
  });

  it('forwards a valid reading as telemetry.raw.v1, enriched with tenant and device', async () => {
    const raw = await listen(pulsar, RAW);
    const timestamp = Math.floor(Date.now() / 1000) - 5;

    await publish(
      device,
      telemetryTopic,
      JSON.stringify({ sensor_id: 'temp_sensor_01', timestamp, temperature: 4.2, humidity: 61.5 }),
    );
    // Pulsar is shared by the whole run: match this test's device, not just the sensor id.
    const { body, message } = await raw.next((b) => b.deviceId === ids.device);
    await raw.close();

    expect(body).toEqual({
      eventId: expect.any(String),
      tenantId: ids.tenant,
      deviceId: ids.device,
      sensorId: 'temp_sensor_01',
      measuredAt: new Date(timestamp * 1000).toISOString(),
      receivedAt: expect.any(String),
      temperature: 4.2,
      humidity: 61.5,
    });
    expect(message.getPartitionKey()).toBe('temp_sensor_01');
  });

  it('quarantines a malformed payload as telemetry.invalid.v1 with the reason', async () => {
    const invalid = await listen(pulsar, INVALID);

    await publish(device, telemetryTopic, '{"sensor_id": "temp_sensor_01", "temperature": ');
    const { body } = await invalid.next((b) => b.deviceId === ids.device);
    await invalid.close();

    expect(body).toMatchObject({
      tenantId: ids.tenant,
      deviceId: ids.device,
      topic: telemetryTopic,
      reason: 'MALFORMED_JSON',
      payload: '{"sensor_id": "temp_sensor_01", "temperature": ',
    });
  });

  it('quarantines a reading whose values are out of range', async () => {
    const invalid = await listen(pulsar, INVALID);
    const timestamp = Math.floor(Date.now() / 1000);

    await publish(
      device,
      telemetryTopic,
      JSON.stringify({ sensor_id: 'temp_sensor_01', timestamp, temperature: 4.2, humidity: 140 }),
    );
    const { body } = await invalid.next(
      (b) => b.deviceId === ids.device && b.reason === 'OUT_OF_RANGE',
    );
    await invalid.close();

    expect(body.detail).toContain('humidity');
  });
});
