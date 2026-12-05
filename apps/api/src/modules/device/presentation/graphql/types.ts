import { Field, ID, InputType, ObjectType, registerEnumType } from '@nestjs/graphql';
import { Paginated } from '../../../../platform/graphql/pagination.js';
import { type IssuedDeviceCredentials } from '../../application/use-cases/issue-device-credentials.js';
import type { ConnectivityStatus } from '../../domain/device-connectivity.js';
import type { Device, DeviceStatus } from '../../domain/device.js';

/*
 * GraphQL types owned by the device module. Other modules extend Device by id
 * (e.g. telemetry adds `readings`) without importing these classes.
 */

export const DeviceStatusEnum = { ACTIVE: 'ACTIVE', DEACTIVATED: 'DEACTIVATED' } as const;
registerEnumType(DeviceStatusEnum, { name: 'DeviceStatus' });

export const ConnectivityStatusEnum = {
  UNKNOWN: 'UNKNOWN',
  ONLINE: 'ONLINE',
  OFFLINE: 'OFFLINE',
} as const;
registerEnumType(ConnectivityStatusEnum, {
  name: 'ConnectivityStatus',
  description: 'UNKNOWN until the device is first heard from.',
});

@ObjectType('DeviceConnectivity')
export class DeviceConnectivityType {
  @Field(() => ConnectivityStatusEnum) status: ConnectivityStatus;
  @Field(() => Date, { nullable: true, description: 'Last heartbeat or message.' })
  lastSeenAt: Date | null;
  @Field(() => Date, { nullable: true, description: 'When the status last changed.' })
  changedAt: Date | null;
}

@ObjectType('Device')
export class DeviceType {
  @Field(() => ID) id: string;
  @Field(() => ID) tenantId: string;
  @Field({ description: 'External id; also the MQTT username.' }) sensorId: string;
  @Field() name: string;
  @Field(() => DeviceStatusEnum) status: DeviceStatus;
  @Field() createdAt: Date;
  @Field(() => Date, { nullable: true }) credentialsIssuedAt: Date | null;
  @Field(() => Date, { nullable: true }) deactivatedAt: Date | null;

  /** Not a GraphQL field: exposed through a resolver that checks the caller. */
  permitted: string[];

  static from(device: Device): DeviceType {
    return {
      id: device.id,
      tenantId: device.tenantId,
      sensorId: device.sensorId.value,
      name: device.name,
      status: device.status,
      createdAt: device.createdAt,
      credentialsIssuedAt: device.credentialsIssuedAt,
      deactivatedAt: device.deactivatedAt,
      permitted: [...device.permittedUserIds],
    };
  }
}

@ObjectType()
export class DeviceConnection extends Paginated(DeviceType) {}

@ObjectType()
export class DeviceTopicsType {
  @Field() prefix: string;
  @Field({ description: 'Readings: {"sensor_id", "timestamp", "temperature", "humidity"}' })
  telemetry: string;
  @Field() heartbeat: string;
  @Field() status: string;
}

@ObjectType()
export class DeviceCredentials {
  @Field(() => DeviceType) device: DeviceType;
  @Field() brokerUrl: string;
  @Field({ description: 'MQTT username; use it as the client id too.' }) username: string;
  @Field({ description: 'Shown only once. Issuing again replaces it.' }) password: string;
  @Field(() => DeviceTopicsType) topics: DeviceTopicsType;

  static from(issued: IssuedDeviceCredentials): DeviceCredentials {
    return { ...issued, device: DeviceType.from(issued.device) };
  }
}

@InputType()
export class RegisterDeviceInput {
  @Field(() => ID, { nullable: true, description: "Defaults to the caller's tenant." })
  tenantId?: string | null;
  @Field({ description: '3-64 characters: letters, digits, "_" or "-".' }) sensorId: string;
  @Field() name: string;
}
