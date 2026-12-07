import { z } from 'zod';

/**
 * Environment variables the service understands. Validated once at startup so
 * that a misconfigured deployment fails fast with a readable message instead
 * of misbehaving at runtime.
 */
const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
    THROTTLE_TTL_MS: z.coerce.number().int().positive().default(60_000),
    THROTTLE_LIMIT: z.coerce.number().int().positive().default(100),
    GRAPHQL_MAX_DEPTH: z.coerce.number().int().positive().default(8),

    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),

    JWT_SECRET: z.string().min(32, 'must be at least 32 characters'),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
    LOGIN_THROTTLE_LIMIT: z.coerce.number().int().positive().default(5),

    // Optional: creates the first SYSTEM_ADMIN at startup if it does not exist yet.
    BOOTSTRAP_ADMIN_EMAIL: z.email().optional(),
    BOOTSTRAP_ADMIN_PASSWORD: z.string().min(12).optional(),

    // MQTT broker. The API uses the provisioner client to create device clients.
    MQTT_URL: z.url({ protocol: /^mqtts?$/ }).default('mqtts://localhost:8883'),
    MQTT_CA_FILE: z.string().min(1).optional(),
    MQTT_PROVISIONER_USERNAME: z.string().min(1).default('iot-provisioner'),
    MQTT_PROVISIONER_PASSWORD: z.string().min(1),
    // Address handed to devices; differs from MQTT_URL when the API reaches the broker internally.
    MQTT_PUBLIC_URL: z.url({ protocol: /^mqtts?$/ }).optional(),
    // Ingestion subscribes to device telemetry with this broker client (role: ingestion).
    MQTT_INGESTION_USERNAME: z.string().min(1).default('iot-backend'),
    MQTT_INGESTION_PASSWORD: z.string().min(1),
    // Stable per instance, so the broker keeps unacknowledged messages across restarts.
    MQTT_INGESTION_CLIENT_ID: z.string().min(1).optional(),
    // How long the broker keeps a disconnected instance's session: covers restarts and
    // deploys; it also bounds how long a removed instance keeps its share of messages.
    MQTT_INGESTION_SESSION_EXPIRY_SECONDS: z.coerce.number().int().min(0).default(300),

    // Event bus
    PULSAR_URL: z.url({ protocol: /^pulsar(\+ssl)?$/ }).default('pulsar://localhost:6650'),
    PULSAR_NAMESPACE: z
      .string()
      .regex(/^[\w.-]+\/[\w.-]+$/, 'must be <tenant>/<namespace>')
      .default('public/default'),

    // Device connectivity: a device silent this long counts as offline (heartbeats come
    // more often than that); the sweep that checks for such devices runs this often.
    DEVICE_OFFLINE_AFTER_SECONDS: z.coerce.number().int().positive().default(90),
    DEVICE_OFFLINE_SWEEP_SECONDS: z.coerce.number().int().positive().default(15),

    // Observability: JSON logs on stdout; traces to an OpenTelemetry collector when set.
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    OTEL_SERVICE_NAME: z.string().min(1).default('iot-api'),
    OTEL_EXPORTER_OTLP_ENDPOINT: z.url({ protocol: /^https?$/ }).optional(),
  })
  .superRefine((env, ctx) => {
    if (Boolean(env.BOOTSTRAP_ADMIN_EMAIL) !== Boolean(env.BOOTSTRAP_ADMIN_PASSWORD)) {
      const missing = env.BOOTSTRAP_ADMIN_EMAIL
        ? 'BOOTSTRAP_ADMIN_PASSWORD'
        : 'BOOTSTRAP_ADMIN_EMAIL';
      ctx.addIssue({
        code: 'custom',
        path: [missing],
        message: 'set both bootstrap admin variables or neither',
      });
    }
  });

