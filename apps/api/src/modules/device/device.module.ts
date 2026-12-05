import { Module } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { provideClass } from '../../platform/di/provide-class.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/app-config.js';
import { IdentityModule } from '../identity/index.js';
import { DeviceFacade } from './application/device-facade.js';
import {
  BROKER_CREDENTIALS,
  DEVICE_CLOCK,
  DEVICE_REPOSITORY,
  DEVICE_SETTINGS,
  IDENTITY_LOOKUP,
} from './application/ports.js';
import { DeactivateDevice } from './application/use-cases/deactivate-device.js';
import { GetDevice } from './application/use-cases/get-device.js';
import { IssueDeviceCredentials } from './application/use-cases/issue-device-credentials.js';
import { ListDevices } from './application/use-cases/list-devices.js';
import { RegisterDevice } from './application/use-cases/register-device.js';
import { SetDevicePermissions } from './application/use-cases/set-device-permissions.js';
import { MosquittoDynsecCredentials } from './infrastructure/broker/mosquitto-dynsec-credentials.js';
import { IdentityLookupAdapter } from './infrastructure/identity-lookup.adapter.js';
import { PrismaDeviceRepository } from './infrastructure/persistence/prisma-device.repository.js';
import { DeviceResolver } from './presentation/graphql/device.resolver.js';

/**
 * Device: registry, MQTT credentials (Mosquitto Dynamic Security) and
 * user → device access. Exposes DeviceFacade to other modules.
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
    DeviceResolver,
    { provide: DEVICE_REPOSITORY, useClass: PrismaDeviceRepository },
    { provide: IDENTITY_LOOKUP, useClass: IdentityLookupAdapter },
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
