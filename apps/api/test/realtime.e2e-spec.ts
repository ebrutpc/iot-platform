import type { INestApplication } from '@nestjs/common';
import { createClient, type Client, type FormattedExecutionResult } from 'graphql-ws';
import type { MqttClient } from 'mqtt';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { inject } from 'vitest';
import WebSocket from 'ws';
import { MqttDeviceSubscriber } from '../src/modules/ingestion/infrastructure/mqtt/mqtt-device-subscriber.js';
import { CONNECTIVITY_TAIL, TELEMETRY_TAIL } from '../src/modules/realtime/realtime.module.js';
import { PRESENCE_CONSUMER } from '../src/modules/device/device.module.js';
import { PrismaService } from '../src/platform/database/prisma.service.js';
import type { PulsarConsumer } from '../src/platform/messaging/pulsar-consumer.js';
import type { PulsarTailReader } from '../src/platform/messaging/pulsar-tail-reader.js';
import {
  addBrokerClient,
  BROKER_ADMIN,
  connectDevice,
  publish,
  startMosquitto,
} from './support/mosquitto.js';
import { createTestApp } from './support/test-app.js';

const ROOT = { email: 'root@iot.test', password: 'root-password-123' };
const ALICE = { email: 'alice@cold.test', password: 'alice-password-123' };
const INGESTION = { username: 'iot-backend', password: 'ingestion-e2e-pw' };

interface GqlResponse {
  data: Record<string, any> | null;
  errors?: { message: string; extensions: { code: string } }[];
}

interface Sensor {
  id: string;
  sensorId: string;
  client: MqttClient;
  topics: { telemetry: string; heartbeat: string };
}

/** Collects what a subscription delivers. */
function subscribe(client: Client, query: string, variables: Record<string, unknown> = {}) {
  const results: FormattedExecutionResult<Record<string, any>, unknown>[] = [];
  const dispose = client.subscribe(
    { query, variables },
    {
      next: (r) => void results.push(r),
      error: (e) => void results.push({ errors: [e as never] }),
      complete: () => undefined,
    },
  );
  return { results, dispose };
}

