import type { Random } from './random.js';

export interface SensorState {
  readonly temperature: number;
  readonly humidity: number;
}

/** Same bounds the platform validates against. */
export const LIMITS = {
  temperature: { min: -55, max: 125 },
  humidity: { min: 0, max: 100 },
} as const;

const BASELINE = { temperature: 23, humidity: 50 };
const MAX_STEP = { temperature: 0.5, humidity: 1 };
/** Pull towards the baseline so a long run wanders but does not drift away. */
const REVERSION = 0.05;

export function initialState(random: Random): SensorState {
  return {
    temperature: BASELINE.temperature + (random() * 2 - 1) * 5,
    humidity: BASELINE.humidity + (random() * 2 - 1) * 15,
  };
}

/** One step of a mean-reverting random walk. */
export function nextState(state: SensorState, random: Random): SensorState {
  return {
    temperature: step('temperature', state.temperature, random),
    humidity: step('humidity', state.humidity, random),
  };
}

function step(name: keyof typeof LIMITS, value: number, random: Random): number {
  const noise = (random() * 2 - 1) * MAX_STEP[name] * (1 - REVERSION);
  const pull = (BASELINE[name] - value) * REVERSION;
  const delta = Math.max(-MAX_STEP[name], Math.min(MAX_STEP[name], noise + pull));
  return clamp(value + delta, LIMITS[name].min, LIMITS[name].max);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** The device payload: {"sensor_id", "timestamp" (Unix seconds), "temperature", "humidity"}. */
export function toPayload(sensorId: string, state: SensorState, now: Date): string {
  return JSON.stringify({
    sensor_id: sensorId,
    timestamp: Math.floor(now.getTime() / 1000),
    temperature: round1(state.temperature),
    humidity: round1(state.humidity),
  });
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
