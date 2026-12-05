/**
 * Who is calling. Every module reads the same principal from the access token,
 * so this shape is a cross-module contract (like an event schema).
 */
export const ROLES = ['SYSTEM_ADMIN', 'COMPANY_ADMIN', 'USER'] as const;
export type Role = (typeof ROLES)[number];

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

export interface Principal {
  userId: string;
  /** null only for SYSTEM_ADMIN, who operates across tenants. */
  tenantId: string | null;
  role: Role;
}
