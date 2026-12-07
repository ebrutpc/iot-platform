import type { PrismaService } from '../../../../platform/database/prisma.service.js';
import { registerScrapedGauge } from '../../../../platform/observability/metrics.js';

/** Gauges read from the device module's tables when Prometheus scrapes. */
export function registerDeviceGauges(prisma: PrismaService): void {
  registerScrapedGauge({ name: 'iot_devices_online', help: 'Devices currently ONLINE.' }, () =>
    prisma.deviceConnectivity.count({ where: { status: 'ONLINE' } }),
  );
  registerScrapedGauge(
    {
      name: 'iot_outbox_pending',
      help: 'Device events waiting in the outbox (should stay near 0; growth: Pulsar unreachable).',
    },
    () => prisma.deviceOutbox.count(),
  );
}
