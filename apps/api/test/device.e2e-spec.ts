import type { INestApplication } from '@nestjs/common';
import type { MqttClient } from 'mqtt';
import request from 'supertest';
import { inject } from 'vitest';
import { PrismaService } from '../src/platform/database/prisma.service.js';
import { BROKER_ADMIN, connectDevice, publish, startMosquitto } from './support/mosquitto.js';
import { createTestApp } from './support/test-app.js';

const ROOT = { email: 'root@iot.test', password: 'root-password-123' };
const PASSWORD = 'a-long-enough-password';

interface GqlResponse {
  data: Record<string, any> | null;
  errors?: { message: string; extensions: { code: string } }[];
}

const DEVICE_FIELDS = 'id tenantId sensorId name status credentialsIssuedAt permittedUserIds';

describe('Devices over GraphQL (real database and broker)', () => {
  const databaseUrl = inject('databaseUrl');
  let app: INestApplication;
  let broker: Awaited<ReturnType<typeof startMosquitto>>;
  const openClients: MqttClient[] = [];
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const gql = async (as: string | null, query: string, variables: object = {}) => {
    const req = request(app.getHttpServer()).post('/graphql');
    if (as) req.set('authorization', `Bearer ${tokens[as]}`);
    return (await req.send({ query, variables })).body as GqlResponse;
  };
  const ok = async (as: string, query: string, variables: object = {}) => {
    const res = await gql(as, query, variables);
    if (!res.data || res.errors) throw new Error(JSON.stringify(res.errors));
    return res.data;
  };
  const codeOf = (res: GqlResponse) => res.errors?.[0]?.extensions.code;

  async function login(name: string, email: string, password = PASSWORD) {
    const res = await gql(null, 'mutation ($i: LoginInput!) { login(input: $i) { accessToken } }', {
      i: { email, password },
    });
    tokens[name] = res.data!.login.accessToken;
  }

  async function createUser(as: string, email: string, role: string, tenantId?: string) {
    const data = await ok(as, 'mutation ($i: CreateUserInput!) { createUser(input: $i) { id } }', {
      i: { email, displayName: email, role, password: PASSWORD, tenantId },
    });
    ids[email] = data.createUser.id;
  }

  beforeAll(async () => {
    const prisma = new PrismaService(databaseUrl);
    await prisma.$executeRawUnsafe(
      `TRUNCATE device.device_permissions, device.devices, identity.api_keys,
                identity.refresh_tokens, identity.users, identity.tenants CASCADE`,
    );
    await prisma.$disconnect();

    broker = await startMosquitto();
    app = await createTestApp({
      DATABASE_URL: databaseUrl,
      THROTTLE_LIMIT: '1000',
      LOGIN_THROTTLE_LIMIT: '1000',
      BOOTSTRAP_ADMIN_EMAIL: ROOT.email,
      BOOTSTRAP_ADMIN_PASSWORD: ROOT.password,
      MQTT_URL: broker.url,
      MQTT_PROVISIONER_USERNAME: BROKER_ADMIN.username,
      MQTT_PROVISIONER_PASSWORD: BROKER_ADMIN.password,
      MQTT_PUBLIC_URL: 'mqtts://mqtt.example.test:8883',
    });

    await login('root', ROOT.email, ROOT.password);
    for (const name of ['Acme', 'Globex']) {
      const data = await ok(
        'root',
        'mutation ($n: String!) { createTenant(input: { name: $n }) { id } }',
        {
          n: name,
        },
      );
      ids[name] = data.createTenant.id;
    }
    await createUser('root', 'admin@acme.test', 'COMPANY_ADMIN', ids.Acme);
    await createUser('root', 'admin@globex.test', 'COMPANY_ADMIN', ids.Globex);
    await login('acmeAdmin', 'admin@acme.test');
    await login('globexAdmin', 'admin@globex.test');
    await createUser('acmeAdmin', 'op1@acme.test', 'USER');
    await createUser('acmeAdmin', 'op2@acme.test', 'USER');
    await createUser('globexAdmin', 'op@globex.test', 'USER');
    await login('op1', 'op1@acme.test');
    await login('op2', 'op2@acme.test');

    const data = await ok(
      'acmeAdmin',
      `mutation { registerDevice(input: { sensorId: "temp_sensor_01", name: "Cold room" }) { ${DEVICE_FIELDS} } }`,
    );
    ids.device = data.registerDevice.id;
  });

  afterEach(async () => {
    await Promise.all(openClients.splice(0).map((c) => c.endAsync(true)));
  });

  afterAll(async () => {
    await app?.close();
    await broker?.container.stop();
  });

  it('registers a device in the company admin’s tenant', async () => {
    const data = await ok(
      'acmeAdmin',
      `query ($id: ID!) { device(id: $id) { ${DEVICE_FIELDS} } }`,
      {
        id: ids.device,
      },
    );

    expect(data.device).toMatchObject({
      tenantId: ids.Acme,
      sensorId: 'temp_sensor_01',
      status: 'ACTIVE',
      credentialsIssuedAt: null,
      permittedUserIds: [],
    });
  });

  it('issues MQTT credentials once; the device can then publish only on its own topics', async () => {
    const data = await ok(
      'acmeAdmin',
      `mutation ($id: ID!) { issueDeviceCredentials(deviceId: $id) {
         brokerUrl username password topics { telemetry heartbeat }
         device { credentialsIssuedAt } } }`,
      { id: ids.device },
    );
    const issued = data.issueDeviceCredentials;

    expect(issued).toMatchObject({
      brokerUrl: 'mqtts://mqtt.example.test:8883',
      username: 'temp_sensor_01',
      topics: { telemetry: `t/${ids.Acme}/d/temp_sensor_01/telemetry` },
    });
    expect(issued.device.credentialsIssuedAt).not.toBeNull();

    const device = await connectDevice(broker.url, issued.username, issued.password);
    openClients.push(device);
    await expect(publish(device, issued.topics.telemetry)).resolves.toBeUndefined();
    await expect(publish(device, `t/${ids.Globex}/d/temp_sensor_01/telemetry`)).rejects.toThrow(
      /not authori[sz]ed/i,
    );
  });

  it('shows a user only devices they were given access to', async () => {
    const before = await ok('op1', '{ devices(first: 10) { nodes { id } } }');
    const hidden = await gql('op1', 'query ($id: ID!) { device(id: $id) { id } }', {
      id: ids.device,
    });

    await ok(
      'acmeAdmin',
      'mutation ($id: ID!, $u: [ID!]!) { setDevicePermissions(deviceId: $id, userIds: $u) { id } }',
      { id: ids.device, u: [ids['op1@acme.test']] },
    );
    const after = await ok('op1', '{ devices(first: 10) { nodes { id name permittedUserIds } } }');
    const other = await ok('op2', '{ devices(first: 10) { nodes { id } } }');
    const asAdmin = await ok(
      'acmeAdmin',
      `query ($id: ID!) { device(id: $id) { permittedUserIds } }`,
      {
        id: ids.device,
      },
    );

    expect(before.devices.nodes).toEqual([]);
    expect(codeOf(hidden)).toBe('NOT_FOUND');
    // Users see the device, but not who else may see it.
    expect(after.devices.nodes).toEqual([
      { id: ids.device, name: 'Cold room', permittedUserIds: null },
    ]);
    expect(other.devices.nodes).toEqual([]);
    expect(asAdmin.device.permittedUserIds).toEqual([ids['op1@acme.test']]);
  });

  it('keeps users from managing devices they can see', async () => {
    const res = await gql('op1', 'mutation ($id: ID!) { deactivateDevice(deviceId: $id) { id } }', {
      id: ids.device,
    });

    expect(codeOf(res)).toBe('FORBIDDEN');
  });

  it('isolates tenants: other admins cannot see the device or grant it to foreign users', async () => {
    const seen = await gql('globexAdmin', 'query ($id: ID!) { device(id: $id) { id } }', {
      id: ids.device,
    });
    const foreignUser = await gql(
      'acmeAdmin',
      'mutation ($id: ID!, $u: [ID!]!) { setDevicePermissions(deviceId: $id, userIds: $u) { id } }',
      { id: ids.device, u: [ids['op@globex.test']] },
    );
    const list = await ok('globexAdmin', '{ devices(first: 10) { nodes { id } } }');

    expect(codeOf(seen)).toBe('NOT_FOUND');
    expect(codeOf(foreignUser)).toBe('BAD_USER_INPUT');
    expect(list.devices.nodes).toEqual([]);
  });

  it('rejects duplicate and malformed sensor ids', async () => {
    const duplicate = await gql(
      'globexAdmin',
      'mutation { registerDevice(input: { sensorId: "temp_sensor_01", name: "x" }) { id } }',
    );
    const malformed = await gql(
      'globexAdmin',
      'mutation { registerDevice(input: { sensorId: "a/#", name: "x" }) { id } }',
    );

    expect(codeOf(duplicate)).toBe('CONFLICT');
    expect(codeOf(malformed)).toBe('BAD_USER_INPUT');
  });

  it('deactivates: the device can no longer connect or get new credentials', async () => {
    const issued = (
      await ok(
        'acmeAdmin',
        'mutation ($id: ID!) { issueDeviceCredentials(deviceId: $id) { username password } }',
        { id: ids.device },
      )
    ).issueDeviceCredentials;

    const data = await ok(
      'acmeAdmin',
      'mutation ($id: ID!) { deactivateDevice(deviceId: $id) { status deactivatedAt } }',
      { id: ids.device },
    );
    const reissue = await gql(
      'acmeAdmin',
      'mutation ($id: ID!) { issueDeviceCredentials(deviceId: $id) { password } }',
      { id: ids.device },
    );

    expect(data.deactivateDevice.status).toBe('DEACTIVATED');
    expect(codeOf(reissue)).toBe('CONFLICT');
    await expect(connectDevice(broker.url, issued.username, issued.password)).rejects.toThrow(
      /not authori[sz]ed/i,
    );
  });
});
