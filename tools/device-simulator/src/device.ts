import mqtt, { type MqttClient } from 'mqtt';
import { invalidPayload, pickInvalidKind, shouldSendInvalid } from './faults.js';
import type { ProvisionedDevice } from './provisioning.js';
import type { Random } from './random.js';
import { initialState, nextState, toPayload } from './readings.js';

export interface DeviceOptions {
  readonly intervalMs: number;
  readonly heartbeatMs: number;
  readonly invalidRate: number;
  readonly ca: Buffer | undefined;
  readonly random: Random;
  readonly log: (line: string) => void;
}

export interface RunningDevice {
  /** Says "offline" and disconnects cleanly (no last will). */
  stop(): Promise<void>;
}

/**
 * One sensor: connects with an "offline" last will, says "online", then
 * publishes readings and heartbeats until stopped.
 */
export async function startDevice(
  device: ProvisionedDevice,
  options: DeviceOptions,
): Promise<RunningDevice> {
  const client: MqttClient = await mqtt.connectAsync(device.brokerUrl, {
    protocolVersion: 5,
    username: device.username,
    password: device.password,
    clientId: `${device.username}-sim`,
    ca: options.ca,
    reconnectPeriod: 2000,
    will: { topic: device.topics.status, payload: Buffer.from('offline'), qos: 1, retain: false },
  });
  await client.publishAsync(device.topics.status, 'online', { qos: 1 });
  options.log(`${device.sensorId} online`);

  let state = initialState(options.random);
  const publishReading = () => {
    const now = new Date();
    let payload: string;
    if (shouldSendInvalid(options.random, options.invalidRate)) {
      const kind = pickInvalidKind(options.random);
      payload = invalidPayload(kind, device.sensorId, now);
      options.log(`${device.sensorId} sends a broken message (${kind})`);
    } else {
      state = nextState(state, options.random);
      payload = toPayload(device.sensorId, state, now);
    }
    client.publish(device.topics.telemetry, payload, { qos: 1 });
  };
  const timers = [
    setInterval(publishReading, options.intervalMs),
    setInterval(() => client.publish(device.topics.heartbeat, '', { qos: 0 }), options.heartbeatMs),
  ];
  publishReading();

  return {
    async stop() {
      timers.forEach(clearInterval);
      await client.publishAsync(device.topics.status, 'offline', { qos: 1 });
      await client.endAsync();
      options.log(`${device.sensorId} offline`);
    },
  };
}
