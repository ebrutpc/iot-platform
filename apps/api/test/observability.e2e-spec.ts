import type { INestApplication } from '@nestjs/common';
import { InMemorySpanExporter, type ReadableSpan } from '@opentelemetry/sdk-trace';
import type { MqttClient } from 'mqtt';
import request from 'supertest';
import { inject } from 'vitest';
import { MqttDeviceSubscriber } from '../src/modules/ingestion/infrastructure/mqtt/mqtt-device-subscriber.js';
import { READINGS_CONSUMER } from '../src/modules/telemetry/telemetry.module.js';
import { PrismaService } from '../src/platform/database/prisma.service.js';
import type { PulsarConsumer } from '../src/platform/messaging/pulsar-consumer.js';
import { SPAN_EXPORTER } from '../src/platform/observability/observability.module.js';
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

interface GqlResponse {
  data: Record<string, any> | null;
  errors?: unknown[];
}

describe('Observability: metrics and one trace from MQTT to the database', () => {
  const databaseUrl = inject('databaseUrl');
  const pulsarUrl = inject('pulsarUrl');
  const spans = new InMemorySpanExporter();
  let app: INestApplication;
  let broker: Awaited<ReturnType<typeof startMosquitto>>;
  let device: MqttClient;
  let token: string;
  let deviceId: string;
  let topic: string;

  const ok = async (query: string, variables: object = {}) => {
    const req = request(app.getHttpServer()).post('/graphql');
    if (token) req.set('authorization', `Bearer ${token}`);
    const res = (await req.send({ query, variables })).body as GqlResponse;
    if (!res.data || res.errors) throw new Error(JSON.stringify(res.errors));
    return res.data;
  };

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
    app = await createTestApp(
      {
        DATABASE_URL: databaseUrl,
        BOOTSTRAP_ADMIN_EMAIL: ROOT.email,
        BOOTSTRAP_ADMIN_PASSWORD: ROOT.password,
        MQTT_URL: broker.url,
        MQTT_PROVISIONER_USERNAME: BROKER_ADMIN.username,
        MQTT_PROVISIONER_PASSWORD: BROKER_ADMIN.password,
        MQTT_INGESTION_USERNAME: INGESTION.username,
        MQTT_INGESTION_PASSWORD: INGESTION.password,
        MQTT_INGESTION_CLIENT_ID: 'iot-ingestion-observability-e2e',
        PULSAR_URL: pulsarUrl,
      },
      [],
      (builder) => builder.overrideProvider(SPAN_EXPORTER).useValue(spans),
    );
    await app.get(MqttDeviceSubscriber).whenSubscribed();
    await app.get<PulsarConsumer>(READINGS_CONSUMER).whenStarted();

    token = (
      await ok('mutation ($i: LoginInput!) { login(input: $i) { accessToken } }', { i: ROOT })
    ).login.accessToken as string;
    const tenantId = (await ok('mutation { createTenant(input: { name: "Traced" }) { id } }'))
      .createTenant.id as string;
    deviceId = (
      await ok(
        'mutation ($t: ID) { registerDevice(input: { sensorId: "traced_1", name: "Traced", tenantId: $t }) { id } }',
        { t: tenantId },
      )
    ).registerDevice.id as string;
    const issued = (
      await ok(
        'mutation ($id: ID!) { issueDeviceCredentials(deviceId: $id) { username password topics { telemetry } } }',
        { id: deviceId },
      )
    ).issueDeviceCredentials;
    topic = issued.topics.telemetry as string;
    device = await connectDevice(broker.url, issued.username as string, issued.password as string);
  });

  afterAll(async () => {
    await device?.endAsync(true);
    await app?.close();
    await broker?.container.stop();
  });

  it('serves Prometheus metrics at /metrics without authentication', async () => {
    const res = await request(app.getHttpServer()).get('/metrics');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/plain/);
    for (const name of [
      'iot_ingested_messages_total',
      'iot_messages_processed_total',
      'iot_devices_online',
      'iot_outbox_pending',
      'process_cpu_user_seconds_total',
    ]) {
      expect(res.text).toContain(name);
    }
  });

  it('follows one reading in one trace: MQTT → ingestion → Pulsar → writer → TimescaleDB', async () => {
    spans.reset();
    await publish(
      device,
      topic,
      JSON.stringify({
        sensor_id: 'traced_1',
        timestamp: Math.floor(Date.now() / 1000),
        temperature: 5,
        humidity: 50,
      }),
    );

    let trace: ReadableSpan[] = [];
    await vi.waitFor(
      () => {
        const ingest = spans.getFinishedSpans().find((s) => s.name === 'ingest telemetry');
        expect(ingest).toBeDefined();
        trace = spans
          .getFinishedSpans()
          .filter((s) => s.spanContext().traceId === ingest!.spanContext().traceId);
        expect(trace.map((s) => s.name)).toContain('process telemetry.raw.v1');
        expect(trace.some((s) => s.name.startsWith('prisma:'))).toBe(true);
      },
      { timeout: 15_000, interval: 200 },
    );

    const byName = (name: string) => trace.find((s) => s.name === name)!;
    const ingest = byName('ingest telemetry');
    const publishSpan = byName('publish telemetry.raw.v1');
    const process = byName('process telemetry.raw.v1');
    expect(ingest.parentSpanContext).toBeUndefined(); // the device sent no trace: it starts here
    expect(publishSpan.parentSpanContext?.spanId).toBe(ingest.spanContext().spanId);
    expect(process.parentSpanContext?.spanId).toBe(publishSpan.spanContext().spanId);
  });
});
