import type { Page, PageRequest } from '../../../shared/pagination/page.js';
import type { DeviceListScope } from '../domain/device-access.policy.js';
import type { DeviceConnectivity } from '../domain/device-connectivity.js';
import type { Device } from '../domain/device.js';

/*
 * Ports of the device module. Adapters live in ../infrastructure and are bound
 * in device.module.ts.
 */

export interface DeviceRepository {
  /** Inserts or updates (with permissions). Throws ConflictError if the sensor id is taken. */
  save(device: Device): Promise<void>;
  findById(id: string): Promise<Device | null>;
  findBySensorId(sensorId: string): Promise<Device | null>;
  list(scope: DeviceListScope, page: PageRequest): Promise<Page<Device>>;
  /** Ids of the devices the user was explicitly given access to. */
  listIdsPermittedTo(userId: string): Promise<string[]>;
}

/**
 * The MQTT broker's view of a device: a client that may publish only below its
 * own topic prefix. Both operations are idempotent.
 */
export interface BrokerCredentials {
  /** Creates or replaces the device's broker client (disconnecting old sessions). */
  grant(sensorId: string, password: string, topicPrefix: string): Promise<void>;
  /** Removes the device's broker client; unknown clients are ignored. */
  revoke(sensorId: string): Promise<void>;
}

/**
 * What the device module needs to know about tenants and users. Defined here,
 * by the consumer; implemented over the identity module's public facade
 * (in-process today, a network call once identity is its own service).
 */
export interface IdentityLookup {
  tenantExists(tenantId: string): Promise<boolean>;
  /** The subset of `userIds` that exist and belong to `tenantId`. */
  usersInTenant(tenantId: string, userIds: string[]): Promise<string[]>;
}

export interface Clock {
  now(): Date;
}

export interface DeviceSettings {
  /** Broker address handed to devices with their credentials, e.g. mqtts://mqtt.example.com:8883. */
  mqttPublicUrl: string;
}

export interface ConnectivityRepository {
  find(deviceId: string): Promise<DeviceConnectivity | null>;
  /** ONLINE devices last seen before `cutoff` (candidates for a timeout), oldest first. */
  findOnlineSilentSince(cutoff: Date, limit: number): Promise<DeviceConnectivity[]>;
  /**
   * Saves the state and, in the same transaction, its pending changes into the
   * outbox (Transactional Outbox: no change without its event, no event
   * without its change). Throws ConcurrencyConflictError if it was saved by
   * someone else since it was loaded.
   */
  save(connectivity: DeviceConnectivity): Promise<void>;
}

export interface ConnectivitySettings {
  /** A device that sent nothing for this long is considered offline. */
  offlineAfterMs: number;
}

export const DEVICE_REPOSITORY = Symbol('DeviceRepository');
export const BROKER_CREDENTIALS = Symbol('BrokerCredentials');
export const IDENTITY_LOOKUP = Symbol('IdentityLookup');
export const DEVICE_CLOCK = Symbol('DeviceClock');
export const DEVICE_SETTINGS = Symbol('DeviceSettings');
export const CONNECTIVITY_REPOSITORY = Symbol('ConnectivityRepository');
export const CONNECTIVITY_SETTINGS = Symbol('ConnectivitySettings');
