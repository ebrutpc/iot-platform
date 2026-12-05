/**
 * Why a message was not accepted as telemetry. Rejected messages are not
 * dropped silently: they go to the quarantine topic with this reason.
 */
export type RejectionReason =
  | 'INVALID_TOPIC'
  | 'UNKNOWN_DEVICE'
  | 'TENANT_MISMATCH'
  | 'DEVICE_INACTIVE'
  | 'PAYLOAD_TOO_LARGE'
  | 'MALFORMED_JSON'
  | 'SCHEMA_VIOLATION'
  | 'OUT_OF_RANGE'
  | 'TIMESTAMP_IN_FUTURE'
  | 'SENSOR_MISMATCH';

export interface Rejection {
  readonly reason: RejectionReason;
  /** Human-readable explanation for whoever inspects the quarantine. */
  readonly detail: string;
}

export type Refused = { readonly ok: false; readonly rejection: Rejection };

/**
 * Result of a check that may refuse a message: the value it produced, or why
 * not. Refusals are expected outcomes (bad input), so they are values, not exceptions.
 */
export type Checked<T> = { readonly ok: true; readonly value: T } | Refused;

export function accept<T>(value: T): Checked<T> {
  return { ok: true, value };
}

export function refuse(reason: RejectionReason, detail: string): Refused {
  return { ok: false, rejection: { reason, detail } };
}
