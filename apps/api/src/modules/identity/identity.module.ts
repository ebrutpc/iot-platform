import { Inject, Module, type OnApplicationBootstrap } from '@nestjs/common';
import { API_KEY_AUTHENTICATOR } from '../../shared/auth/api-key-authenticator.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/app-config.js';
import {
  ACCESS_TOKEN_ISSUER,
  API_KEY_REPOSITORY,
  CLOCK,
  IDENTITY_SETTINGS,
  PASSWORD_HASHER,
  REFRESH_TOKEN_REPOSITORY,
  TENANT_REPOSITORY,
  USER_REPOSITORY,
  type Clock,
} from './application/ports.js';
import {
  AuthenticateApiKey,
  CreateApiKey,
  ListApiKeys,
  RevokeApiKey,
} from './application/use-cases/api-keys.js';
import {
  EnsureSystemAdmin,
  Login,
  Logout,
  RefreshSession,
  SessionTokens,
} from './application/use-cases/sessions.js';
import { CreateTenant, ListTenants } from './application/use-cases/tenants.js';
import {
  ChangeUserRole,
  CreateUser,
  GetUser,
  ListUsers,
  UpdateUser,
} from './application/use-cases/users.js';
import { PrismaApiKeyRepository } from './infrastructure/persistence/prisma-api-key.repository.js';
import { PrismaRefreshTokenRepository } from './infrastructure/persistence/prisma-refresh-token.repository.js';
import { PrismaTenantRepository } from './infrastructure/persistence/prisma-tenant.repository.js';
import { PrismaUserRepository } from './infrastructure/persistence/prisma-user.repository.js';
import { Argon2PasswordHasher } from './infrastructure/security/argon2-password-hasher.js';
import { JwtAccessTokenIssuer } from './infrastructure/security/jwt-access-token-issuer.js';
import { SystemClock } from './infrastructure/security/system-clock.js';
import { ApiKeyResolver } from './presentation/graphql/api-key.resolver.js';
import { AuthResolver } from './presentation/graphql/auth.resolver.js';
import { TenantResolver } from './presentation/graphql/tenant.resolver.js';
import { UserResolver } from './presentation/graphql/user.resolver.js';

const useCases = [
  CreateTenant,
  ListTenants,
  CreateUser,
  ListUsers,
  GetUser,
  UpdateUser,
  ChangeUserRole,
  SessionTokens,
  Login,
  RefreshSession,
  Logout,
  EnsureSystemAdmin,
  CreateApiKey,
  ListApiKeys,
  RevokeApiKey,
  AuthenticateApiKey,
];

/**
 * Identity: tenants, users, roles, sessions and API keys. Binds its ports to
 * adapters (Prisma, argon2, JWT) and exposes one thing to the rest of the
 * process: the API key authenticator used by the transport's auth guard.
 */
@Module({
  providers: [
    ...useCases,
    AuthResolver,
    TenantResolver,
    UserResolver,
    ApiKeyResolver,
    { provide: TENANT_REPOSITORY, useClass: PrismaTenantRepository },
    { provide: USER_REPOSITORY, useClass: PrismaUserRepository },
    { provide: REFRESH_TOKEN_REPOSITORY, useClass: PrismaRefreshTokenRepository },
    { provide: API_KEY_REPOSITORY, useClass: PrismaApiKeyRepository },
    { provide: PASSWORD_HASHER, useClass: Argon2PasswordHasher },
    { provide: CLOCK, useClass: SystemClock },
    {
      provide: ACCESS_TOKEN_ISSUER,
      inject: [APP_CONFIG, CLOCK],
      useFactory: (config: AppConfig, clock: Clock) =>
        new JwtAccessTokenIssuer(config.auth.jwtSecret, config.auth.accessTokenTtlSeconds, clock),
    },
    {
      provide: IDENTITY_SETTINGS,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => ({
        refreshTokenTtlMs: config.auth.refreshTokenTtlDays * 24 * 3_600_000,
      }),
    },
    { provide: API_KEY_AUTHENTICATOR, useExisting: AuthenticateApiKey },
  ],
  exports: [API_KEY_AUTHENTICATOR],
})
export class IdentityModule implements OnApplicationBootstrap {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly ensureSystemAdmin: EnsureSystemAdmin,
  ) {}

  /** Creates the first system admin from BOOTSTRAP_ADMIN_* if it does not exist yet. */
  async onApplicationBootstrap(): Promise<void> {
    const admin = this.config.bootstrapAdmin;
    if (admin) await this.ensureSystemAdmin.execute(admin.email, admin.password);
  }
}
