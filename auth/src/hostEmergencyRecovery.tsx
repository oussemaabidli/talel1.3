import { useState, type FormEvent } from 'react';
import { AuthShell } from './components/AuthShell';
import { PasswordInput } from './components/AuthFields';

type RecoveryChallenge = { challengeId: string; nonce: string; expiresAt: string; signingMessage: string; requiredKeyIds: ['OWNER_KEY_1', 'OWNER_KEY_2'] };

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result?.error?.message ?? 'The recovery request could not be completed.');
  return result.data as T;
}

export function HostEmergencyRecoveryPage() {
  const [challenge, setChallenge] = useState<RecoveryChallenge | null>(null);
  const [signature1, setSignature1] = useState('');
  const [signature2, setSignature2] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [message, setMessage] = useState('');
  const [complete, setComplete] = useState(false);
  const [busy, setBusy] = useState(false);

  async function issueChallenge() {
    setBusy(true); setMessage('');
    try { setChallenge(await post<RecoveryChallenge>('/central/host-emergency/challenge', {})); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Emergency recovery is unavailable.'); }
    finally { setBusy(false); }
  }

  async function recover(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    if (!challenge) { setMessage('Issue a recovery challenge first.'); return; }
    if (password !== confirmation) { setMessage('The new passwords do not match.'); return; }
    setBusy(true);
    try {
      await post('/central/host-emergency/complete', {
        challengeId: challenge.challengeId,
        nonce: challenge.nonce,
        newPassword: password,
        signatures: [
          { keyId: 'OWNER_KEY_1', signature: signature1.trim() },
          { keyId: 'OWNER_KEY_2', signature: signature2.trim() },
        ],
      });
      setComplete(true);
      setChallenge(null); setSignature1(''); setSignature2(''); setPassword(''); setConfirmation('');
      setMessage('Host password reset. All previous sessions were revoked. Sign in with the new password.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'The recovery proof could not be verified.'); }
    finally { setBusy(false); }
  }

  return (
    <AuthShell
      heroEyebrow="TALEL OWNER RECOVERY"
      heroTitle="Two independent owner signatures are required."
      heroSubtitle="Out-of-band Host password recovery revokes existing sessions and restores access without bypassing normal authentication."
    >
      <h2 className="auth-card-title">Recover the Host account</h2>
      <p className="auth-card-subtitle">
        This resets the existing Host password and revokes all sessions. It never creates a login session or bypasses normal password sign-in. Keep both private signing keys offline.
      </p>

      {message && <p role="status" className="status-banner" style={{ marginBottom: 16 }}>{message}</p>}

      {complete ? (
        <button type="button" className="btn-primary" onClick={() => { setComplete(false); setMessage(''); }}>
          Start another recovery
        </button>
      ) : (
        <>
          {!challenge ? (
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void issueChallenge()}>
              {busy ? 'Preparing…' : 'Issue one-time challenge'}
            </button>
          ) : (
            <form className="auth-form" onSubmit={(event) => void recover(event)}>
              <div className="field-group">
                <label htmlFor="signing-message" className="field-label">Signing message</label>
                <textarea id="signing-message" readOnly rows={4} className="field-textarea" value={challenge.signingMessage} />
                <p className="field-hint">
                  Expires {new Date(challenge.expiresAt).toLocaleString()}. Have each offline custodian verify and sign these exact bytes independently. Do not edit the message.
                </p>
              </div>
              <div className="field-group">
                <label htmlFor="sig-1" className="field-label">Owner key 1 signature</label>
                <textarea id="sig-1" required rows={2} autoComplete="off" className="field-textarea" value={signature1} onChange={(event) => setSignature1(event.target.value)} />
              </div>
              <div className="field-group">
                <label htmlFor="sig-2" className="field-label">Owner key 2 signature</label>
                <textarea id="sig-2" required rows={2} autoComplete="off" className="field-textarea" value={signature2} onChange={(event) => setSignature2(event.target.value)} />
              </div>
              <PasswordInput
                label="New Host password"
                required
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <PasswordInput
                label="Confirm new Host password"
                required
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
              />
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? 'Verifying both keys…' : 'Reset Host password and revoke sessions'}
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={() => { setChallenge(null); setSignature1(''); setSignature2(''); setPassword(''); setConfirmation(''); setMessage(''); }}
              >
                Discard challenge
              </button>
            </form>
          )}
        </>
      )}

      <hr className="auth-divider" />
      <p className="field-hint" style={{ textAlign: 'center' }}>
        Every issued, rejected, and completed recovery is recorded in the append-only security audit history.
      </p>
    </AuthShell>
  );
}
