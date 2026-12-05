import type { RejectionReason } from '../../domain/rejection.js';

/** What became of one MQTT message (the MQTT adapter logs refusals). */
export type IngestionOutcome =
  | { readonly status: 'accepted'; readonly eventId: string }
  | {
      readonly status: 'rejected';
      readonly eventId: string;
      readonly reason: RejectionReason;
      readonly detail: string;
    };
