import { ConfigValidationError, loadConfig } from './app-config.js';

const REQUIRED = {
  DATABASE_URL: 'postgresql://iot:pw@localhost:5433/iot',
  JWT_SECRET: 'a-development-secret-of-32-chars!!',
};

describe('loadConfig', () => {
  it('applies safe defaults when only the required variables are set', () => {
    expect(loadConfig(REQUIRED)).toEqual({
      nodeEnv: 'development',
      port: 3000,
      throttle: { ttlMs: 60_000, limit: 100 },
      graphql: { introspection: true, maxDepth: 8 },
      database: { url: REQUIRED.DATABASE_URL },
      auth: {
        jwtSecret: REQUIRED.JWT_SECRET,
        accessTokenTtlSeconds: 900,
        refreshTokenTtlDays: 30,
        loginThrottleLimit: 5,
      },
      bootstrapAdmin: null,
    });
  });

  it('coerces numeric values that arrive as strings', () => {
    const config = loadConfig({
      ...REQUIRED,
      PORT: '8080',
      THROTTLE_TTL_MS: '1000',
      THROTTLE_LIMIT: '5',
    });

    expect(config.port).toBe(8080);
    expect(config.throttle).toEqual({ ttlMs: 1000, limit: 5 });
  });

  it('disables GraphQL introspection in production', () => {
    expect(loadConfig({ ...REQUIRED, NODE_ENV: 'production' }).graphql.introspection).toBe(false);
  });

  it('rejects an invalid port and names the offending variable', () => {
    expect(() => loadConfig({ ...REQUIRED, PORT: 'abc' })).toThrow(ConfigValidationError);
    expect(() => loadConfig({ ...REQUIRED, PORT: 'abc' })).toThrow(/PORT/);
  });

  it('rejects an unknown NODE_ENV', () => {
    expect(() => loadConfig({ ...REQUIRED, NODE_ENV: 'staging-ish' })).toThrow(/NODE_ENV/);
  });

  it.each(['DATABASE_URL', 'JWT_SECRET'])('requires %s', (name) => {
    expect(() => loadConfig({ ...REQUIRED, [name]: undefined })).toThrow(new RegExp(name));
  });

  it('rejects a JWT secret shorter than 32 characters', () => {
    expect(() => loadConfig({ ...REQUIRED, JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/);
  });

  it('reads the bootstrap system admin when both email and password are given', () => {
    const config = loadConfig({
      ...REQUIRED,
      BOOTSTRAP_ADMIN_EMAIL: 'root@example.com',
      BOOTSTRAP_ADMIN_PASSWORD: 'a-long-password-1',
    });

    expect(config.bootstrapAdmin).toEqual({
      email: 'root@example.com',
      password: 'a-long-password-1',
    });
  });

  it('rejects a bootstrap admin email without a password', () => {
    expect(() => loadConfig({ ...REQUIRED, BOOTSTRAP_ADMIN_EMAIL: 'root@example.com' })).toThrow(
      /BOOTSTRAP_ADMIN_PASSWORD/,
    );
  });
});
