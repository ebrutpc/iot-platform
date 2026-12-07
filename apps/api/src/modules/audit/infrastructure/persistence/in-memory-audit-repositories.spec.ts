import {
  InMemoryActivityRepository,
  InMemoryLogRepository,
} from '../../application/testing/in-memory-adapters.js';
import {
  describeActivityRepository,
  describeLogRepository,
} from './audit-repositories.contract.js';

describeLogRepository('in-memory', () => Promise.resolve(new InMemoryLogRepository()));
describeActivityRepository('in-memory', () => Promise.resolve(new InMemoryActivityRepository()));
