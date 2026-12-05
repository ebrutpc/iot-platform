import { z } from 'zod';

/**
 * Environment variables the service understands. Validated once at startup so
 * that a misconfigured deployment fails fast with a readable message instead
 * of misbehaving at runtime.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  THROTTLE_TTL_MS: z.coerce.number().int().positive().default(60_000),
  THROTTLE_LIMIT: z.coerce.number().int().positive().default(100),
  GRAPHQL_MAX_DEPTH: z.coerce.number().int().positive().default(8),
});

export interface AppConfig {
  readonly nodeEnv: 'development' | 'test' | 'production';
  readonly port: number;
  readonly throttle: { readonly ttlMs: number; readonly limit: number };
  readonly graphql: { readonly introspection: boolean; readonly maxDepth: number };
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
  };
}
