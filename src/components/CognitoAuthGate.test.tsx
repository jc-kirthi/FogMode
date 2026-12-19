import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('aws-amplify/auth', () => ({
  getCurrentUser: vi.fn().mockRejectedValue(new Error('no session')),
  signIn: vi.fn().mockResolvedValue({ isSignedIn: true }),
  signOut: vi.fn().mockResolvedValue(undefined),
  signUp: vi.fn().mockResolvedValue({ isSignUpComplete: false }),
  confirmSignUp: vi.fn().mockResolvedValue({ isSignUpComplete: true }),
}));

import { CognitoAuthGate } from './CognitoAuthGate';

afterEach(() => cleanup());

describe('CognitoAuthGate', () => {
  it('renders sign-in recovery and protects children until authentication', async () => {
    render(
      <CognitoAuthGate>
        <div>Protected application</div>
      </CognitoAuthGate>
    );

    expect(await screen.findByRole('heading', { name: 'RailMist sign in' })).toBeTruthy();
    expect(screen.queryByText('Protected application')).toBeNull();
  });

  it('allows sign-in and exposes protected children', async () => {
    render(
      <CognitoAuthGate>
        <div>Protected application</div>
      </CognitoAuthGate>
    );
    await screen.findByRole('heading', { name: 'RailMist sign in' });
    fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: 'user@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Password123!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(screen.getByText('Protected application')).toBeTruthy());
  });
});
