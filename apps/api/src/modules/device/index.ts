/**
 * Public API of the device module. Other modules and the composition root may
 * import only from here (enforced by dependency-cruiser).
 */
export { DeviceModule } from './device.module.js';
export { DeviceFacade, type DeviceInfo } from './application/device-facade.js';
// GraphQL enum owned by this module; other modules' types may use it (e.g. realtime events).
export { ConnectivityStatusEnum } from './presentation/graphql/types.js';
