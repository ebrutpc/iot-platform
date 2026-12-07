/**
 * Public API of the audit module. Other modules do not call it: it reads
 * event topics and serves the log and its analytics over GraphQL.
 */
export { AuditModule } from './audit.module.js';
