/**
 * Public API of the ingestion module. It has no facade: other modules learn
 * about telemetry through its events (src/contracts/telemetry.v1.ts).
 */
export { IngestionModule } from './ingestion.module.js';
