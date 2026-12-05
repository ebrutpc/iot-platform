import { ValidationError } from '../../../shared/errors/domain-error.js';

// Letters, digits, `_` and `-`: safe as an MQTT username and as a topic level
// (no `/`, `+`, `#`, and no leading `$`, which MQTT reserves).
const PATTERN = /^[A-Za-z0-9_-]{3,64}$/;

/**
 * The device's external identifier (as in the payload's `sensor_id`). Unique
 * across the platform because it is also the device's MQTT username.
 */
export class SensorId {
  private constructor(readonly value: string) {}

  static create(raw: string): SensorId {
    if (!PATTERN.test(raw)) {
      throw new ValidationError('Sensor id must be 3-64 characters: letters, digits, "_" or "-"');
    }
    return new SensorId(raw);
  }

  toString(): string {
    return this.value;
  }
}
