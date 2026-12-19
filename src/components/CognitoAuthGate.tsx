import { useEffect, useState, type FormEvent } from 'react';
import { confirmSignUp, signIn, signOut, signUp } from 'aws-amplify/auth';
import type { ReactNode } from 'react';

export function CognitoAuthGate({ children }: { children: ReactNode }) {
  const [checking, setChecking] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');

  useEffect(() => {
    import('aws-amplify/auth')
      .then(({ getCurrentUser }) => getCurrentUser())
      .then(() => setAuthenticated(true))
      .catch(() => setAuthenticated(false))
      .finally(() => setChecking(false));
    const handleAuthRequired = () => setAuthenticated(false);
    window.addEventListener('railmist-auth-required', handleAuthRequired);
    return () => window.removeEventListener('railmist-auth-required', handleAuthRequired);
  }, []);

  async function handleSignIn(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await signIn({ username: email, password });
      if (result.isSignedIn) setAuthenticated(true);
      else setError('Additional sign-in steps are required.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSignUp() {
    setBusy(true);
    setError(null);
    try {
      await signUp({ username: email, password, options: { userAttributes: { email } } });
      setConfirming(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Registration failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirm(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await confirmSignUp({ username: email, confirmationCode: code });
      setConfirming(false);
      setError('Registration confirmed. Sign in to continue.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Confirmation failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    await signOut();
    setAuthenticated(false);
  }

  if (checking) return <main style={{ padding: 24 }}>Loading authentication…</main>;
  if (authenticated) {
    return (
      <>
        <button type="button" onClick={() => void handleSignOut()} style={{ position: 'fixed', right: 12, top: 12, zIndex: 1000 }}>
          Sign out
        </button>
        {children}
      </>
    );
  }

  return (
    <main className="panel" style={{ maxWidth: 420, margin: '64px auto' }}>
      <h1>RailMist sign in</h1>
      {confirming ? (
        <form onSubmit={handleConfirm}>
          <label>Email<input value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label>Confirmation code<input value={code} onChange={(e) => setCode(e.target.value)} /></label>
          <button type="submit" disabled={busy}>Confirm</button>
        </form>
      ) : (
        <form onSubmit={handleSignIn}>
          <label>Email<input value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          <button type="submit" disabled={busy}>Sign in</button>
          <button type="button" disabled={busy} onClick={() => void handleSignUp()}>Register</button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
