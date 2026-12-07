#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseConfig, USAGE } from './config.js';
import { startDevice, type RunningDevice } from './device.js';
import { connectToApi, provisionDevices } from './provisioning.js';
import { seededRandom } from './random.js';

const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);

async function main(): Promise<void> {
  if (process.argv.includes('--help')) {
    console.log(USAGE);
    return;
  }
  const config = parseConfig(process.argv.slice(2), process.env);
  const api = await connectToApi(config.apiUrl, { email: config.email, password: config.password });
  const devices = await provisionDevices(api, {
    prefix: config.prefix,
    count: config.devices,
    tenantId: config.tenantId,
  });
  log(`provisioned ${devices.length} device(s): ${devices.map((d) => d.sensorId).join(', ')}`);

  const ca = config.caFile ? readFileSync(config.caFile) : undefined;
  const random = config.seed === undefined ? Math.random : seededRandom(config.seed);
  const running: RunningDevice[] = await Promise.all(
    devices.map((device) =>
      startDevice(device, {
        intervalMs: config.intervalMs,
        heartbeatMs: config.heartbeatMs,
        invalidRate: config.invalidRate,
        ca,
        random,
        log,
      }),
    ),
  );

  // Ctrl+C: clean shutdown, devices report "offline" themselves.
  // Kill the process (kill -9) instead to see the broker publish their last will.
  process.once('SIGINT', () => {
    void Promise.all(running.map((device) => device.stop())).then(() => process.exit(0));
  });
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
