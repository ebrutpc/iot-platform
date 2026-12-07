import { render, screen } from '@testing-library/react';
import { createSession } from './api/session';
import { App } from './App';
import { fakeApi } from './test/fake-api';

const memory = () => {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
};

const emptyDevices = { devices: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } };

function signedIn(role: string) {
  const session = createSession(memory());
  session.save({ accessToken: 'a', refreshToken: 'r' });
  const { api } = fakeApi({
    'me {': () => ({ me: { id: 'u1', email: 'ops@acme.example', displayName: 'Ops', role } }),
    'devices(': () => emptyDevices,
  });
  return { session, api };
}

describe('App', () => {
  beforeEach(() => {
    window.location.hash = '';
  });

  it('asks to sign in without a session', () => {
    const { api } = fakeApi({});
    render(<App api={api} session={createSession(memory())} />);
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
  });

  it('shows the devices and the admin menu to company admins', async () => {
    const { api, session } = signedIn('COMPANY_ADMIN');
    render(<App api={api} session={session} />);

    expect(await screen.findByRole('heading', { name: 'Devices' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Analytics' })).toBeTruthy();
    expect(screen.getByText('ops@acme.example')).toBeTruthy();
  });

  it('hides analytics from users', async () => {
    const { api, session } = signedIn('USER');
    render(<App api={api} session={session} />);

    await screen.findByRole('heading', { name: 'Devices' });
    expect(screen.queryByRole('link', { name: 'Analytics' })).toBeNull();
  });
});
