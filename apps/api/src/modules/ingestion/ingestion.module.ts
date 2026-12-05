import { Module } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { provideClass } from '../../platform/di/provide-class.js';
import type { PulsarPublisher } from '../../platform/messaging/pulsar-publisher.js';
import { PULSAR_PUBLISHER } from '../../platform/messaging/pulsar.module.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/app-config.js';
import { DeviceFacade, DeviceModule } from '../device/index.js';
import {
  DEVICE_DIRECTORY,
  INGESTION_CLOCK,
  INGESTION_EVENT_PUBLISHER,
} from './application/ports.js';
import { IngestPresence } from './application/use-cases/ingest-presence.js';
import { IngestTelemetry } from './application/use-cases/ingest-telemetry.js';
import { CachedDeviceDirectory } from './infrastructure/cached-device-directory.js';
import { DeviceMessageRouter } from './infrastructure/mqtt/device-message-router.js';
import { MqttDeviceSubscriber } from './infrastructure/mqtt/mqtt-device-subscriber.js';
import { PulsarIngestionPublisher } from './infrastructure/pulsar/pulsar-ingestion-publisher.js';

/**
 * Ingestion: the platform's only MQTT entry point. Device messages are
 * validated, attributed to their device and tenant, and forwarded to Pulsar:
 * readings to telemetry.raw.v1 (or telemetry.invalid.v1 with the reason),
 * heartbeats and last wills to device.presence.v1. It stores nothing itself,
 * so it scales out by just running more instances.
 */
@Module({
  imports: [DeviceModule],
  providers: [
    provideClass(IngestTelemetry, [DEVICE_DIRECTORY, INGESTION_EVENT_PUBLISHER, INGESTION_CLOCK]),
    provideClass(IngestPresence, [DEVICE_DIRECTORY, INGESTION_EVENT_PUBLISHER, INGESTION_CLOCK]),
    {
      provide: DEVICE_DIRECTORY,
      inject: [DeviceFacade],
      useFactory: (devices: DeviceFacade) =>
        new CachedDeviceDirectory(devices, { ttlMs: 30_000, maxEntries: 10_000 }),
    },
    {
      provide: INGESTION_EVENT_PUBLISHER,
      inject: [PULSAR_PUBLISHER],
      useFactory: (pulsar: PulsarPublisher) => new PulsarIngestionPublisher(pulsar),
    },
    { provide: INGESTION_CLOCK, useValue: { now: () => new Date() } },
    {
      provide: MqttDeviceSubscriber,
      inject: [APP_CONFIG, IngestTelemetry, IngestPresence],
      useFactory: (config: AppConfig, telemetry: IngestTelemetry, presence: IngestPresence) =>
        new MqttDeviceSubscriber(
          {
            url: config.mqtt.url,
            username: config.mqtt.ingestion.username,
            password: config.mqtt.ingestion.password,
            clientId: config.mqtt.ingestion.clientId ?? `iot-ingestion-${hostname()}`,
            sessionExpirySeconds: config.mqtt.ingestion.sessionExpirySeconds,
            ...(config.mqtt.caFile && { ca: readFileSync(config.mqtt.caFile) }),
          },
          new DeviceMessageRouter(telemetry, presence),
        ),
    },
  ],
})
export class IngestionModule {}
