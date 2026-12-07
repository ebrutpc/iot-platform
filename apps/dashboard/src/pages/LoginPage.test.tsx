import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '../api/client';
import { fakeApi } from '../test/fake-api';
import { LoginPage } from './LoginPage';

describe('LoginPage', () => {
  it('signs in with the entered credentials', async () => {
    const { api } = fakeApi({});
    render(<LoginPage api={api} />);

    await userEvent.type(screen.getByLabelText('E-mail'), 'admin@iot.local');
    await userEvent.type(screen.getByLabelText('Password'), 'secret-password');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(api.login).toHaveBeenCalledWith('admin@iot.local', 'secret-password');
  });

  it('shows why signing in failed', async () => {
    const { api } = fakeApi({});
    vi.mocked(api.login).mockRejectedValueOnce(
      new ApiError('Invalid e-mail or password', 'UNAUTHENTICATED'),
    );
    render(<LoginPage api={api} />);

    await userEvent.type(screen.getByLabelText('E-mail'), 'a@b.c');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'Invalid e-mail or password',
    );
  });
});
