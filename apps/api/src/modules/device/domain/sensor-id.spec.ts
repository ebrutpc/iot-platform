import { ValidationError } from '../../../shared/errors/domain-error.js';
import { SensorId } from './sensor-id.js';

describe('SensorId', () => {
  it.each(['temp_sensor_01', 'cold-room-3', 'ABC'])('accepts %j', (raw) => {
    expect(SensorId.create(raw).value).toBe(raw);
  });

  // It becomes an MQTT username and a topic level, so wildcards, separators
  // and the reserved `$` prefix must never get in.
  it.each(['', 'ab', 'a/b/c', 'sensor+1', 'sensor#', '$SYS', 'has space', 'x'.repeat(65)])(
    'rejects %j',
    (raw) => {
      expect(() => SensorId.create(raw)).toThrow(ValidationError);
    },
  );
});
