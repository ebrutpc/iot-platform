import { PAYLOAD_LIMITS, parseTelemetryPayload } from './telemetry-payload.js';

const now = new Date('2026-12-05T10:00:00Z');
const nowSeconds = now.getTime() / 1000;
const encode = (value: unknown) =>
  new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value));
const valid = {
  sensor_id: 'temp_sensor_01',
  timestamp: nowSeconds - 60,
  temperature: 25.4,
  humidity: 55.2,
};

describe('parseTelemetryPayload', () => {
  it('accepts the documented payload; the timestamp is in Unix seconds', () => {
    const result = parseTelemetryPayload(encode(valid), now);

    expect(result).toEqual({
      ok: true,
      value: {
        sensorId: 'temp_sensor_01',
        measuredAt: new Date('2026-12-05T09:59:00Z'),
        temperature: 25.4,
        humidity: 55.2,
      },
    });
  });

  it('ignores fields it does not know (forward compatible devices)', () => {
    expect(parseTelemetryPayload(encode({ ...valid, battery: 87 }), now).ok).toBe(true);
  });

  it('accepts readings at the edges of the sensor range', () => {
    const { temperature, humidity } = PAYLOAD_LIMITS;
    const edges = { ...valid, temperature: temperature.min, humidity: humidity.max };

    expect(parseTelemetryPayload(encode(edges), now).ok).toBe(true);
  });

  it.each([
    ['not JSON', '{"sensor_id": ', 'MALFORMED_JSON'],
    ['a JSON array', [valid], 'SCHEMA_VIOLATION'],
    ['a JSON string', '"hello"', 'SCHEMA_VIOLATION'],
    ['a missing sensor_id', { ...valid, sensor_id: undefined }, 'SCHEMA_VIOLATION'],
    ['a numeric sensor_id', { ...valid, sensor_id: 42 }, 'SCHEMA_VIOLATION'],
    ['a timestamp given as a string', { ...valid, timestamp: '1710772800' }, 'SCHEMA_VIOLATION'],
    ['a temperature given as a string', { ...valid, temperature: '25.4' }, 'SCHEMA_VIOLATION'],
    ['a missing humidity', { ...valid, humidity: undefined }, 'SCHEMA_VIOLATION'],
    ['a non-positive timestamp', { ...valid, timestamp: 0 }, 'SCHEMA_VIOLATION'],
    ['an impossible temperature', { ...valid, temperature: 1000 }, 'OUT_OF_RANGE'],
    ['a humidity above 100%', { ...valid, humidity: 100.1 }, 'OUT_OF_RANGE'],
    ['a negative humidity', { ...valid, humidity: -1 }, 'OUT_OF_RANGE'],
    // A timestamp in milliseconds by mistake lands far in the future.
    [
      'a timestamp in milliseconds',
      { ...valid, timestamp: nowSeconds * 1000 },
      'TIMESTAMP_IN_FUTURE',
    ],
    ['a reading from the future', { ...valid, timestamp: nowSeconds + 600 }, 'TIMESTAMP_IN_FUTURE'],
  ])('rejects %s', (_case, payload, reason) => {
    const result = parseTelemetryPayload(encode(payload), now);

    expect(result).toMatchObject({ ok: false, rejection: { reason } });
  });

  it('tolerates a little clock skew on the device', () => {
    const skewed = { ...valid, timestamp: nowSeconds + PAYLOAD_LIMITS.maxClockSkewMs / 1000 };

    expect(parseTelemetryPayload(encode(skewed), now).ok).toBe(true);
  });

  it('rejects oversized payloads before parsing them', () => {
    const big = encode({ ...valid, padding: 'x'.repeat(PAYLOAD_LIMITS.maxBytes) });

    expect(parseTelemetryPayload(big, now)).toMatchObject({
      ok: false,
      rejection: { reason: 'PAYLOAD_TOO_LARGE' },
    });
  });

  it('says which field is wrong', () => {
    const result = parseTelemetryPayload(encode({ ...valid, humidity: 'wet' }), now);

    expect(result).toMatchObject({
      ok: false,
      rejection: { detail: expect.stringContaining('humidity') },
    });
  });
});
