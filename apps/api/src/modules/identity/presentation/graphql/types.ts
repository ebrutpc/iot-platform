import { Field, ID, InputType, ObjectType, registerEnumType } from '@nestjs/graphql';
import { Paginated } from '../../../../platform/graphql/pagination.js';
import { ROLES, type Role } from '../../../../shared/auth/principal.js';
import type { ApiKey } from '../../domain/api-key.js';
import type { Tenant } from '../../domain/tenant.js';
import type { User } from '../../domain/user.js';

/*
 * GraphQL types owned by the identity module (User, Tenant, ApiKey, auth).
 * Other modules never import these; to extend User they resolve fields by id
 * (federation-style ownership, ADR-0008).
 */

export const RoleEnum = Object.fromEntries(ROLES.map((r) => [r, r])) as { [K in Role]: K };
registerEnumType(RoleEnum, {
  name: 'Role',
  valuesMap: {
    SYSTEM_ADMIN: { description: 'Operates the platform across all tenants.' },
    COMPANY_ADMIN: { description: 'Manages users and device access within one tenant.' },
    USER: { description: 'Sees the devices they were given access to.' },
  },
});

@ObjectType('Tenant')
export class TenantType {
  @Field(() => ID) id: string;
  @Field() name: string;
  @Field() createdAt: Date;

  static from(tenant: Tenant): TenantType {
    return { id: tenant.id, name: tenant.name, createdAt: tenant.createdAt };
  }
}

@ObjectType('User')
export class UserType {
  @Field(() => ID) id: string;
  @Field(() => ID, { nullable: true, description: 'null for system admins' })
  tenantId: string | null;
  @Field() email: string;
  @Field() displayName: string;
  @Field(() => RoleEnum) role: Role;
  @Field() createdAt: Date;

  static from(user: User): UserType {
    return {
      id: user.id,
      tenantId: user.tenantId,
      email: user.email.value,
      displayName: user.displayName,
      role: user.role,
      createdAt: user.createdAt,
    };
  }
}

@ObjectType()
export class TenantConnection extends Paginated(TenantType) {}

@ObjectType()
export class UserConnection extends Paginated(UserType) {}

@ObjectType()
export class AuthPayload {
  @Field({ description: 'Send as `Authorization: Bearer <token>`.' }) accessToken: string;
  @Field() accessTokenExpiresAt: Date;
  @Field({ description: 'Single use: exchange it with `refreshToken` for a new pair.' })
  refreshToken: string;
  @Field() refreshTokenExpiresAt: Date;
}

@ObjectType('ApiKey')
export class ApiKeyType {
  @Field(() => ID) id: string;
  @Field() name: string;
  @Field({ description: 'Public part of the key, to recognise it in lists.' }) prefix: string;
  @Field() createdAt: Date;
  @Field(() => Date, { nullable: true }) revokedAt: Date | null;

  static from(apiKey: ApiKey): ApiKeyType {
    return {
      id: apiKey.id,
      name: apiKey.name,
      prefix: apiKey.prefix,
      createdAt: apiKey.createdAt,
      revokedAt: apiKey.revokedAt,
    };
  }
}

@ObjectType()
export class CreatedApiKey {
  @Field(() => ApiKeyType) apiKey: ApiKeyType;
  @Field({ description: 'Shown only once. Send as the `x-api-key` header.' }) plaintext: string;
}

@InputType()
export class LoginInput {
  @Field() email: string;
  @Field() password: string;
}

@InputType()
export class CreateTenantInput {
  @Field() name: string;
}

@InputType()
export class CreateUserInput {
  @Field(() => ID, { nullable: true, description: "Defaults to the caller's tenant." })
  tenantId?: string | null;
  @Field() email: string;
  @Field() displayName: string;
  @Field(() => RoleEnum) role: Role;
  @Field() password: string;
}

@InputType()
export class UpdateUserInput {
  @Field({ nullable: true }) displayName?: string;
}
