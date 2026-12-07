export interface Tokens {
  readonly accessToken: string;
  readonly refreshToken: string;
}

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem'>;

const KEY = 'iot.session';

/**
 * The signed-in user's tokens. Kept in sessionStorage: survives a reload,
 * ends with the tab, and is never shared with other tabs.
 */
export function createSession(storage: Storage) {
  const listeners = new Set<(tokens: Tokens | null) => void>();
  const read = (): Tokens | null => {
    const raw = storage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Tokens) : null;
  };
  const notify = () => listeners.forEach((listener) => listener(read()));

  return {
    current: read,
    save(tokens: Tokens) {
      storage.setItem(KEY, JSON.stringify(tokens));
      notify();
    },
    clear() {
      storage.removeItem(KEY);
      notify();
    },
    onChange(listener: (tokens: Tokens | null) => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export type Session = ReturnType<typeof createSession>;
