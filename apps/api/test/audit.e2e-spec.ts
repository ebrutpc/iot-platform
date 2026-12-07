import type { INestApplication } from '@nestjs/common';
import type { MqttClient } from 'mqtt';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { inject } from 'vitest';
import {
  CONNECTIVITY_LOG_CONSUMER,
  REJECTED_TELEMETRY_LOG_CONSUMER,
} from '../src/modules/audit/audit.module.js';
import { PRESENCE_CONSUMER } from '../src/modules/device/device.module.js';
import { MqttDeviceSubscriber } from '../src/modules/ingestion/infrastructure/mqtt/mqtt-device-subscriber.js';
import { PrismaService } from '../src/platform/database/prisma.service.js';
import type { PulsarConsumer } from '../src/platform/messaging/pulsar-consumer.js';
import {
  addBrokerClient,
  BROKER_ADMIN,
  connectDevice,
  publish,
  startMosquitto,
} from './support/mosquitto.js';
import { createTestApp } from './support/test-app.js';

const ROOT = { email: 'root@iot.test', password: 'root-password-123' };
const ADA = { email: 'ada@cold.test', password: 'ada-password-1234' };
const UMA = { email: 'uma@cold.test', password: 'uma-password-1234' };
const INGESTION = { username: 'iot-backend', password: 'ingestion-e2e-pw' };
const LOGS = `query { logs(first: 50) { nodes { id deviceId tenantId level kind message } } }`;
const LOG_VIEWS = `query { logViews(first: 50) { nodes { userId action timestamp } } }`;
const ANALYTICS = `query { logViewAnalytics(days: 7) { totalViews hourly forecast peakHours from to } }`;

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

