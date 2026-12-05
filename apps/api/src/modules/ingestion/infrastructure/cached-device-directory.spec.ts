import type { DeviceInfo } from '../../device/index.js';
import { CachedDeviceDirectory } from './cached-device-directory.js';

const info: DeviceInfo = {
  deviceId: 'device-1',
  tenantId: 'tenant-1',
  sensorId: 'temp_sensor_01',
  active: true,
};

function setup(options: { ttlMs?: number; maxEntries?: number } = {}) {
  let now = 0;
  const source = {
    calls: [] as string[],
    devices: new Map([['temp_sensor_01', info]]),
    findBySensorId(sensorId: string) {
      this.calls.push(sensorId);
      return Promise.resolve(this.devices.get(sensorId) ?? null);
    },
  };
  const directory = new CachedDeviceDirectory(source, {
    ttlMs: options.ttlMs ?? 1000,
    maxEntries: options.maxEntries ?? 100,
    now: () => now,
  });
  return { directory, source, advance: (ms: number) => (now += ms) };
}

describe('CachedDeviceDirectory', () => {
  it('returns only what ingestion needs to know', async () => {
    const { directory } = setup();

    expect(await directory.findBySensorId('temp_sensor_01')).toEqual({
      deviceId: 'device-1',
      tenantId: 'tenant-1',
      active: true,
    });
  });

  it('asks the device module once per sensor within the TTL', async () => {
    const { directory, source, advance } = setup({ ttlMs: 1000 });

    await directory.findBySensorId('temp_sensor_01');
    advance(999);
    await directory.findBySensorId('temp_sensor_01');

    expect(source.calls).toEqual(['temp_sensor_01']);
  });

  it('asks again once the entry expired, so changes (deactivation) show up', async () => {
    const { directory, source, advance } = setup({ ttlMs: 1000 });
    await directory.findBySensorId('temp_sensor_01');
    source.devices.set('temp_sensor_01', { ...info, active: false });

    advance(1000);

    expect(await directory.findBySensorId('temp_sensor_01')).toMatchObject({ active: false });
    expect(source.calls).toHaveLength(2);
  });

  it('remembers unknown sensors too', async () => {
    const { directory, source } = setup();

    expect(await directory.findBySensorId('ghost')).toBeNull();
    expect(await directory.findBySensorId('ghost')).toBeNull();
    expect(source.calls).toEqual(['ghost']);
  });

  it('stays bounded: the oldest entry goes when full', async () => {
    const { directory, source } = setup({ maxEntries: 2 });

    await directory.findBySensorId('a');
    await directory.findBySensorId('b');
    await directory.findBySensorId('c');
    await directory.findBySensorId('b');
    await directory.findBySensorId('a');

    expect(source.calls).toEqual(['a', 'b', 'c', 'a']);
  });
});
