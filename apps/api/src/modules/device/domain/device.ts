import { randomUUID } from 'node:crypto';
import { ConflictError, ValidationError } from '../../../shared/errors/domain-error.js';
import type { SensorId } from './sensor-id.js';

export type DeviceStatus = 'ACTIVE' | 'DEACTIVATED';

export interface DeviceTopics {
  prefix: string;
  telemetry: string;
  heartbeat: string;
  status: string;
}

export interface DeviceProps {
  id: string;
  tenantId: string;
  sensorId: SensorId;
  name: string;
  status: DeviceStatus;
  createdAt: Date;
  credentialsIssuedAt: Date | null;
  deactivatedAt: Date | null;
  /** Users with role USER who may see this device (admins see all devices of their tenant). */
  permittedUserIds: string[];
}

/**
 * A registered sensor. It belongs to one tenant for life, publishes on topics
 * under t/<tenantId>/d/<sensorId>/ and, once deactivated, stays deactivated.
 */
export class Device {
  private constructor(private readonly props: DeviceProps) {}

  static register(input: { tenantId: string; sensorId: SensorId; name: string }): Device {
    return new Device({
      id: randomUUID(),
      tenantId: input.tenantId,
      sensorId: input.sensorId,
      name: validName(input.name),
      status: 'ACTIVE',
      createdAt: new Date(),
      credentialsIssuedAt: null,
      deactivatedAt: null,
      permittedUserIds: [],
    });
  }

  static restore(props: DeviceProps): Device {
    return new Device({ ...props, permittedUserIds: [...props.permittedUserIds] });
  }

  markCredentialsIssued(now: Date): void {
    this.assertActive();
    this.props.credentialsIssuedAt = now;
  }

  setPermittedUsers(userIds: string[]): void {
    this.props.permittedUserIds = [...new Set(userIds)];
  }

  /** Returns false if the device was already deactivated (idempotent). */
  deactivate(now: Date): boolean {
    if (this.props.status === 'DEACTIVATED') return false;
    this.props.status = 'DEACTIVATED';
    this.props.deactivatedAt = now;
    return true;
  }

  get topics(): DeviceTopics {
    const prefix = `t/${this.props.tenantId}/d/${this.props.sensorId.value}`;
    return {
      prefix,
      telemetry: `${prefix}/telemetry`,
      heartbeat: `${prefix}/heartbeat`,
      status: `${prefix}/status`,
    };
  }

  private assertActive(): void {
    if (this.props.status !== 'ACTIVE') throw new ConflictError('Device is deactivated');
  }

  get id() {
    return this.props.id;
  }
  get tenantId() {
    return this.props.tenantId;
  }
  get sensorId() {
    return this.props.sensorId;
  }
  get name() {
    return this.props.name;
  }
  get status() {
    return this.props.status;
  }
  get createdAt() {
    return this.props.createdAt;
  }
  get credentialsIssuedAt() {
    return this.props.credentialsIssuedAt;
  }
  get deactivatedAt() {
    return this.props.deactivatedAt;
  }
  get permittedUserIds(): readonly string[] {
    return this.props.permittedUserIds;
  }
}

function validName(raw: string): string {
  const name = raw.trim();
  if (name.length < 1 || name.length > 100) {
    throw new ValidationError('Device name must be 1-100 characters');
  }
  return name;
}
