import { Inject, Module, type OnApplicationBootstrap } from '@nestjs/common';
import { provideClass } from '../../platform/di/provide-class.js';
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
import { AuthenticateApiKey } from './application/use-cases/authenticate-api-key.js';
import { CreateApiKey } from './application/use-cases/create-api-key.js';
import { ListApiKeys } from './application/use-cases/list-api-keys.js';
import { RevokeApiKey } from './application/use-cases/revoke-api-key.js';
import { EnsureSystemAdmin } from './application/use-cases/ensure-system-admin.js';
import { Login } from './application/use-cases/login.js';
import { Logout } from './application/use-cases/logout.js';
import { RefreshSession } from './application/use-cases/refresh-session.js';
import { SessionTokens } from './application/use-cases/session-tokens.js';
import { IdentityFacade } from './application/identity-facade.js';
import { CreateTenant } from './application/use-cases/create-tenant.js';
import { ListTenants } from './application/use-cases/list-tenants.js';
import { ChangeUserRole } from './application/use-cases/change-user-role.js';
import { CreateUser } from './application/use-cases/create-user.js';
import { GetUser } from './application/use-cases/get-user.js';
import { ListUsers } from './application/use-cases/list-users.js';
import { UpdateUser } from './application/use-cases/update-user.js';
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

/**
 * The use cases are plain classes (no Nest decorators, see the
 * application-is-framework-free rule); this is where their ports get bound.
 * Token order = constructor parameter order.
 */
const useCases = [
  provideClass(CreateTenant, [TENANT_REPOSITORY]),
  provideClass(ListTenants, [TENANT_REPOSITORY]),
  provideClass(CreateUser, [USER_REPOSITORY, TENANT_REPOSITORY, PASSWORD_HASHER]),
  provideClass(ListUsers, [USER_REPOSITORY]),
  provideClass(GetUser, [USER_REPOSITORY]),
  provideClass(UpdateUser, [USER_REPOSITORY]),
  provideClass(ChangeUserRole, [USER_REPOSITORY]),
  provideClass(SessionTokens, [
    ACCESS_TOKEN_ISSUER,
    REFRESH_TOKEN_REPOSITORY,
    CLOCK,
    IDENTITY_SETTINGS,
  ]),
  provideClass(Login, [USER_REPOSITORY, PASSWORD_HASHER, SessionTokens]),
  provideClass(RefreshSession, [
    REFRESH_TOKEN_REPOSITORY,
    USER_REPOSITORY,
    SessionTokens,
    CLOCK,
    IDENTITY_SETTINGS,
  ]),
  provideClass(Logout, [REFRESH_TOKEN_REPOSITORY, CLOCK]),
  provideClass(EnsureSystemAdmin, [USER_REPOSITORY, PASSWORD_HASHER]),
  provideClass(CreateApiKey, [API_KEY_REPOSITORY, CLOCK]),
  provideClass(ListApiKeys, [API_KEY_REPOSITORY]),
  provideClass(RevokeApiKey, [API_KEY_REPOSITORY, CLOCK]),
  provideClass(AuthenticateApiKey, [API_KEY_REPOSITORY, USER_REPOSITORY]),
  provideClass(IdentityFacade, [TENANT_REPOSITORY, USER_REPOSITORY]),
];

/**
 * Identity: tenants, users, roles, sessions and API keys. Binds its ports to
 * adapters (Prisma, argon2, JWT) and exposes one thing to the rest of the
 * process: the API key authenticator used by the transport's auth guard, and
 * IdentityFacade for other modules.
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
  exports: [API_KEY_AUTHENTICATOR, IdentityFacade],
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
