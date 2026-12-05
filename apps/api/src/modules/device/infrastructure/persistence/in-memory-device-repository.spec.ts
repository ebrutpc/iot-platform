import { InMemoryDeviceRepository } from '../../application/testing/in-memory-adapters.js';
import { describeDeviceRepository } from './device-repository.contract.js';

describeDeviceRepository('in-memory', () => Promise.resolve(new InMemoryDeviceRepository()));