describe('Audit: the operational log, who looked at it, and when', () => {
  const databaseUrl = inject('databaseUrl');
  const pulsarUrl = inject('pulsarUrl');
  let app: INestApplication;
  let broker: Awaited<ReturnType<typeof startMosquitto>>;
  let prisma: PrismaService;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let tenantA: string;
  let a1: Sensor;
  let a2: Sensor;
  let b1: Sensor;

  const gql = async (as: string, query: string, variables: object = {}) =>
    (
      await request(app.getHttpServer())
        .post('/graphql')
        .set('authorization', `Bearer ${tokens[as]}`)
        .send({ query, variables })
    ).body as GqlResponse;
  const ok = async (as: string, query: string, variables: object = {}) => {
    const res = await gql(as, query, variables);
    if (!res.data || res.errors) throw new Error(JSON.stringify(res.errors));
    return res.data;
  };
  const login = async (who: string, credentials: object) => {
    const res = await request(app.getHttpServer())
      .post('/graphql')
      .send({
        query: 'mutation ($i: LoginInput!) { login(input: $i) { accessToken } }',
        variables: { i: credentials },
      });
    tokens[who] = (res.body as GqlResponse).data!.login.accessToken as string;
  };
  /** Log entries of this test's devices, as `who` sees them. */
  const logsOf = async (who: string) => {
    const mine = new Set([a1.id, a2.id, b1.id]);
    const nodes = (await ok(who, LOGS)).logs.nodes as { deviceId: string; kind: string }[];
    return nodes.filter((n) => mine.has(n.deviceId));
  };

  async function sensor(tenantId: string, sensorId: string): Promise<Sensor> {
    const id = (
      await ok(
        'root',
        'mutation ($t: ID, $s: String!) { registerDevice(input: { sensorId: $s, name: $s, tenantId: $t }) { id } }',
        { t: tenantId, s: sensorId },
      )
    ).registerDevice.id as string;
    const issued = (
      await ok(
        'root',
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

  const tooHot = (s: Sensor) =>
    publish(
      s.client,
      s.topics.telemetry,
      JSON.stringify({
        sensor_id: s.sensorId,
        timestamp: Math.floor(Date.now() / 1000),
        temperature: 999,
        humidity: 50,
      }),
    );

  beforeAll(async () => {
    prisma = new PrismaService(databaseUrl);
    await prisma.$executeRawUnsafe(
      `TRUNCATE audit.logs, audit.user_activity, device.outbox, device.connectivity,
                device.device_permissions, device.devices, identity.api_keys,
                identity.refresh_tokens, identity.users, identity.tenants CASCADE`,
    );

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
      MQTT_INGESTION_CLIENT_ID: 'iot-ingestion-audit-e2e',
      PULSAR_URL: pulsarUrl,
    });
    await app.get(MqttDeviceSubscriber).whenSubscribed();
    for (const token of [
      PRESENCE_CONSUMER,
      CONNECTIVITY_LOG_CONSUMER,
      REJECTED_TELEMETRY_LOG_CONSUMER,
    ]) {
      await app.get<PulsarConsumer>(token).whenStarted();
    }

    await login('root', ROOT);
    tenantA = (await ok('root', 'mutation { createTenant(input: { name: "Cold Chain" }) { id } }'))
      .createTenant.id as string;
    const tenantB = (await ok('root', 'mutation { createTenant(input: { name: "Other" }) { id } }'))
      .createTenant.id as string;
    for (const [who, credentials, role] of [
      ['ada', ADA, 'COMPANY_ADMIN'],
      ['uma', UMA, 'USER'],
    ] as const) {
      ids[who] = (
        await ok('root', 'mutation ($i: CreateUserInput!) { createUser(input: $i) { id } }', {
          i: { ...credentials, displayName: who, role, tenantId: tenantA },
        })
      ).createUser.id as string;
    }
    a1 = await sensor(tenantA, 'audit_a1');
    a2 = await sensor(tenantA, 'audit_a2');
    b1 = await sensor(tenantB, 'audit_b1');
    await ok(
      'root',
      'mutation ($d: ID!, $u: [ID!]!) { setDevicePermissions(deviceId: $d, userIds: $u) { id } }',
      { d: a1.id, u: [ids.uma] },
    );
    await login('ada', ADA);
    await login('uma', UMA);

    // What the log will hold: three rejected readings and one device coming online.
    await tooHot(a1);
    await publish(a2.client, a2.topics.telemetry, 'not json');
    await tooHot(b1);
    await publish(a1.client, a1.topics.heartbeat);
  });

  afterAll(async () => {
    for (const s of [a1, a2, b1]) await s?.client.endAsync(true);
    await app?.close();
    await prisma?.$disconnect();
    await broker?.container.stop();
  });

  it('builds the log from events: rejected telemetry and connectivity changes', async () => {
    await vi.waitFor(async () => expect(await logsOf('root')).toHaveLength(4), {
      timeout: 20_000,
      interval: 500,
    });
    const entries = await logsOf('root');

    expect(entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ deviceId: a1.id, kind: 'TELEMETRY_REJECTED', level: 'WARN' }),
        expect.objectContaining({ deviceId: a2.id, kind: 'TELEMETRY_REJECTED' }),
        expect.objectContaining({ deviceId: b1.id, kind: 'TELEMETRY_REJECTED' }),
        expect.objectContaining({ deviceId: a1.id, kind: 'DEVICE_ONLINE', level: 'INFO' }),
      ]),
    );
  });

  it('shows a company admin only their tenant, and a user only their devices', async () => {
    const ada = await logsOf('ada');
    const uma = await logsOf('uma');

    expect(ada.map((e) => e.deviceId).sort()).toEqual([a1.id, a1.id, a2.id].sort());
    expect(uma.map((e) => e.deviceId)).toEqual([a1.id, a1.id]);
  });

  it('records each view as { user, timestamp, viewed_logs }, reviewable by the tenant admin only', async () => {
    const views = (await ok('ada', LOG_VIEWS)).logViews.nodes as {
      userId: string;
      action: string;
    }[];

    expect(new Set(views.map((v) => v.userId))).toEqual(new Set([ids.ada, ids.uma])); // root is invisible
    expect(views.every((v) => v.action === 'viewed_logs')).toBe(true);
    expect((await gql('uma', LOG_VIEWS)).errors?.[0]?.extensions.code).toBe('FORBIDDEN');
  });

  it('analyses when users look at the logs; every view counts', async () => {
    // Two views yesterday at 09:xx UTC give the forecast something to go on.
    const yesterday9 = new Date(
      Date.UTC(
        new Date().getUTCFullYear(),
        new Date().getUTCMonth(),
        new Date().getUTCDate() - 1,
        9,
        15,
      ),
    );
    for (const userId of [ids.ada, ids.uma]) {
      await prisma.userActivity.create({
        data: {
          id: randomUUID(),
          userId: userId!,
          tenantId: tenantA,
          action: 'viewed_logs',
          occurredAt: yesterday9,
        },
      });
    }

    const before = (await ok('ada', ANALYTICS)).logViewAnalytics;
    await ok('uma', LOGS);
    const after = (await ok('ada', ANALYTICS)).logViewAnalytics;

    expect(after.totalViews).toBe(before.totalViews + 1);
    expect(before.hourly[9]).toBeGreaterThanOrEqual(2);
    expect(before.forecast[9]).toBeGreaterThan(0);
    expect(before.peakHours).toContain(9);
    expect((await gql('uma', ANALYTICS)).errors?.[0]?.extensions.code).toBe('FORBIDDEN');
  });
});
