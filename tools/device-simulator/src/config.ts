import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

export interface SimulatorConfig {
  readonly apiUrl: string;
  readonly email: string;
  readonly password: string;
  /** Tenant to register devices in; required for system admins. */
  readonly tenantId: string | undefined;
  readonly devices: number;
  readonly prefix: string;
  readonly intervalMs: number;
  readonly heartbeatMs: number;
  /** Share of telemetry messages sent broken on purpose (0-1). */
  readonly invalidRate: number;
  /** CA certificate of the broker (self-signed in development). */
  readonly caFile: string | undefined;
  readonly seed: number | undefined;
}

export const USAGE = `Usage: iot-simulator [options]
  --api <url>            GraphQL endpoint        (SIM_API_URL, default http://localhost:3000/graphql)
  --tenant-id <id>       tenant for new devices  (SIM_TENANT_ID; system admins only)
  --devices <n>          number of sensors       (SIM_DEVICES, default 3)
  --prefix <name>        sensor id prefix        (SIM_PREFIX, default sim_sensor)
  --interval <ms>        telemetry period        (SIM_INTERVAL_MS, default 5000)
  --heartbeat <ms>       heartbeat period        (SIM_HEARTBEAT_MS, default 10000)
  --invalid-rate <0-1>   share of broken messages (SIM_INVALID_RATE, default 0)
  --ca <file>            broker CA certificate   (SIM_CA_FILE)
  --seed <n>             reproducible readings   (SIM_SEED)
Login: SIM_EMAIL and SIM_PASSWORD (an admin of the tenant).`;

const OPTIONS = {
  api: { type: 'string' },
  'tenant-id': { type: 'string' },
  devices: { type: 'string' },
  prefix: { type: 'string' },
  interval: { type: 'string' },
  heartbeat: { type: 'string' },
  'invalid-rate': { type: 'string' },
  ca: { type: 'string' },
  seed: { type: 'string' },
} as const;

/** Flags win over environment variables, which win over defaults. */
export function parseConfig(argv: readonly string[], env: Record<string, string | undefined>) {
  // `pnpm simulate -- --flag` hands the "--" on to the script.
  const args = argv[0] === '--' ? argv.slice(1) : [...argv];
  const { values } = parseArgs({ args, options: OPTIONS, strict: true });
  const pick = (flag: keyof typeof OPTIONS, name: string) => values[flag] ?? env[name];

  const email = env.SIM_EMAIL;
  const password = env.SIM_PASSWORD;
  if (!email || !password) throw new Error('Set SIM_EMAIL and SIM_PASSWORD to log in.');

  const seed = pick('seed', 'SIM_SEED');
  const caFile = pick('ca', 'SIM_CA_FILE');
  // pnpm runs scripts in the package folder; paths are meant from where the command was typed.
  const cwd = env.INIT_CWD ?? process.cwd();
  const config: SimulatorConfig = {
    apiUrl: pick('api', 'SIM_API_URL') ?? 'http://localhost:3000/graphql',
    email,
    password,
    tenantId: pick('tenant-id', 'SIM_TENANT_ID'),
    devices: integer('devices', pick('devices', 'SIM_DEVICES'), 3, 1, 500),
    prefix: pick('prefix', 'SIM_PREFIX') ?? 'sim_sensor',
    intervalMs: integer('interval', pick('interval', 'SIM_INTERVAL_MS'), 5000, 100),
    heartbeatMs: integer('heartbeat', pick('heartbeat', 'SIM_HEARTBEAT_MS'), 10_000, 100),
    invalidRate: rate('invalid-rate', pick('invalid-rate', 'SIM_INVALID_RATE')),
    caFile: caFile === undefined ? undefined : resolve(cwd, caFile),
    seed: seed === undefined ? undefined : integer('seed', seed, 0, 0),
  };
  return config;
}

function integer(
  name: string,
  raw: string | undefined,
  fallback: number,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
): number {
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}, got "${raw}"`);
  }
  return value;
}

function rate(name: string, raw: string | undefined): number {
  if (raw === undefined) return 0;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error(`${name} must be between 0 and 1, got "${raw}"`);
  }
  return value;
}
