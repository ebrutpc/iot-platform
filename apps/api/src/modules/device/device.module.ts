import { Module } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import type Pulsar from 'pulsar-client';
import { DEVICE_PRESENCE_V1 } from '../../contracts/device.v1.js';
import { PrismaService } from '../../platform/database/prisma.service.js';
import { provideClass } from '../../platform/di/provide-class.js';
import { OutboxRelay } from '../../platform/messaging/outbox/outbox.js';
import { PulsarConsumer } from '../../platform/messaging/pulsar-consumer.js';
import type { PulsarPublisher } from '../../platform/messaging/pulsar-publisher.js';
import { PULSAR_CLIENT, PULSAR_PUBLISHER } from '../../platform/messaging/pulsar.module.js';
import { pulsarTopic } from '../../platform/messaging/pulsar-topic.js';
import { PeriodicTask } from '../../platform/scheduling/periodic-task.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/app-config.js';
import { IdentityModule } from '../identity/index.js';
import { DeviceFacade } from './application/device-facade.js';
import {
  BROKER_CREDENTIALS,
  CONNECTIVITY_REPOSITORY,
  CONNECTIVITY_SETTINGS,
  DEVICE_CLOCK,
  DEVICE_REPOSITORY,
  DEVICE_SETTINGS,
  IDENTITY_LOOKUP,
} from './application/ports.js';
import { DeactivateDevice } from './application/use-cases/deactivate-device.js';
import { DetectOfflineDevices } from './application/use-cases/detect-offline-devices.js';
import { GetConnectivity } from './application/use-cases/get-connectivity.js';
import { GetDevice } from './application/use-cases/get-device.js';
import { IssueDeviceCredentials } from './application/use-cases/issue-device-credentials.js';
import { ListDevices } from './application/use-cases/list-devices.js';
import { RecordPresence } from './application/use-cases/record-presence.js';
import { RegisterDevice } from './application/use-cases/register-device.js';
import { SetDevicePermissions } from './application/use-cases/set-device-permissions.js';
import { MosquittoDynsecCredentials } from './infrastructure/broker/mosquitto-dynsec-credentials.js';
import { IdentityLookupAdapter } from './infrastructure/identity-lookup.adapter.js';
import { registerDeviceGauges } from './infrastructure/metrics/device-gauges.js';
import { presenceEventHandler } from './infrastructure/messaging/presence-event-handler.js';
import {
  DEVICE_OUTBOX_TABLE,
  PrismaConnectivityRepository,
} from './infrastructure/persistence/prisma-connectivity.repository.js';
import { PrismaDeviceRepository } from './infrastructure/persistence/prisma-device.repository.js';
import { DeviceResolver } from './presentation/graphql/device.resolver.js';

/** DI tokens of the background parts of connectivity (resolved by e2e tests). */
export const PRESENCE_CONSUMER = Symbol('PresenceConsumer');
export const OFFLINE_SWEEP = Symbol('OfflineSweep');
export const DEVICE_OUTBOX_RELAY = Symbol('DeviceOutboxRelay');
const DEVICE_GAUGES = Symbol('DeviceGauges');

/** Key_Shared by sensor, so one device's heartbeats and last will stay in order. */
const PRESENCE_SUBSCRIPTION = 'device-connectivity';
const OUTBOX_RELAY_INTERVAL_MS = 1_000;

/**
 * Device: registry, MQTT credentials (Mosquitto Dynamic Security), user →
 * device access and connectivity (heartbeats, last will, timeout sweep;
 * changes published through the module's transactional outbox).
 * Exposes DeviceFacade to other modules.
 */
@Module({
  imports: [IdentityModule],
  providers: [
    // Plain use-case classes; token order = constructor parameter order.
    provideClass(RegisterDevice, [DEVICE_REPOSITORY, IDENTITY_LOOKUP]),
    provideClass(ListDevices, [DEVICE_REPOSITORY]),
    provideClass(GetDevice, [DEVICE_REPOSITORY]),
    provideClass(IssueDeviceCredentials, [
      DEVICE_REPOSITORY,
      BROKER_CREDENTIALS,
      DEVICE_CLOCK,
      DEVICE_SETTINGS,
    ]),
    provideClass(SetDevicePermissions, [DEVICE_REPOSITORY, IDENTITY_LOOKUP]),
    provideClass(DeactivateDevice, [DEVICE_REPOSITORY, BROKER_CREDENTIALS, DEVICE_CLOCK]),
    provideClass(DeviceFacade, [DEVICE_REPOSITORY]),
    provideClass(RecordPresence, [CONNECTIVITY_REPOSITORY]),
    provideClass(DetectOfflineDevices, [
      CONNECTIVITY_REPOSITORY,
      DEVICE_CLOCK,
      CONNECTIVITY_SETTINGS,
    ]),
    provideClass(GetConnectivity, [CONNECTIVITY_REPOSITORY]),
    DeviceResolver,
    { provide: DEVICE_REPOSITORY, useClass: PrismaDeviceRepository },
    { provide: CONNECTIVITY_REPOSITORY, useClass: PrismaConnectivityRepository },
    { provide: IDENTITY_LOOKUP, useClass: IdentityLookupAdapter },
    {
      provide: CONNECTIVITY_SETTINGS,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => ({ offlineAfterMs: config.connectivity.offlineAfterMs }),
    },
    {
      provide: PRESENCE_CONSUMER,
      inject: [PULSAR_CLIENT, APP_CONFIG, RecordPresence],
      useFactory: (client: Pulsar.Client, config: AppConfig, record: RecordPresence) => {
        const topic = pulsarTopic(config.pulsar.namespace, DEVICE_PRESENCE_V1);
        return new PulsarConsumer(
          client,
          {
            topic,
            subscription: PRESENCE_SUBSCRIPTION,
            deadLetterTopic: `${topic}-${PRESENCE_SUBSCRIPTION}-DLQ`,
            maxRedeliveries: 5,
            nackRedeliveryMs: 1_000,
          },
          presenceEventHandler(record),
        );
      },
    },
    {
      provide: OFFLINE_SWEEP,
      inject: [APP_CONFIG, DetectOfflineDevices],
      useFactory: (config: AppConfig, detect: DetectOfflineDevices) =>
        new PeriodicTask('offline-sweep', config.connectivity.sweepIntervalMs, () =>
          detect.execute(),
        ),
    },
    { provide: DEVICE_GAUGES, inject: [PrismaService], useFactory: registerDeviceGauges },
    {
      provide: DEVICE_OUTBOX_RELAY,
      inject: [PrismaService, PULSAR_PUBLISHER],
      useFactory: (prisma: PrismaService, publisher: PulsarPublisher) => {
        const relay = new OutboxRelay(prisma, DEVICE_OUTBOX_TABLE, publisher);
        return new PeriodicTask('device-outbox', OUTBOX_RELAY_INTERVAL_MS, () => relay.drain());
      },
    },
    { provide: DEVICE_CLOCK, useValue: { now: () => new Date() } },
    {
      provide: DEVICE_SETTINGS,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => ({ mqttPublicUrl: config.mqtt.publicUrl }),
    },
    {
      provide: BROKER_CREDENTIALS,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) =>
        new MosquittoDynsecCredentials({
          url: config.mqtt.url,
          ...config.mqtt.provisioner,
          ...(config.mqtt.caFile && { ca: readFileSync(config.mqtt.caFile) }),
        }),
    },
  ],
  exports: [DeviceFacade],
})
export class DeviceModule {}
