import { randomUUID } from 'node:crypto';
import { InMemoryConnectivityRepository } from '../../application/testing/in-memory-connectivity.js';
import { describeConnectivityRepository } from './connectivity-repository.contract.js';

describeConnectivityRepository('in-memory', () => {
  const repo = new InMemoryConnectivityRepository();
  return Promise.resolve({
    repo,
    newDevice: () => Promise.resolve({ deviceId: randomUUID(), tenantId: randomUUID() }),
    outbox: () =>
      Promise.resolve(
        repo.outbox.map(({ deviceId, status, reason }) => ({ deviceId, status, reason })),
      ),
  });
});
