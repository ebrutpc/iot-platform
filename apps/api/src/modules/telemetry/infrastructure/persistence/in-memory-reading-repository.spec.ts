import { InMemoryReadingRepository } from '../../application/testing/in-memory-adapters.js';
import { describeReadingRepository } from './reading-repository.contract.js';

describeReadingRepository('in-memory', () => Promise.resolve(new InMemoryReadingRepository()));
