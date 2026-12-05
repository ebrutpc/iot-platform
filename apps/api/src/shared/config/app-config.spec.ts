import { ConfigValidationError, loadConfig } from './app-config.js';

describe('loadConfig', () => {
  it('applies safe defaults for a minimal environment', () => {
    expect(loadConfig({})).toEqual({
      nodeEnv: 'development',
      port: 3000,
      throttle: { ttlMs: 60_000, limit: 100 },
      graphql: { introspection: true, maxDepth: 8 },
    });
  });

  it('coerces numeric values that arrive as strings', () => {
    const config = loadConfig({ PORT: '8080', THROTTLE_TTL_MS: '1000', THROTTLE_LIMIT: '5' });

    expect(config.port).toBe(8080);
    expect(config.throttle).toEqual({ ttlMs: 1000, limit: 5 });
  });

  it('disables GraphQL introspection in production', () => {
    expect(loadConfig({ NODE_ENV: 'production' }).graphql.introspection).toBe(false);
  });

  it('rejects an invalid port and names the offending variable', () => {
    expect(() => loadConfig({ PORT: 'abc' })).toThrow(ConfigValidationError);
    expect(() => loadConfig({ PORT: 'abc' })).toThrow(/PORT/);
  });

  it('rejects an unknown NODE_ENV', () => {
    expect(() => loadConfig({ NODE_ENV: 'staging-ish' })).toThrow(/NODE_ENV/);
  });
});
