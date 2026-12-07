import { parseConfig } from './config.js';

const credentials = { SIM_EMAIL: 'admin@example.com', SIM_PASSWORD: 'secret' };

describe('parseConfig', () => {
  it('uses defaults for everything but the login', () => {
    expect(parseConfig([], credentials)).toEqual({
      apiUrl: 'http://localhost:3000/graphql',
      email: 'admin@example.com',
      password: 'secret',
      tenantId: undefined,
      devices: 3,
      prefix: 'sim_sensor',
      intervalMs: 5000,
      heartbeatMs: 10000,
      invalidRate: 0,
      caFile: undefined,
      seed: undefined,
    });
  });

  it('reads flags, which win over the environment', () => {
    const config = parseConfig(
      [
        '--devices=5',
        '--prefix',
        'cold_room',
        '--interval',
        '1000',
        '--invalid-rate',
        '0.2',
        '--tenant-id',
        't1',
        '--seed',
        '11',
      ],
      { ...credentials, SIM_DEVICES: '2', SIM_CA_FILE: 'ca.pem', INIT_CWD: '/repo' },
    );
    expect(config).toMatchObject({
      devices: 5,
      prefix: 'cold_room',
      intervalMs: 1000,
      invalidRate: 0.2,
      tenantId: 't1',
      seed: 11,
      caFile: '/repo/ca.pem',
    });
  });

  it('ignores the "--" that pnpm passes through', () => {
    expect(parseConfig(['--', '--devices', '2'], credentials).devices).toBe(2);
  });

  it('resolves the CA file from where the command was started (pnpm runs scripts elsewhere)', () => {
    const env = { ...credentials, INIT_CWD: '/repo' };
    expect(parseConfig(['--ca', 'infra/ca.pem'], env).caFile).toBe('/repo/infra/ca.pem');
    expect(parseConfig(['--ca', '/etc/ca.pem'], env).caFile).toBe('/etc/ca.pem');
  });

  it('requires a login', () => {
    expect(() => parseConfig([], {})).toThrow(/SIM_EMAIL/);
  });

  it.each([
    ['--devices', '0'],
    ['--devices', 'many'],
    ['--interval', '50'],
    ['--invalid-rate', '1.5'],
  ])('rejects %s %s', (flag, value) => {
    expect(() => parseConfig([flag, value], credentials)).toThrow(flag.slice(2));
  });
});
