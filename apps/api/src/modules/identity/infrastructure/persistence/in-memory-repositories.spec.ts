import {
  InMemoryApiKeyRepository,
  InMemoryRefreshTokenRepository,
  InMemoryTenantRepository,
  InMemoryUserRepository,
} from '../../application/testing/in-memory-adapters.js';
import { describeIdentityRepositories } from './identity-repositories.contract.js';

describeIdentityRepositories('in-memory', () =>
  Promise.resolve({
    tenants: new InMemoryTenantRepository(),
    users: new InMemoryUserRepository(),
    refreshTokens: new InMemoryRefreshTokenRepository(),
    apiKeys: new InMemoryApiKeyRepository(),
  }),
);
