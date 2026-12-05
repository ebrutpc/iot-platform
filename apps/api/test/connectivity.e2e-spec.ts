import type { INestApplication } from '@nestjs/common';
import type { MqttClient } from 'mqtt';
import type Pulsar from 'pulsar-client';
import request from 'supertest';
import { inject } from 'vitest';
import { DEVICE_CONNECTIVITY_CHANGED_V1 } from '../src/contracts/device.v1.js';
import { PRESENCE_CONSUMER } from '../src/modules/device/device.module.js';
import { MqttDeviceSubscriber } from '../src/modules/ingestion/infrastructure/mqtt/mqtt-device-subscriber.js';
import { PrismaService } from '../src/platform/database/prisma.service.js';
import type { PulsarConsumer } from '../src/platform/messaging/pulsar-consumer.js';
import { pulsarTopic } from '../src/platform/messaging/pulsar-topic.js';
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
const CONNECTIVITY = `query ($id: ID!) { device(id: $id) { connectivity { status lastSeenAt changedAt } } }`;

interface GqlResponse {
  data: Record<string, any> | null;
  errors?: { message: string; extensions: { code: string } }[];
}

describe('Connectivity: heartbeat / last will / silence → status + device.connectivity-changed.v1', () => {
  const databaseUrl = inject('databaseUrl');
  const pulsarUrl = inject('pulsarUrl');
  let app: INestApplication;
  let broker: Awaited<ReturnType<typeof startMosquitto>>;
  let pulsar: Pulsar.Client;
  let changes: Awaited<ReturnType<typeof listen>>;
  let credentials: { username: string; password: string };
  let topics: { heartbeat: string; status: string };
  let token: string;
  let deviceId: string;
  let device: MqttClient;

  const ok = async (query: string, variables: object = {}) => {
    const req = request(app.getHttpServer()).post('/graphql');
    if (token) req.set('authorization', `Bearer ${token}`);
    const res = (await req.send({ query, variables })).body as GqlResponse;
    if (!res.data || res.errors) throw new Error(JSON.stringify(res.errors));
    return res.data;
  };
  const connectivity = async (): Promise<Record<string, unknown>> =>
    (await ok(CONNECTIVITY, { id: deviceId })).device.connectivity as Record<string, unknown>;
  const nextChange = () => changes.next((e) => e.deviceId === deviceId, 15_000);
  /** Connects with a last will, as the simulator does. */
  const connect = () =>
    connectDevice(broker.url, credentials.username, credentials.password, {
      will: { topic: topics.status, payload: Buffer.from('offline'), qos: 1, retain: false },
    });

  beforeAll(async () => {
    const prisma = new PrismaService(databaseUrl);
    await prisma.$executeRawUnsafe(
      `TRUNCATE device.outbox, device.connectivity, device.device_permissions, device.devices,
                identity.api_keys, identity.refresh_tokens, identity.users, identity.tenants CASCADE`,
    );
    await prisma.$disconnect();

    broker = await startMosquitto();
    await addBrokerClient(broker.url, {
      ...INGESTION,
      acls: [{ acltype: 'subscribePattern', topic: '$share/ingestion/t/#' }],
    });
    pulsar = testPulsarClient(pulsarUrl);
    changes = await listen(pulsar, pulsarTopic('public/default', DEVICE_CONNECTIVITY_CHANGED_V1));

    app = await createTestApp({
      DATABASE_URL: databaseUrl,
      BOOTSTRAP_ADMIN_EMAIL: ROOT.email,
      BOOTSTRAP_ADMIN_PASSWORD: ROOT.password,
      MQTT_URL: broker.url,
      MQTT_PROVISIONER_USERNAME: BROKER_ADMIN.username,
      MQTT_PROVISIONER_PASSWORD: BROKER_ADMIN.password,
      MQTT_INGESTION_USERNAME: INGESTION.username,
      MQTT_INGESTION_PASSWORD: INGESTION.password,
      MQTT_INGESTION_CLIENT_ID: 'iot-ingestion-connectivity-e2e',
      PULSAR_URL: pulsarUrl,
      DEVICE_OFFLINE_AFTER_SECONDS: '3',
      DEVICE_OFFLINE_SWEEP_SECONDS: '1',
    });
    await app.get(MqttDeviceSubscriber).whenSubscribed();
    await app.get<PulsarConsumer>(PRESENCE_CONSUMER).whenStarted();

    token = (
      await ok('mutation ($i: LoginInput!) { login(input: $i) { accessToken } }', { i: ROOT })
    ).login.accessToken;
    const tenantId = (await ok('mutation { createTenant(input: { name: "Cold Chain" }) { id } }'))
      .createTenant.id;
    deviceId = (
      await ok(
        'mutation ($t: ID) { registerDevice(input: { sensorId: "freezer_1", name: "Freezer", tenantId: $t }) { id } }',
        { t: tenantId },
      )
    ).registerDevice.id;
    const issued = (
      await ok(
        'mutation ($id: ID!) { issueDeviceCredentials(deviceId: $id) { username password topics { heartbeat status } } }',
        { id: deviceId },
      )
    ).issueDeviceCredentials;
    credentials = issued;
    topics = issued.topics;
  });

  afterAll(async () => {
    await device?.endAsync(true);
    await app?.close();
    await changes?.close();
    await pulsar?.close();
    await broker?.container.stop();
  });

  it('reports UNKNOWN before the device is heard from', async () => {
    expect(await connectivity()).toEqual({ status: 'UNKNOWN', lastSeenAt: null, changedAt: null });
  });

  it('goes ONLINE with the first heartbeat and publishes the change', async () => {
    device = await connect();
    await publish(device, topics.heartbeat);

    const { body, message } = await nextChange();

    expect(body).toMatchObject({
      status: 'ONLINE',
      previousStatus: 'UNKNOWN',
      reason: 'HEARTBEAT',
    });
    expect(message.getPartitionKey()).toBe(deviceId);
    expect(await connectivity()).toMatchObject({ status: 'ONLINE' });
  });

  it('goes OFFLINE at once when the connection drops (last will)', async () => {
    await publish(device, topics.heartbeat);
    device.stream.destroy(); // no DISCONNECT packet: the broker sends the will

    const { body } = await nextChange();

    expect(body).toMatchObject({
      status: 'OFFLINE',
      previousStatus: 'ONLINE',
      reason: 'DISCONNECTED',
    });
    expect(await connectivity()).toMatchObject({ status: 'OFFLINE' });
  });

  it('comes back ONLINE, then times out OFFLINE when it falls silent', async () => {
    device = await connect();
    await publish(device, topics.heartbeat);
    expect((await nextChange()).body).toMatchObject({ status: 'ONLINE', reason: 'HEARTBEAT' });

    // Silent from here on (connected, but no heartbeats): the sweep notices after 3 s.
    const { body } = await nextChange();

    expect(body).toMatchObject({ status: 'OFFLINE', previousStatus: 'ONLINE', reason: 'TIMEOUT' });
    expect(await connectivity()).toMatchObject({ status: 'OFFLINE' });
  });
});