describe('Realtime: MQTT → Pulsar → GraphQL subscriptions, only for permitted devices', () => {
  const databaseUrl = inject('databaseUrl');
  const pulsarUrl = inject('pulsarUrl');
  let app: INestApplication;
  let broker: Awaited<ReturnType<typeof startMosquitto>>;
  let ws: Client;
  let rootToken: string;
  let permitted: Sensor;
  let other: Sensor;

  const ok = async (token: string, query: string, variables: object = {}) => {
    const res = (
      await request(app.getHttpServer())
        .post('/graphql')
        .set('authorization', `Bearer ${token}`)
        .send({ query, variables })
    ).body as GqlResponse;
    if (!res.data || res.errors) throw new Error(JSON.stringify(res.errors));
    return res.data;
  };
  const login = async (credentials: object) =>
    (
      (
        await request(app.getHttpServer())
          .post('/graphql')
          .send({
            query: 'mutation ($i: LoginInput!) { login(input: $i) { accessToken } }',
            variables: { i: credentials },
          })
      ).body as GqlResponse
    ).data!.login.accessToken as string;

  async function sensor(tenantId: string, sensorId: string): Promise<Sensor> {
    const id = (
      await ok(
        rootToken,
        'mutation ($t: ID, $s: String!) { registerDevice(input: { sensorId: $s, name: $s, tenantId: $t }) { id } }',
        { t: tenantId, s: sensorId },
      )
    ).registerDevice.id as string;
    const issued = (
      await ok(
        rootToken,
        'mutation ($id: ID!) { issueDeviceCredentials(deviceId: $id) { username password topics { telemetry heartbeat } } }',
        { id },
      )
    ).issueDeviceCredentials;
    return {
      id,
      sensorId,
      client: await connectDevice(broker.url, issued.username, issued.password),
      topics: issued.topics,
    };
  }

  const sendReading = (s: Sensor, temperature: number) =>
    publish(
      s.client,
      s.topics.telemetry,
      JSON.stringify({
        sensor_id: s.sensorId,
        timestamp: Math.floor(Date.now() / 1000),
        temperature,
        humidity: 50,
      }),
    );
  /** Lets the server register a new subscription before events are produced. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 300));

  beforeAll(async () => {
    const prisma = new PrismaService(databaseUrl);
    await prisma.$executeRawUnsafe(
      `TRUNCATE telemetry.readings, device.outbox, device.connectivity, device.device_permissions,
                device.devices, identity.api_keys, identity.refresh_tokens, identity.users,
                identity.tenants CASCADE`,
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
      MQTT_INGESTION_CLIENT_ID: 'iot-ingestion-realtime-e2e',
      PULSAR_URL: pulsarUrl,
    });
    await app.listen(0);
    await app.get(MqttDeviceSubscriber).whenSubscribed();
    await app.get<PulsarConsumer>(PRESENCE_CONSUMER).whenStarted();
    await app.get<PulsarTailReader>(TELEMETRY_TAIL).whenStarted();
    await app.get<PulsarTailReader>(CONNECTIVITY_TAIL).whenStarted();

    rootToken = await login(ROOT);
    const tenantId = (
      await ok(rootToken, 'mutation { createTenant(input: { name: "Cold Chain" }) { id } }')
    ).createTenant.id as string;
    const aliceId = (
      await ok(rootToken, 'mutation ($i: CreateUserInput!) { createUser(input: $i) { id } }', {
        i: { ...ALICE, displayName: 'Alice', role: 'USER', tenantId },
      })
    ).createUser.id as string;
    permitted = await sensor(tenantId, 'rt_permitted');
    other = await sensor(tenantId, 'rt_other');
    await ok(
      rootToken,
      'mutation ($d: ID!, $u: [ID!]!) { setDevicePermissions(deviceId: $d, userIds: $u) { id } }',
      { d: permitted.id, u: [aliceId] },
    );

    const { port } = (app.getHttpServer() as Server).address() as AddressInfo;
    const aliceToken = await login(ALICE);
    ws = createClient({
      url: `ws://127.0.0.1:${port}/graphql`,
      webSocketImpl: WebSocket,
      connectionParams: { authorization: `Bearer ${aliceToken}` },
      retryAttempts: 0,
    });
  });

  afterAll(async () => {
    await ws?.dispose();
    await permitted?.client.endAsync(true);
    await other?.client.endAsync(true);
    await app?.close();
    await broker?.container.stop();
  });

  it('pushes the readings of a permitted device as they arrive', async () => {
    const sub = subscribe(
      ws,
      'subscription ($d: ID!) { telemetryReceived(deviceId: $d) { deviceId sensorId temperature humidity measuredAt } }',
      { d: permitted.id },
    );
    await settle();

    await sendReading(other, 1);
    await sendReading(permitted, 4.5);

    await vi.waitFor(() => expect(sub.results).toHaveLength(1), { timeout: 15_000 });
    expect(sub.results[0]!.data!.telemetryReceived).toMatchObject({
      deviceId: permitted.id,
      sensorId: 'rt_permitted',
      temperature: 4.5,
      humidity: 50,
    });
    sub.dispose();
  });

  it('refuses to stream a device the user may not see (NOT_FOUND)', async () => {
    const sub = subscribe(
      ws,
      'subscription ($d: ID!) { telemetryReceived(deviceId: $d) { deviceId } }',
      {
        d: other.id,
      },
    );

    await vi.waitFor(() => expect(sub.results).toHaveLength(1));
    expect(sub.results[0]!.errors?.[0]).toMatchObject({ extensions: { code: 'NOT_FOUND' } });
  });

  it('pushes connectivity changes of permitted devices only', async () => {
    const sub = subscribe(
      ws,
      'subscription { deviceConnectivityChanged { deviceId status previousStatus reason } }',
    );
    await settle();

    await publish(other.client, other.topics.heartbeat);
    await publish(permitted.client, permitted.topics.heartbeat);

    await vi.waitFor(() => expect(sub.results).toHaveLength(1), { timeout: 15_000 });
    expect(sub.results[0]!.data!.deviceConnectivityChanged).toEqual({
      deviceId: permitted.id,
      status: 'ONLINE',
      previousStatus: 'UNKNOWN',
      reason: 'HEARTBEAT',
    });
    await settle(); // the other device's change was dropped, not just late
    expect(sub.results).toHaveLength(1);
    sub.dispose();
  });
});
