import { Args, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CurrentPrincipal } from '../../../../platform/auth/auth.decorators.js';
import type { Principal } from '../../../../shared/auth/principal.js';
import { GetDeviceReadings } from '../../application/use-cases/get-device-readings.js';
import { ReadingPointType, ReadingsArgs } from './types.js';

/**
 * Extends the device module's `Device` type by name, without importing it:
 * telemetry only needs the device id (federation-style entity extension).
 */
@Resolver('Device')
export class DeviceReadingsResolver {
  constructor(private readonly getReadings: GetDeviceReadings) {}

  @ResolveField('readings', () => [ReadingPointType], {
    description: 'Readings in [from, to), oldest first; raw or averaged per bucket.',
  })
  async readings(
    @Parent() device: { id: string },
    @Args() args: ReadingsArgs,
    @CurrentPrincipal() actor: Principal,
  ): Promise<ReadingPointType[]> {
    const points = await this.getReadings.execute(actor, { deviceId: device.id, ...args });
    return points.map((point) => ReadingPointType.from(point));
  }
}
