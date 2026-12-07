import { seededRandom } from './random.js';
import { INVALID_KINDS, invalidPayload, shouldSendInvalid } from './faults.js';

const now = new Date('2024-03-18T14:40:00Z');

describe('invalid payloads', () => {
  it('MALFORMED_JSON is not JSON', () => {
    expect(() => JSON.parse(invalidPayload('MALFORMED_JSON', 's1', now))).toThrow();
  });

  it('SCHEMA_VIOLATION misses a required field', () => {
    const data = JSON.parse(invalidPayload('SCHEMA_VIOLATION', 's1', now)) as object;
    expect(data).not.toHaveProperty('temperature');
  });

  it('OUT_OF_RANGE reports an impossible temperature', () => {
    const data = JSON.parse(invalidPayload('OUT_OF_RANGE', 's1', now)) as { temperature: number };
    expect(data.temperature).toBeGreaterThan(125);
  });

  it('TIMESTAMP_IN_FUTURE is dated an hour ahead', () => {
    const data = JSON.parse(invalidPayload('TIMESTAMP_IN_FUTURE', 's1', now)) as {
      timestamp: number;
    };
    expect(data.timestamp).toBe(now.getTime() / 1000 + 3600);
  });

  it('covers every kind', () => {
    expect(INVALID_KINDS).toEqual([
      'MALFORMED_JSON',
      'SCHEMA_VIOLATION',
      'OUT_OF_RANGE',
      'TIMESTAMP_IN_FUTURE',
    ]);
  });
});

describe('shouldSendInvalid', () => {
  it('never at rate 0, always at rate 1', () => {
    const rng = seededRandom(5);
    for (let i = 0; i < 100; i++) {
      expect(shouldSendInvalid(rng, 0)).toBe(false);
      expect(shouldSendInvalid(rng, 1)).toBe(true);
    }
  });

  it('roughly matches the rate', () => {
    const rng = seededRandom(9);
    let invalid = 0;
    for (let i = 0; i < 10_000; i++) if (shouldSendInvalid(rng, 0.1)) invalid++;
    expect(invalid).toBeGreaterThan(800);
    expect(invalid).toBeLessThan(1200);
  });
});
