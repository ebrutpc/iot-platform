import type { Principal } from '../../../shared/auth/principal.js';
import { DeviceAccessPolicy } from '../domain/device-access.policy.js';
import type { DeviceRepository } from './ports.js';

/** What other modules learn about a device: identity and tenant, nothing else. */
export interface DeviceInfo {
  deviceId: string;
  tenantId: string;
  sensorId: string;
  active: boolean;
}

/**
 * Public API of the device module for other modules (exported from index.ts).
 * Read-only, synchronous questions; other modules wrap it in their own ports,
 * so that it can become an HTTP/gRPC client when the device module is a service.
 */
export class DeviceFacade {
  constructor(private readonly devices: DeviceRepository) {}

  async findBySensorId(sensorId: string): Promise<DeviceInfo | null> {
    const device = await this.devices.findBySensorId(sensorId);
    if (!device) return null;
    return {
      deviceId: device.id,
      tenantId: device.tenantId,
      sensorId: device.sensorId.value,
      active: device.status === 'ACTIVE',
    };
  }

  /** Devices a user was given access to (company admins see their whole tenant instead). */
  permittedDeviceIds(userId: string): Promise<string[]> {
    return this.devices.listIdsPermittedTo(userId);
  }

  async canView(principal: Principal, deviceId: string): Promise<boolean> {
    const device = await this.devices.findById(deviceId);
    return device !== null && DeviceAccessPolicy.canView(principal, device);
  }
}