export interface AppConfig {
  readonly nodeEnv: 'development' | 'test' | 'production';
  readonly port: number;
  readonly throttle: { readonly ttlMs: number; readonly limit: number };
  readonly graphql: { readonly introspection: boolean; readonly maxDepth: number };
  readonly database: { readonly url: string };
  readonly auth: {
    readonly jwtSecret: string;
    readonly accessTokenTtlSeconds: number;
    readonly refreshTokenTtlDays: number;
    /** Login attempts per client per throttle window. */
    readonly loginThrottleLimit: number;
  };
  readonly bootstrapAdmin: { readonly email: string; readonly password: string } | null;
  readonly mqtt: {
    readonly url: string;
    /** CA certificate (PEM file) that signed the broker's TLS certificate. */
    readonly caFile: string | null;
    readonly provisioner: { readonly username: string; readonly password: string };
    readonly ingestion: {
      readonly username: string;
      readonly password: string;
      /** Null: derived from the host name at startup. */
      readonly clientId: string | null;
      readonly sessionExpirySeconds: number;
    };
    readonly publicUrl: string;
  };
  readonly pulsar: { readonly url: string; readonly namespace: string };
  readonly connectivity: { readonly offlineAfterMs: number; readonly sweepIntervalMs: number };
  readonly observability: {
    readonly logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace';
    readonly serviceName: string;
    /** OTLP/HTTP collector; null: spans are not exported. */
    readonly otlpEndpoint: string | null;
  };
}

/** DI token for the validated configuration. */
export const APP_CONFIG = Symbol('APP_CONFIG');

export class ConfigValidationError extends Error {
  constructor(readonly issues: readonly string[]) {
    super(`Invalid environment configuration:\n  - ${issues.join('\n  - ')}`);
    this.name = 'ConfigValidationError';
  }
}

export function loadConfig(env: Record<string, string | undefined>): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new ConfigValidationError(
      parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    );
  }

  const e = parsed.data;
  return {
    nodeEnv: e.NODE_ENV,
    port: e.PORT,
    throttle: { ttlMs: e.THROTTLE_TTL_MS, limit: e.THROTTLE_LIMIT },
    graphql: { introspection: e.NODE_ENV !== 'production', maxDepth: e.GRAPHQL_MAX_DEPTH },
    database: { url: e.DATABASE_URL },
    auth: {
      jwtSecret: e.JWT_SECRET,
      accessTokenTtlSeconds: e.JWT_ACCESS_TTL_SECONDS,
      refreshTokenTtlDays: e.REFRESH_TOKEN_TTL_DAYS,
      loginThrottleLimit: e.LOGIN_THROTTLE_LIMIT,
    },
    bootstrapAdmin:
      e.BOOTSTRAP_ADMIN_EMAIL && e.BOOTSTRAP_ADMIN_PASSWORD
        ? { email: e.BOOTSTRAP_ADMIN_EMAIL, password: e.BOOTSTRAP_ADMIN_PASSWORD }
        : null,
    mqtt: {
      url: e.MQTT_URL,
      caFile: e.MQTT_CA_FILE ?? null,
      provisioner: { username: e.MQTT_PROVISIONER_USERNAME, password: e.MQTT_PROVISIONER_PASSWORD },
      ingestion: {
        username: e.MQTT_INGESTION_USERNAME,
        password: e.MQTT_INGESTION_PASSWORD,
        clientId: e.MQTT_INGESTION_CLIENT_ID ?? null,
        sessionExpirySeconds: e.MQTT_INGESTION_SESSION_EXPIRY_SECONDS,
      },
      publicUrl: e.MQTT_PUBLIC_URL ?? e.MQTT_URL,
    },
    pulsar: { url: e.PULSAR_URL, namespace: e.PULSAR_NAMESPACE },
    connectivity: {
      offlineAfterMs: e.DEVICE_OFFLINE_AFTER_SECONDS * 1000,
      sweepIntervalMs: e.DEVICE_OFFLINE_SWEEP_SECONDS * 1000,
    },
    observability: {
      logLevel: e.LOG_LEVEL,
      serviceName: e.OTEL_SERVICE_NAME,
      otlpEndpoint: e.OTEL_EXPORTER_OTLP_ENDPOINT ?? null,
    },
  };
}
