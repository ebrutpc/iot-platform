import { join } from 'node:path';
import type { AppConfig } from '../../shared/config/app-config.js';

/**
 * Where the generated schema goes: schema.gql (committed, checked for drift in
 * CI) when developing; in memory elsewhere, since a production container's
 * file system is read-only for the app.
 */
export function schemaFile(nodeEnv: AppConfig['nodeEnv'], cwd: string): string | true {
  return nodeEnv === 'development' ? join(cwd, 'schema.gql') : true;
}
