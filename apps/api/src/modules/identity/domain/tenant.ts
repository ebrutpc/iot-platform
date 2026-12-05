import { randomUUID } from 'node:crypto';
import { boundedName } from './text.js';

export interface TenantProps {
  id: string;
  name: string;
  createdAt: Date;
}

/** A customer company. Users, devices and data always belong to exactly one tenant. */
export class Tenant {
  private constructor(private readonly props: TenantProps) {}

  static create(name: string): Tenant {
    return new Tenant({
      id: randomUUID(),
      name: boundedName(name, 'Tenant name', 2, 100),
      createdAt: new Date(),
    });
  }

  /** Rebuilds a tenant from storage (no validation: it was valid when saved). */
  static restore(props: TenantProps): Tenant {
    return new Tenant({ ...props });
  }

  get id() {
    return this.props.id;
  }
  get name() {
    return this.props.name;
  }
  get createdAt() {
    return this.props.createdAt;
  }
}
