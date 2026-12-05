import mqtt, { type IClientOptions, type MqttClient } from 'mqtt';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';

export const BROKER_ADMIN = { username: 'iot-provisioner', password: 'provisioner-test-pw' };

/**
 * A real Mosquitto 2 (same image as docker-compose) with the Dynamic Security
 * plugin, an initialised admin client and a plaintext listener for tests.
 */
export async function startMosquitto(): Promise<{ container: StartedTestContainer; url: string }> {
  const conf = [
    'per_listener_settings false',
    'allow_anonymous false',
    'plugin /usr/lib/mosquitto_dynamic_security.so',
    'plugin_opt_config_file /mosquitto/data/dynamic-security.json',
    'listener 1883 0.0.0.0',
  ].join('\n');
  const container = await new GenericContainer('eclipse-mosquitto:2.0.23')
    .withCopyContentToContainer([{ content: conf, target: '/mosquitto/config/test.conf' }])
    .withCommand([
      'sh',
      '-c',
      `mosquitto_ctrl dynsec init /mosquitto/data/dynamic-security.json ${BROKER_ADMIN.username} ${BROKER_ADMIN.password} >/dev/null &&
       chown -R mosquitto:mosquitto /mosquitto/data &&
       exec mosquitto -c /mosquitto/config/test.conf`,
    ])
    .withExposedPorts(1883)
    .withWaitStrategy(Wait.forLogMessage(/running/))
    .start();
  return { container, url: `mqtt://${container.getHost()}:${container.getMappedPort(1883)}` };
}

/** Connects like a device would (MQTT 5, no reconnect); rejects if the broker refuses. */
export function connectDevice(
  url: string,
  username: string,
  password: string,
  options: Pick<IClientOptions, 'will'> = {},
): Promise<MqttClient> {
  return new Promise((resolve, reject) => {
    const client = mqtt.connect(url, {
      username,
      password,
      clientId: `${username}-${Math.random().toString(16).slice(2)}`,
      protocolVersion: 5,
      reconnectPeriod: 0,
      connectTimeout: 3000,
      ...options,
    });
    client.once('connect', () => resolve(client));
    client.once('error', (error) => {
      client.end(true);
      reject(error);
    });
  });
}

/** QoS 1 publish; rejects when the broker answers "not authorized". */
export function publish(client: MqttClient, topic: string, payload = '{}'): Promise<void> {
  return new Promise((resolve, reject) => {
    client.publish(topic, payload, { qos: 1 }, (error) => (error ? reject(error) : resolve()));
  });
}

export interface TestBrokerClient {
  username: string;
  password: string;
  /** Dynamic Security ACLs, e.g. { acltype: 'publishClientSend', topic: 't/x/d/s1/#' }. */
  acls: { acltype: string; topic: string }[];
}

/** Creates a broker client with its own role through the Dynamic Security API. */
export async function addBrokerClient(url: string, client: TestBrokerClient): Promise<void> {
  const admin = await connectDevice(url, BROKER_ADMIN.username, BROKER_ADMIN.password);
  const rolename = `test-${client.username}`;
  const commands = [
    { command: 'createRole', rolename },
    ...client.acls.map((acl) => ({ command: 'addRoleACL', rolename, allow: true, ...acl })),
    {
      command: 'createClient',
      username: client.username,
      password: client.password,
      roles: [{ rolename }],
    },
  ];
  try {
    await admin.subscribeAsync('$CONTROL/dynamic-security/v1/response', { qos: 1 });
    const response = new Promise<{ responses: { command: string; error?: string }[] }>((resolve) =>
      admin.once('message', (_topic, payload) => resolve(JSON.parse(String(payload)))),
    );
    await admin.publishAsync('$CONTROL/dynamic-security/v1', JSON.stringify({ commands }), {
      qos: 1,
    });
    const failed = (await response).responses.filter((r) => r.error);
    if (failed.length) throw new Error(`dynsec: ${JSON.stringify(failed)}`);
  } finally {
    await admin.endAsync(true);
  }
}

/** Ends a persistent MQTT session (and drops what the broker queued for it). */
export async function discardSession(
  url: string,
  username: string,
  password: string,
  clientId: string,
) {
  const client = await mqtt.connectAsync(url, {
    username,
    password,
    clientId,
    protocolVersion: 5,
    clean: true,
    reconnectPeriod: 0,
  });
  await client.endAsync();
}
