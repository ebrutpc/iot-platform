import { ConflictError } from '../../../../shared/errors/domain-error.js';
import {
  byPosition,
  decodeCursor,
  isAfter,
  toPage,
  type PageRequest,
} from '../../../../shared/pagination/page.js';
import type { DeviceListScope } from '../../domain/device-access.policy.js';
import { Device } from '../../domain/device.js';
import type { BrokerCredentials, DeviceRepository, IdentityLookup } from '../ports.js';

const copy = (d: Device) =>
  Device.restore({
    id: d.id,
    tenantId: d.tenantId,
    sensorId: d.sensorId,
    name: d.name,
    status: d.status,
    createdAt: d.createdAt,
    credentialsIssuedAt: d.credentialsIssuedAt,
    deactivatedAt: d.deactivatedAt,
    permittedUserIds: [...d.permittedUserIds],
  });

export class InMemoryDeviceRepository implements DeviceRepository {
  readonly rows = new Map<string, Device>();

  save(device: Device) {
    const taken = [...this.rows.values()].some(
      (d) => d.sensorId.value === device.sensorId.value && d.id !== device.id,
    );
    if (taken)
      return Promise.reject(new ConflictError('A device with this sensor id already exists'));
    this.rows.set(device.id, copy(device));
    return Promise.resolve();
  }
  findById(id: string) {
    const row = this.rows.get(id);
    return Promise.resolve(row ? copy(row) : null);
  }
  findBySensorId(sensorId: string) {
    const row = [...this.rows.values()].find((d) => d.sensorId.value === sensorId);
    return Promise.resolve(row ? copy(row) : null);
  }
  list(scope: DeviceListScope, page: PageRequest) {
    const after = page.after ? decodeCursor(page.after) : null;
    const rows = [...this.rows.values()]
      .filter((d) => scope.tenantId === undefined || d.tenantId === scope.tenantId)
      .filter((d) => !scope.permittedUserId || d.permittedUserIds.includes(scope.permittedUserId))
      .sort(byPosition)
      .filter((d) => !after || isAfter(d, after))
      .map(copy);
    return Promise.resolve(toPage(rows.slice(0, page.first + 1), page.first));
  }
  listIdsPermittedTo(userId: string) {
    return Promise.resolve(
      [...this.rows.values()].filter((d) => d.permittedUserIds.includes(userId)).map((d) => d.id),
    );
  }
}

/** Records what the broker was told, keyed by sensor id. */
export class FakeBrokerCredentials implements BrokerCredentials {
  readonly clients = new Map<string, { password: string; topicPrefix: string }>();
  failNext = false;

  grant(sensorId: string, password: string, topicPrefix: string) {
    if (this.failNext) {
      this.failNext = false;
      return Promise.reject(new Error('broker unavailable'));
    }
    this.clients.set(sensorId, { password, topicPrefix });
    return Promise.resolve();
  }
  revoke(sensorId: string) {
    this.clients.delete(sensorId);
    return Promise.resolve();
  }
}

export class FakeIdentityLookup implements IdentityLookup {
  /** tenantId -> user ids */
  readonly tenants = new Map<string, string[]>();

  tenantExists(tenantId: string) {
    return Promise.resolve(this.tenants.has(tenantId));
  }
  usersInTenant(tenantId: string, userIds: string[]) {
    const members = this.tenants.get(tenantId) ?? [];
    return Promise.resolve(userIds.filter((id) => members.includes(id)));
  }
}
