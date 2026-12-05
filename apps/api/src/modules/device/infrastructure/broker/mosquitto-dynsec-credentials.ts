import { randomUUID } from 'node:crypto';
import mqtt, { type IClientOptions, type MqttClient } from 'mqtt';
import type { BrokerCredentials } from '../../application/ports.js';

const CONTROL_TOPIC = '$CONTROL/dynamic-security/v1';
const RESPONSE_TOPIC = `${CONTROL_TOPIC}/response`;
const NOT_FOUND = /not found/i;

export interface DynsecOptions {
  url: string;
  username: string;
  password: string;
  /** PEM of the CA that signed the broker certificate (mqtts://). */
  ca?: Buffer;
  timeoutMs?: number;
}

interface DynsecCommand {
  command: string;
  [field: string]: unknown;
}

interface DynsecResponse {
  command: string;
  error?: string;
  correlationData?: string;
}

/**
 * BrokerCredentials over Mosquitto's Dynamic Security plugin: commands are JSON
 * messages on $CONTROL/dynamic-security/v1, answered on .../response.
 *
 * Each device gets its own client (username = sensor id) and its own role
 * `device:<sensorId>` that allows publishing only below t/<tenant>/d/<sensor>/.
 * The connection is opened lazily, on the first command.
 */
export class MosquittoDynsecCredentials implements BrokerCredentials {
  private client?: Promise<MqttClient>;
  private readonly pending = new Map<
    string,
    { settle: (response: DynsecResponse) => void; cancel: () => void }
  >();

  constructor(private readonly options: DynsecOptions) {}

  async grant(sensorId: string, password: string, topicPrefix: string): Promise<void> {
    const rolename = roleOf(sensorId);
    // Delete-then-create makes grant idempotent and disconnects sessions that
    // still use an old password.
    await this.run(
      [
        { command: 'deleteClient', username: sensorId },
        { command: 'deleteRole', rolename },
      ],
      NOT_FOUND,
    );
    await this.run([
      {
        command: 'createRole',
        rolename,
        acls: [
          { acltype: 'publishClientSend', topic: `${topicPrefix}/#`, priority: 0, allow: true },
        ],
      },
      { command: 'createClient', username: sensorId, password, roles: [{ rolename }] },
    ]);
  }

  async revoke(sensorId: string): Promise<void> {
    await this.run(
      [
        { command: 'deleteClient', username: sensorId },
        { command: 'deleteRole', rolename: roleOf(sensorId) },
      ],
      NOT_FOUND,
    );
  }

  /** Nest lifecycle hook: close the broker connection on shutdown. */
  onModuleDestroy(): Promise<void> {
    return this.close();
  }

  async close(): Promise<void> {
    const client = await this.client?.catch(() => undefined);
    this.client = undefined;
    await client?.endAsync();
  }

  /** Sends commands in one message and fails on any error not matching `ignore`. */
  private async run(commands: DynsecCommand[], ignore?: RegExp): Promise<void> {
    const client = await this.connection();
    const requests = commands.map((command) => ({ ...command, correlationData: randomUUID() }));
    const answers = Promise.all(requests.map((request) => this.awaitResponse(request)));

    try {
      await client.publishAsync(CONTROL_TOPIC, JSON.stringify({ commands: requests }), { qos: 1 });
    } catch (error) {
      for (const request of requests) this.pending.get(request.correlationData)?.cancel();
      answers.catch(() => undefined); // already failing with the publish error
      throw error;
    }

    for (const response of await answers) {
      if (response.error && !ignore?.test(response.error)) {
        throw new Error(`Broker refused "${response.command}": ${response.error}`);
      }
    }
  }

  private awaitResponse(request: DynsecCommand & { correlationData: string }) {
    return new Promise<DynsecResponse>((resolve, reject) => {
      const id = request.correlationData;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Broker did not answer "${request.command}" in time`));
      }, this.options.timeoutMs ?? 5000);
      this.pending.set(id, {
        settle: (response) => {
          clearTimeout(timer);
          this.pending.delete(id);
          resolve(response);
        },
        cancel: () => {
          clearTimeout(timer);
          this.pending.delete(id);
          reject(new Error('cancelled'));
        },
      });
    });
  }

  private connection(): Promise<MqttClient> {
    this.client ??= this.connect().catch((error: unknown) => {
      this.client = undefined; // let the next call retry
      throw error;
    });
    return this.client;
  }

  private async connect(): Promise<MqttClient> {
    const options: IClientOptions = {
      username: this.options.username,
      password: this.options.password,
      clientId: `iot-provisioner-${randomUUID()}`,
      protocolVersion: 5,
      connectTimeout: this.options.timeoutMs ?? 5000,
      ...(this.options.ca && { ca: this.options.ca }),
    };
    const client = await mqtt.connectAsync(this.options.url, options);
    client.on('message', (topic, payload) => {
      if (topic !== RESPONSE_TOPIC) return;
      const { responses = [] } = JSON.parse(payload.toString()) as { responses?: DynsecResponse[] };
      for (const response of responses) {
        if (response.correlationData) this.pending.get(response.correlationData)?.settle(response);
      }
    });
    await client.subscribeAsync(RESPONSE_TOPIC, { qos: 1 });
    return client;
  }
}

function roleOf(sensorId: string): string {
  return `device:${sensorId}`;
}
