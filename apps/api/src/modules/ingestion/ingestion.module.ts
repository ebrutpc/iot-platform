import { Module } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import type Pulsar from 'pulsar-client';
import { provideClass } from '../../platform/di/provide-class.js';
import { PULSAR_CLIENT } from '../../platform/messaging/pulsar.module.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/app-config.js';
import { DeviceFacade, DeviceModule } from '../device/index.js';
import {
  DEVICE_DIRECTORY,
  INGESTION_CLOCK,
  TELEMETRY_EVENT_PUBLISHER,
} from './application/ports.js';
import { IngestTelemetry } from './application/use-cases/ingest-telemetry.js';
import { CachedDeviceDirectory } from './infrastructure/cached-device-directory.js';
import { MqttTelemetrySubscriber } from './infrastructure/mqtt/mqtt-telemetry-subscriber.js';
import { PulsarTelemetryPublisher } from './infrastructure/pulsar/pulsar-telemetry-publisher.js';

/**
 * Ingestion: the platform's only MQTT entry point. Device telemetry is
 * validated, attributed to its device and tenant, and forwarded to Pulsar
 * (telemetry.raw.v1, or telemetry.invalid.v1 with the reason). It stores
 * nothing itself, so it scales out by just running more instances.
 */
@Module({
  imports: [DeviceModule],
  providers: [
    provideClass(IngestTelemetry, [DEVICE_DIRECTORY, TELEMETRY_EVENT_PUBLISHER, INGESTION_CLOCK]),
    {
      provide: DEVICE_DIRECTORY,
      inject: [DeviceFacade],
      useFactory: (devices: DeviceFacade) =>
        new CachedDeviceDirectory(devices, { ttlMs: 30_000, maxEntries: 10_000 }),
    },
    {
      provide: TELEMETRY_EVENT_PUBLISHER,
      inject: [PULSAR_CLIENT, APP_CONFIG],
      useFactory: (client: Pulsar.Client, config: AppConfig) =>
        new PulsarTelemetryPublisher(client, config.pulsar.namespace),
    },
    { provide: INGESTION_CLOCK, useValue: { now: () => new Date() } },
    {
      provide: MqttTelemetrySubscriber,
      inject: [APP_CONFIG, IngestTelemetry],
      useFactory: (config: AppConfig, ingest: IngestTelemetry) =>
        new MqttTelemetrySubscriber(
          {
            url: config.mqtt.url,
            username: config.mqtt.ingestion.username,
            password: config.mqtt.ingestion.password,
            clientId: config.mqtt.ingestion.clientId ?? `iot-ingestion-${hostname()}`,
            sessionExpirySeconds: config.mqtt.ingestion.sessionExpirySeconds,
            ...(config.mqtt.caFile && { ca: readFileSync(config.mqtt.caFile) }),
          },
          ingest,
        ),
    },
  ],
})
export class IngestionModule {}
