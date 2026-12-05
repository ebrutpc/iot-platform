import { Args, ID, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CurrentPrincipal, Roles } from '../../../../platform/auth/auth.decorators.js';
import { PageArgs, toConnection } from '../../../../platform/graphql/pagination.js';
import type { Principal } from '../../../../shared/auth/principal.js';
import { DeactivateDevice } from '../../application/use-cases/deactivate-device.js';
import { GetConnectivity } from '../../application/use-cases/get-connectivity.js';
import { GetDevice } from '../../application/use-cases/get-device.js';
import { IssueDeviceCredentials } from '../../application/use-cases/issue-device-credentials.js';
import { ListDevices } from '../../application/use-cases/list-devices.js';
import { RegisterDevice } from '../../application/use-cases/register-device.js';
import { SetDevicePermissions } from '../../application/use-cases/set-device-permissions.js';
import { DeviceAccessPolicy } from '../../domain/device-access.policy.js';
import {
  DeviceConnection,
  DeviceConnectivityType,
  DeviceCredentials,
  DeviceType,
  RegisterDeviceInput,
} from './types.js';

/** Authorization is decided by DeviceAccessPolicy in the use cases. */
@Resolver(() => DeviceType)
export class DeviceResolver {
  constructor(
    private readonly registerDeviceUseCase: RegisterDevice,
    private readonly listDevices: ListDevices,
    private readonly getDevice: GetDevice,
    private readonly issueCredentials: IssueDeviceCredentials,
    private readonly setPermissions: SetDevicePermissions,
    private readonly deactivate: DeactivateDevice,
    private readonly getConnectivity: GetConnectivity,
  ) {}

  @Query(() => DeviceConnection, { description: 'Devices the caller may see.' })
  async devices(
    @CurrentPrincipal() actor: Principal,
    @Args() page: PageArgs,
  ): Promise<DeviceConnection> {
    return toConnection(await this.listDevices.execute(actor, page), (d) => DeviceType.from(d));
  }

  @Query(() => DeviceType)
  async device(
    @CurrentPrincipal() actor: Principal,
    @Args('id', { type: () => ID }) id: string,
  ): Promise<DeviceType> {
    return DeviceType.from(await this.getDevice.execute(actor, id));
  }

  @ResolveField(() => [ID], {
    nullable: true,
    description: 'Users given access to the device; null unless the caller manages it.',
  })
  permittedUserIds(
    @Parent() device: DeviceType,
    @CurrentPrincipal() actor: Principal,
  ): string[] | null {
    const ref = { tenantId: device.tenantId, permittedUserIds: device.permitted };
    return DeviceAccessPolicy.canManage(actor, ref) ? device.permitted : null;
  }

  /** The parent Device was already access-checked by the query that returned it. */
  @ResolveField(() => DeviceConnectivityType, { description: 'Whether the device is reachable.' })
  connectivity(@Parent() device: DeviceType): Promise<DeviceConnectivityType> {
    return this.getConnectivity.execute(device.id);
  }

  @Roles('SYSTEM_ADMIN', 'COMPANY_ADMIN')
  @Mutation(() => DeviceType)
  async registerDevice(
    @CurrentPrincipal() actor: Principal,
    @Args('input') input: RegisterDeviceInput,
  ): Promise<DeviceType> {
    return DeviceType.from(await this.registerDeviceUseCase.execute(actor, input));
  }

  @Mutation(() => DeviceCredentials, {
    description: 'Creates or rotates the MQTT password. Old sessions are disconnected.',
  })
  async issueDeviceCredentials(
    @CurrentPrincipal() actor: Principal,
    @Args('deviceId', { type: () => ID }) deviceId: string,
  ): Promise<DeviceCredentials> {
    return DeviceCredentials.from(await this.issueCredentials.execute(actor, deviceId));
  }

  @Mutation(() => DeviceType, { description: 'Replaces the users who may see the device.' })
  async setDevicePermissions(
    @CurrentPrincipal() actor: Principal,
    @Args('deviceId', { type: () => ID }) deviceId: string,
    @Args('userIds', { type: () => [ID] }) userIds: string[],
  ): Promise<DeviceType> {
    return DeviceType.from(await this.setPermissions.execute(actor, deviceId, userIds));
  }

  @Mutation(() => DeviceType, { description: 'Permanently stops the device.' })
  async deactivateDevice(
    @CurrentPrincipal() actor: Principal,
    @Args('deviceId', { type: () => ID }) deviceId: string,
  ): Promise<DeviceType> {
    return DeviceType.from(await this.deactivate.execute(actor, deviceId));
  }
}
