import { ConfigValidationError, loadConfig } from './app-config.js';

const REQUIRED = {
  DATABASE_URL: 'postgresql://iot:pw@localhost:5433/iot',
  JWT_SECRET: 'a-development-secret-of-32-chars!!',
  MQTT_PROVISIONER_PASSWORD: 'provisioner-password',
  MQTT_INGESTION_PASSWORD: 'ingestion-password',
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
      mqtt: {
        url: 'mqtts://localhost:8883',
        caFile: null,
        provisioner: { username: 'iot-provisioner', password: 'provisioner-password' },
        ingestion: {
          username: 'iot-backend',
          password: 'ingestion-password',
          clientId: null,
          sessionExpirySeconds: 300,
        },
        publicUrl: 'mqtts://localhost:8883',
      },
      pulsar: { url: 'pulsar://localhost:6650', namespace: 'public/default' },
      connectivity: { offlineAfterMs: 90_000, sweepIntervalMs: 15_000 },
      observability: { logLevel: 'info', serviceName: 'iot-api', otlpEndpoint: null },
    });
  });

  it('reads the log level and where traces go', () => {
    const config = loadConfig({
      ...REQUIRED,
      LOG_LEVEL: 'debug',
      OTEL_SERVICE_NAME: 'iot-api-eu',
      OTEL_EXPORTER_OTLP_ENDPOINT: 'http://otel-collector:4318',
    });

    expect(config.observability).toEqual({
      logLevel: 'debug',
      serviceName: 'iot-api-eu',
      otlpEndpoint: 'http://otel-collector:4318',
    });
    expect(() => loadConfig({ ...REQUIRED, LOG_LEVEL: 'loud' })).toThrow(/LOG_LEVEL/);
  });

  it('reads when a silent device counts as offline and how often that is checked', () => {
    const config = loadConfig({
      ...REQUIRED,
      DEVICE_OFFLINE_AFTER_SECONDS: '60',
      DEVICE_OFFLINE_SWEEP_SECONDS: '5',
    });

    expect(config.connectivity).toEqual({ offlineAfterMs: 60_000, sweepIntervalMs: 5_000 });
    expect(() => loadConfig({ ...REQUIRED, DEVICE_OFFLINE_AFTER_SECONDS: '0' })).toThrow(
      /DEVICE_OFFLINE_AFTER_SECONDS/,
    );
  });

  it('reads the broker settings; devices get the public URL', () => {
    const config = loadConfig({
      ...REQUIRED,
      MQTT_URL: 'mqtts://mosquitto:8883',
      MQTT_CA_FILE: '/certs/ca.pem',
      MQTT_PUBLIC_URL: 'mqtts://mqtt.example.com:8883',
    });

    expect(config.mqtt).toMatchObject({
      url: 'mqtts://mosquitto:8883',
      caFile: '/certs/ca.pem',
      publicUrl: 'mqtts://mqtt.example.com:8883',
    });
  });

  it('reads the event bus settings', () => {
    const config = loadConfig({
      ...REQUIRED,
      PULSAR_URL: 'pulsar+ssl://pulsar.internal:6651',
      PULSAR_NAMESPACE: 'iot/prod',
    });

    expect(config.pulsar).toEqual({
      url: 'pulsar+ssl://pulsar.internal:6651',
      namespace: 'iot/prod',
    });
  });

  it('accepts only Pulsar URLs and tenant/namespace names', () => {
    expect(() => loadConfig({ ...REQUIRED, PULSAR_URL: 'http://localhost:8080' })).toThrow(
      /PULSAR_URL/,
    );
    expect(() => loadConfig({ ...REQUIRED, PULSAR_NAMESPACE: 'default' })).toThrow(
      /PULSAR_NAMESPACE/,
    );
  });

  it('gives ingestion a stable MQTT client id when one is set (persistent session)', () => {
    const config = loadConfig({ ...REQUIRED, MQTT_INGESTION_CLIENT_ID: 'iot-ingestion-1' });

    expect(config.mqtt.ingestion.clientId).toBe('iot-ingestion-1');
  });

  it('accepts only MQTT URLs for the broker', () => {
    expect(() => loadConfig({ ...REQUIRED, MQTT_URL: 'http://localhost' })).toThrow(/MQTT_URL/);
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

  it.each(['DATABASE_URL', 'JWT_SECRET', 'MQTT_PROVISIONER_PASSWORD', 'MQTT_INGESTION_PASSWORD'])(
    'requires %s',
    (name) => {
      expect(() => loadConfig({ ...REQUIRED, [name]: undefined })).toThrow(new RegExp(name));
    },
  );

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
