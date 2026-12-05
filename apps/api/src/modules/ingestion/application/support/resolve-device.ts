import { accept, refuse, type Checked, type Refused } from '../../domain/rejection.js';
import type { DeviceTopic } from '../../domain/device-topic.js';
import type { DeviceDirectory, KnownDevice } from '../ports.js';

/** A refusal may already know the device (it is then named in the quarantine event). */
export type DeviceCheck = Checked<KnownDevice> | (Refused & { readonly device: KnownDevice });

/**
 * Whatever a device sends, it must exist, be active and publish under its own
 * tenant. (The broker's ACLs already enforce the topic; this is defence in
 * depth, e.g. for a message that was in flight while the device was deactivated.)
 */
export async function resolveDevice(
  directory: DeviceDirectory,
  topic: Pick<DeviceTopic, 'tenantId' | 'sensorId'>,
): Promise<DeviceCheck> {
  const device = await directory.findBySensorId(topic.sensorId);
  if (!device) {
    return refuse('UNKNOWN_DEVICE', `no device with sensor id ${topic.sensorId}`);
  }
  if (device.tenantId !== topic.tenantId) {
    return {
      ...refuse('TENANT_MISMATCH', `device does not belong to tenant ${topic.tenantId}`),
      device,
    };
  }
  if (!device.active) {
    return { ...refuse('DEVICE_INACTIVE', 'device is deactivated'), device };
  }
  return accept(device);
}
