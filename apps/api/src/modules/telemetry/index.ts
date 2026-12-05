/**
 * Public API of the telemetry module. Other modules do not call it: it reads
 * telemetry.raw.v1 and extends the GraphQL Device type with `readings`.
 */
export { TelemetryModule } from './telemetry.module.js';
