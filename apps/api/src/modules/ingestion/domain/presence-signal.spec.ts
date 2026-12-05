import { parsePresenceSignal } from './presence-signal.js';

const encode = (text: string) => new TextEncoder().encode(text);

describe('parsePresenceSignal', () => {
  it('treats any heartbeat as a sign of life, whatever its payload', () => {
    expect(parsePresenceSignal('heartbeat', encode(''))).toEqual({ ok: true, value: 'HEARTBEAT' });
    expect(parsePresenceSignal('heartbeat', encode('{"uptime":42}'))).toEqual({
      ok: true,
      value: 'HEARTBEAT',
    });
  });

  it.each([
    ['offline', 'DISCONNECTED'],
    [' OFFLINE\n', 'DISCONNECTED'],
    ['{"status":"offline"}', 'DISCONNECTED'],
    ['online', 'HEARTBEAT'],
    ['{"status":"online"}', 'HEARTBEAT'],
  ])('reads status %j (plain text or JSON, e.g. a last will) as %s', (payload, kind) => {
    expect(parsePresenceSignal('status', encode(payload))).toEqual({ ok: true, value: kind });
  });

  it.each(['', 'sleeping', '{"status":1}', '{"state":"offline"}'])(
    'refuses an unknown status %j',
    (payload) => {
      expect(parsePresenceSignal('status', encode(payload))).toMatchObject({
        ok: false,
        rejection: { reason: 'SCHEMA_VIOLATION' },
      });
    },
  );
});
