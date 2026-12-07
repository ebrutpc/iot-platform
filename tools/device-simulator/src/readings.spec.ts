import { seededRandom } from './random.js';
import { initialState, nextState, toPayload, LIMITS } from './readings.js';

describe('seededRandom', () => {
  it('repeats the same sequence for the same seed', () => {
    const a = seededRandom(42);
    const b = seededRandom(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it('stays within [0, 1)', () => {
    const rng = seededRandom(7);
    for (let i = 0; i < 1000; i++) {
      const value = rng();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});

describe('sensor readings', () => {
  it('start around room conditions', () => {
    const state = initialState(seededRandom(1));
    expect(state.temperature).toBeGreaterThanOrEqual(18);
    expect(state.temperature).toBeLessThanOrEqual(28);
    expect(state.humidity).toBeGreaterThanOrEqual(35);
    expect(state.humidity).toBeLessThanOrEqual(65);
  });

  it('drift in small steps and never leave the plausible range', () => {
    const rng = seededRandom(3);
    let state = initialState(rng);
    for (let i = 0; i < 10_000; i++) {
      const next = nextState(state, rng);
      expect(Math.abs(next.temperature - state.temperature)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(next.humidity - state.humidity)).toBeLessThanOrEqual(1);
      expect(next.temperature).toBeGreaterThanOrEqual(LIMITS.temperature.min);
      expect(next.temperature).toBeLessThanOrEqual(LIMITS.temperature.max);
      expect(next.humidity).toBeGreaterThanOrEqual(LIMITS.humidity.min);
      expect(next.humidity).toBeLessThanOrEqual(LIMITS.humidity.max);
      state = next;
    }
  });

  it('become the payload format the platform expects', () => {
    const payload = toPayload(
      'temp_sensor_01',
      { temperature: 25.4321, humidity: 55.2187 },
      new Date('2024-03-18T14:40:00.900Z'),
    );
    expect(JSON.parse(payload)).toEqual({
      sensor_id: 'temp_sensor_01',
      timestamp: 1710772800,
      temperature: 25.4,
      humidity: 55.2,
    });
  });
});
