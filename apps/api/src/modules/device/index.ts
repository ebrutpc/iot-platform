/**
 * Public API of the device module. Other modules and the composition root may
 * import only from here (enforced by dependency-cruiser).
 */
export { DeviceModule } from './device.module.js';
export { DeviceFacade, type DeviceInfo } from './application/device-facade.js';
