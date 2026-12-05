import { accept, refuse, type Checked } from './rejection.js';

describe('Checked results', () => {
  it('accept carries the value', () => {
    const result: Checked<number> = accept(42);

    expect(result).toEqual({ ok: true, value: 42 });
  });

  it('refuse carries the reason and a readable detail', () => {
    const result: Checked<number> = refuse('OUT_OF_RANGE', 'humidity 140 is outside [0, 100]');

    expect(result).toEqual({
      ok: false,
      rejection: { reason: 'OUT_OF_RANGE', detail: 'humidity 140 is outside [0, 100]' },
    });
  });
});
