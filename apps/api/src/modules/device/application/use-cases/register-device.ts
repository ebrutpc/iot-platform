import { type Principal } from '../../../../shared/auth/principal.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../../../shared/errors/domain-error.js';
import { DeviceAccessPolicy } from '../../domain/device-access.policy.js';
import { Device } from '../../domain/device.js';
import { SensorId } from '../../domain/sensor-id.js';
import { type DeviceRepository, type IdentityLookup } from '../ports.js';

export interface RegisterDeviceInput {
  /** Defaults to the caller's tenant; required for system admins. */
  tenantId?: string | null;
  sensorId: string;
  name: string;
}

export class RegisterDevice {
  constructor(
    private readonly devices: DeviceRepository,
    private readonly identity: IdentityLookup,
  ) {}

  async execute(actor: Principal, input: RegisterDeviceInput): Promise<Device> {
    const tenantId = input.tenantId ?? actor.tenantId;
    if (!tenantId) throw new ValidationError('tenantId is required');
    if (!DeviceAccessPolicy.canRegisterIn(actor, tenantId)) {
      throw new ForbiddenError('You cannot register devices in this tenant');
    }
    if (actor.tenantId !== tenantId && !(await this.identity.tenantExists(tenantId))) {
      throw new NotFoundError('Tenant not found');
    }
    const sensorId = SensorId.create(input.sensorId);
    if (await this.devices.findBySensorId(sensorId.value)) {
      throw new ConflictError('A device with this sensor id already exists');
    }

    const device = Device.register({ tenantId, sensorId, name: input.name });
    await this.devices.save(device); // also raises ConflictError if a concurrent request won
    return device;
  }
}
