import { Module } from '@nestjs/common';
import type Pulsar from 'pulsar-client';
import { TELEMETRY_RAW_V1 } from '../../contracts/telemetry.v1.js';
import { PrismaService } from '../../platform/database/prisma.service.js';
import { provideClass } from '../../platform/di/provide-class.js';
import { PulsarConsumer } from '../../platform/messaging/pulsar-consumer.js';
import { PULSAR_CLIENT } from '../../platform/messaging/pulsar.module.js';
import { pulsarTopic } from '../../platform/messaging/pulsar-topic.js';
import type { Principal } from '../../shared/auth/principal.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/app-config.js';
import { DeviceFacade, DeviceModule } from '../device/index.js';
import {
  DEVICE_ACCESS,
  READING_READER,
  READING_WRITER,
  type DeviceAccess,
} from './application/ports.js';
import { GetDeviceReadings } from './application/use-cases/get-device-readings.js';
import { RecordReading } from './application/use-cases/record-reading.js';
import { readingEventHandler } from './infrastructure/messaging/reading-event-handler.js';
import { PrismaReadingRepository } from './infrastructure/persistence/prisma-reading.repository.js';
import { DeviceReadingsResolver } from './presentation/graphql/device-readings.resolver.js';

/** DI token of the telemetry.raw.v1 consumer that stores readings. */
export const READINGS_CONSUMER = Symbol('ReadingsConsumer');

/** Subscription of the writer; Key_Shared, so instances split the stream by sensor. */
const SUBSCRIPTION = 'telemetry-writer';
const MAX_REDELIVERIES = 5;
const NACK_REDELIVERY_MS = 2_000;

/**
 * Telemetry: stores readings from telemetry.raw.v1 in a TimescaleDB hypertable
 * (idempotently) and serves them as Device.readings.
 */
@Module({
  imports: [DeviceModule],
  providers: [
    provideClass(RecordReading, [READING_WRITER]),
    provideClass(GetDeviceReadings, [READING_READER, DEVICE_ACCESS]),
    provideClass(PrismaReadingRepository, [PrismaService]),
    { provide: READING_WRITER, useExisting: PrismaReadingRepository },
    { provide: READING_READER, useExisting: PrismaReadingRepository },
    {
      provide: DEVICE_ACCESS,
      inject: [DeviceFacade],
      useFactory: (devices: DeviceFacade): DeviceAccess => ({
        canView: (actor: Principal, deviceId: string) => devices.canView(actor, deviceId),
      }),
    },
    {
      provide: READINGS_CONSUMER,
      inject: [PULSAR_CLIENT, APP_CONFIG, RecordReading],
      useFactory: (client: Pulsar.Client, config: AppConfig, record: RecordReading) => {
        const topic = pulsarTopic(config.pulsar.namespace, TELEMETRY_RAW_V1);
        return new PulsarConsumer(
          client,
          {
            topic,
            subscription: SUBSCRIPTION,
            // Pulsar's naming convention for dead letter topics.
            deadLetterTopic: `${topic}-${SUBSCRIPTION}-DLQ`,
            maxRedeliveries: MAX_REDELIVERIES,
            nackRedeliveryMs: NACK_REDELIVERY_MS,
          },
          readingEventHandler(record),
        );
      },
    },
    DeviceReadingsResolver,
  ],
})
export class TelemetryModule {}
