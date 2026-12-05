import { Field, Float, ID, ObjectType, registerEnumType } from '@nestjs/graphql';
import type { DeviceConnectivityChangedV1 } from '../../../../contracts/device.v1.js';
import type { TelemetryReceivedV1 } from '../../../../contracts/telemetry.v1.js';
import { ConnectivityStatusEnum } from '../../../device/index.js';

export const ConnectivityChangeReasonEnum = {
  HEARTBEAT: 'HEARTBEAT',
  DISCONNECTED: 'DISCONNECTED',
  TIMEOUT: 'TIMEOUT',
} as const;
registerEnumType(ConnectivityChangeReasonEnum, {
  name: 'ConnectivityChangeReason',
  description: 'HEARTBEAT: heard from again; DISCONNECTED: last will; TIMEOUT: silent too long.',
});

@ObjectType('LiveReading', { description: 'A reading as it arrives (not yet aggregated).' })
export class LiveReadingType {
  @Field(() => ID) deviceId: string;
  @Field() sensorId: string;
  @Field() measuredAt: Date;
  @Field(() => Float) temperature: number;
  @Field(() => Float) humidity: number;

  static from(e: TelemetryReceivedV1): LiveReadingType {
    return {
      deviceId: e.deviceId,
      sensorId: e.sensorId,
      measuredAt: new Date(e.measuredAt),
      temperature: e.temperature,
      humidity: e.humidity,
    };
  }
}

@ObjectType('ConnectivityChange')
export class ConnectivityChangeType {
  @Field(() => ID) deviceId: string;
  @Field(() => ConnectivityStatusEnum) status: DeviceConnectivityChangedV1['status'];
  @Field(() => ConnectivityStatusEnum)
  previousStatus: DeviceConnectivityChangedV1['previousStatus'];
  @Field(() => ConnectivityChangeReasonEnum) reason: DeviceConnectivityChangedV1['reason'];
  @Field() changedAt: Date;
  @Field() lastSeenAt: Date;

  static from(e: DeviceConnectivityChangedV1): ConnectivityChangeType {
    return {
      deviceId: e.deviceId,
      status: e.status,
      previousStatus: e.previousStatus,
      reason: e.reason,
      changedAt: new Date(e.changedAt),
      lastSeenAt: new Date(e.lastSeenAt),
    };
  }
}
