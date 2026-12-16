import React, { useState } from 'react';

export type AccountAction = 'PASSWORD_CHANGE' | 'ACCOUNT_CLOSURE';
export type AccountClosureBlocker = { type: string; id: string; status?: string };

export type AccountActionApi = {
  requestStepUp: (action: AccountAction, password: string) => Promise<{ challengeId: string }>;
  changePassword: (input: { challengeId: string; code: string; currentPassword: string; newPassword: string }) => Promise<{ message?: string }>;
  requestClosure: (input: { challengeId: string; code: string; password: string }) => Promise<{ status: string; blockers?: AccountClosureBlocker[]; message?: string }>;
};

type Props = {
  api: AccountActionApi;
  onSessionEnded: (message: string) => void;
  closureReviewRequired?: boolean;
};

type ActionMode = 'password' | 'closure';

export function AccountActions({ api, onSessionEnded, closureReviewRequired = false }: Props) {
  const [mode, setMode] = useState<ActionMode | null>(null);
  const [stage, setStage] = useState<'credentials' | 'code'>('credentials');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [code, setCode] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const reset = () => {
    setMode(null);
    setStage('credentials');
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setCode('');
    setChallengeId('');
    setConfirmed(false);
    setMessage('');
    setError('');
  };

  const open = (nextMode: ActionMode) => {
    reset();
    setMode(nextMode);
  };

  const start = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!mode) return;
    setError('');
    setMessage('');
    if (mode === 'password') {
      if (newPassword.length < 12) { setError('Use at least 12 characters for your new password.'); return; }
      if (newPassword !== confirmPassword) { setError('The new passwords do not match.'); return; }
    }
    if (mode === 'closure' && !confirmed) { setError('Confirm that you want to close your account.'); return; }
    setBusy(true);
    try {
      const challenge = await api.requestStepUp(mode === 'password' ? 'PASSWORD_CHANGE' : 'ACCOUNT_CLOSURE', currentPassword);
      setChallengeId(challenge.challengeId);
      setStage('code');
      setMessage('A six-digit confirmation code was sent to your verified phone.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not start this account action.');
    } finally { setBusy(false); }
  };

  const finish = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!mode || !challengeId) return;
    setError('');
    setMessage('');
    setBusy(true);
    try {
      if (mode === 'password') {
        await api.changePassword({ challengeId, code, currentPassword, newPassword });
        onSessionEnded('Password changed. Sign in again with your new password.');
        return;
      }
      const result = await api.requestClosure({ challengeId, code, password: currentPassword });
      if (result.status === 'COMPLETED') {
        onSessionEnded('Your account has been closed.');
        return;
      }
      if (result.status === 'BLOCKED') {
        const details = (result.blockers ?? []).map((item) => `${item.type.replaceAll('_', ' ').toLowerCase()} ${item.id}`).join(', ');
        setError(details
          ? `Your account cannot be closed while these items are active: ${details}. Resolve them, then try again.`
          : 'Your account cannot be closed while there are active marketplace items or unresolved support cases. Resolve them, then try again.');
        setStage('credentials');
        setCode('');
        setChallengeId('');
        return;
      }
      setMessage(result.message ?? 'Your account closure request was sent for review. Your account remains active until review is complete.');
      setMode(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not complete this account action.');
    } finally { setBusy(false); }
  };

  return <>
    <section className="tds-account-actions card" aria-labelledby="account-actions-heading">
      <div>
        <h3 id="account-actions-heading">Account</h3>
        <p>Change your password or request account deletion.{closureReviewRequired ? ' Seller deletion takes effect after Talel review.' : ''}</p>
      </div>
      {message && !mode && <p className="tds-account-message" role="status">{message}</p>}
      <div className="tds-account-actions__buttons">
        <button type="button" className="btn-secondary" onClick={() => open('password')}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="7.5" cy="15.5" r="5.5" /><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3" /></svg> Change password</button>
        <button type="button" className="btn-danger" onClick={() => open('closure')}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m5 4v6m4-6v6" /></svg> Delete account</button>
      </div>
    </section>

    {mode && <div className="tds-dialog-backdrop" role="presentation">
      <section className="tds-dialog" role="dialog" aria-modal="true" aria-labelledby="account-action-title">
        <header className="tds-dialog__header">
          <div>
            <h2 id="account-action-title" className="tds-dialog__title">{mode === 'password' ? 'Change password' : 'Delete account'}</h2>
            <p className="tds-dialog__description">{stage === 'credentials' ? 'Enter your current password to continue.' : 'Enter the six-digit code sent to your verified phone.'}</p>
          </div>
          <button type="button" className="tds-icon-button" onClick={reset} aria-label="Close account action" disabled={busy}><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m18 6-12 12M6 6l12 12" /></svg></button>
        </header>
        <form onSubmit={stage === 'credentials' ? start : finish} className="tds-dialog__content tds-account-form">
          {stage === 'credentials' ? <>
            <label className="tds-field"><span className="tds-label">Current password</span><input className="tds-control" type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required /></label>
            {mode === 'password' && <>
              <label className="tds-field"><span className="tds-label">New password</span><input className="tds-control" type="password" autoComplete="new-password" minLength={12} maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required /><span className="tds-hint">Use at least 12 characters.</span></label>
              <label className="tds-field"><span className="tds-label">Confirm new password</span><input className="tds-control" type="password" autoComplete="new-password" minLength={12} maxLength={128} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required /></label>
            </>}
            {mode === 'closure' && <label className="tds-account-confirm"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /><span>I understand that closing my Talel account is permanent. I must resolve active requests and offers first.</span></label>}
          </> : <label className="tds-field"><span className="tds-label">SMS confirmation code</span><input className="tds-control" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} required /></label>}
          {message && <p className="tds-account-message" role="status">{message}</p>}
          {error && <p className="tds-error" role="alert">{error}</p>}
          <div className="tds-dialog__actions">
            <button type="button" className="btn-secondary" onClick={reset} disabled={busy}>Cancel</button>
            <button type="submit" className={mode === 'closure' ? 'btn-danger' : 'btn-primary'} disabled={busy || (stage === 'code' && code.length !== 6)}>
              {busy ? 'Please wait…' : stage === 'credentials' ? 'Continue' : mode === 'password' ? 'Change password' : 'Delete account'}
            </button>
          </div>
        </form>
      </section>
    </div>}
  </>;
}
