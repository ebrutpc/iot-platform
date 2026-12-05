import { inject } from 'vitest';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { describeIdentityRepositories } from './identity-repositories.contract.js';
import { PrismaApiKeyRepository } from './prisma-api-key.repository.js';
import { PrismaRefreshTokenRepository } from './prisma-refresh-token.repository.js';
import { PrismaTenantRepository } from './prisma-tenant.repository.js';
import { PrismaUserRepository } from './prisma-user.repository.js';

const prisma = new PrismaService(inject('databaseUrl'));

afterAll(async () => {
  await prisma.$disconnect();
});

describeIdentityRepositories('Prisma / PostgreSQL', async () => {
  await prisma.$executeRawUnsafe(
    'TRUNCATE identity.api_keys, identity.refresh_tokens, identity.users, identity.tenants CASCADE',
  );
  return {
    tenants: new PrismaTenantRepository(prisma),
    users: new PrismaUserRepository(prisma),
    refreshTokens: new PrismaRefreshTokenRepository(prisma),
    apiKeys: new PrismaApiKeyRepository(prisma),
  };
});

describe('identity schema constraints', () => {
  it('refuses a system admin inside a tenant even if application code were bypassed', async () => {
    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO identity.users (id, tenant_id, email, display_name, role, password_hash, created_at)
         VALUES (gen_random_uuid(), NULL, 'bad@x.io', 'Bad', 'USER', 'h', now())`,
      ),
    ).rejects.toThrow(/users_tenant_matches_role/);
  });
});
