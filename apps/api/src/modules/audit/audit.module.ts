import { Module } from '@nestjs/common';
import type Pulsar from 'pulsar-client';
import { DEVICE_CONNECTIVITY_CHANGED_V1 } from '../../contracts/device.v1.js';
import { TELEMETRY_INVALID_V1 } from '../../contracts/telemetry.v1.js';
import { PrismaService } from '../../platform/database/prisma.service.js';
import { provideClass } from '../../platform/di/provide-class.js';
import { PulsarConsumer, type MessageHandler } from '../../platform/messaging/pulsar-consumer.js';
import { PULSAR_CLIENT } from '../../platform/messaging/pulsar.module.js';
import { pulsarTopic } from '../../platform/messaging/pulsar-topic.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/app-config.js';
import { DeviceFacade, DeviceModule } from '../device/index.js';
import {
  ACTIVITY_REPOSITORY,
  AUDIT_CLOCK,
  AUDIT_DEVICE_ACCESS,
  LOG_REPOSITORY,
  type DeviceAccess,
} from './application/ports.js';
import { GetLogViewAnalytics } from './application/use-cases/get-log-view-analytics.js';
import { ListLogViews } from './application/use-cases/list-log-views.js';
import { RecordLogEntry } from './application/use-cases/record-log-entry.js';
import { ViewLogs } from './application/use-cases/view-logs.js';
import {
  connectivityLogHandler,
  rejectedTelemetryLogHandler,
} from './infrastructure/messaging/log-event-handlers.js';
import {
  PrismaActivityRepository,
  PrismaLogRepository,
} from './infrastructure/persistence/prisma-audit.repositories.js';
import { AuditResolver } from './presentation/graphql/audit.resolver.js';

/** DI tokens of the consumers that build the log (resolved by e2e tests). */
export const CONNECTIVITY_LOG_CONSUMER = Symbol('ConnectivityLogConsumer');
export const REJECTED_TELEMETRY_LOG_CONSUMER = Symbol('RejectedTelemetryLogConsumer');

const SUBSCRIPTION = 'audit-log';

const logConsumer = (
  token: symbol,
  topic: string,
  handler: (record: RecordLogEntry) => MessageHandler,
) => ({
  provide: token,
  inject: [PULSAR_CLIENT, APP_CONFIG, RecordLogEntry],
  useFactory: (client: Pulsar.Client, config: AppConfig, record: RecordLogEntry) => {
    const fullTopic = pulsarTopic(config.pulsar.namespace, topic);
    return new PulsarConsumer(
      client,
      {
        topic: fullTopic,
        subscription: SUBSCRIPTION,
        deadLetterTopic: `${fullTopic}-${SUBSCRIPTION}-DLQ`,
        maxRedeliveries: 5,
        nackRedeliveryMs: 2_000,
      },
      handler(record),
    );
  },
});

/**
 * Audit: the operational log (device connectivity changes, rejected
 * telemetry; built from events, idempotently) and who looked at it, with
 * analytics of when users look.
 */
@Module({
  imports: [DeviceModule],
  providers: [
    provideClass(RecordLogEntry, [LOG_REPOSITORY]),
    provideClass(ViewLogs, [LOG_REPOSITORY, ACTIVITY_REPOSITORY, AUDIT_DEVICE_ACCESS, AUDIT_CLOCK]),
    provideClass(ListLogViews, [ACTIVITY_REPOSITORY]),
    provideClass(GetLogViewAnalytics, [ACTIVITY_REPOSITORY, AUDIT_CLOCK]),
    provideClass(PrismaLogRepository, [PrismaService]),
    provideClass(PrismaActivityRepository, [PrismaService]),
    { provide: LOG_REPOSITORY, useExisting: PrismaLogRepository },
    { provide: ACTIVITY_REPOSITORY, useExisting: PrismaActivityRepository },
    { provide: AUDIT_CLOCK, useValue: { now: () => new Date() } },
    {
      provide: AUDIT_DEVICE_ACCESS,
      inject: [DeviceFacade],
      useFactory: (devices: DeviceFacade): DeviceAccess => ({
        permittedDeviceIds: (userId: string) => devices.permittedDeviceIds(userId),
      }),
    },
    logConsumer(CONNECTIVITY_LOG_CONSUMER, DEVICE_CONNECTIVITY_CHANGED_V1, connectivityLogHandler),
    logConsumer(REJECTED_TELEMETRY_LOG_CONSUMER, TELEMETRY_INVALID_V1, rejectedTelemetryLogHandler),
    AuditResolver,
  ],
})
export class AuditModule {}
