import { frenchLabel } from './frenchLabels';
import { frenchApiMessage } from './frenchMessages';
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
      if (newPassword.length < 12) { setError("Utilisez au moins 12 caractères pour votre nouveau mot de passe."); return; }
      if (newPassword !== confirmPassword) { setError("Les nouveaux mots de passe ne correspondent pas."); return; }
    }
    if (mode === 'closure' && !confirmed) { setError("Confirmez votre souhait de fermer votre compte."); return; }
    setBusy(true);
    try {
      const challenge = await api.requestStepUp(mode === 'password' ? 'PASSWORD_CHANGE' : 'ACCOUNT_CLOSURE', currentPassword);
      setChallengeId(challenge.challengeId);
      setStage('code');
      setMessage("Un code de confirmation à six chiffres a été envoyé à votre adresse e-mail.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible de démarrer cette action sur le compte.");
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
        const details = (result.blockers ?? []).map((item) => `${frenchLabel(item.type)} ${item.id}`).join(', ');
        setError(details
          ? `Votre compte ne peut pas être fermé tant que ces éléments sont actifs : ${details}. Résolvez-les, puis réessayez.`
          : "Votre compte ne peut pas être fermé tant que des éléments de la plateforme sont actifs ou que des dossiers d’assistance restent ouverts. Résolvez-les, puis réessayez.");
        setStage('credentials');
        setCode('');
        setChallengeId('');
        return;
      }
      setMessage(result.message ? frenchApiMessage(result.message, "Votre demande de fermeture a été enregistrée.") : "Votre demande de fermeture de compte a été envoyée pour examen. Votre compte reste actif jusqu’à la fin de l’examen.");
      setMode(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible de terminer cette action sur le compte.");
    } finally { setBusy(false); }
  };

  return <>
    <section className="tds-account-actions card" aria-labelledby="account-actions-heading">
      <div>
        <h3 id="account-actions-heading">{"Compte"}</h3>
        <p>{"Modifiez votre mot de passe ou demandez la suppression du compte."}{closureReviewRequired ? "La suppression du vendeur prend effet après examen par Talel." : ''}</p>
      </div>
      {message && !mode && <p className="tds-account-message" role="status">{message}</p>}
      <div className="tds-account-actions__buttons">
        <button type="button" className="btn-secondary" onClick={() => open('password')}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="7.5" cy="15.5" r="5.5" /><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3" /></svg> {"Modifier le mot de passe"}</button>
        <button type="button" className="btn-danger" onClick={() => open('closure')}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m5 4v6m4-6v6" /></svg> {"Supprimer le compte"}</button>
      </div>
    </section>

    {mode && <div className="tds-dialog-backdrop" role="presentation">
      <section className="tds-dialog" role="dialog" aria-modal="true" aria-labelledby="account-action-title">
        <header className="tds-dialog__header">
          <div>
            <h2 id="account-action-title" className="tds-dialog__title">{mode === 'password' ? "Modifier le mot de passe" : "Supprimer le compte"}</h2>
            <p className="tds-dialog__description">{stage === 'credentials' ? "Saisissez votre mot de passe actuel pour continuer." : "Saisissez le code à six chiffres envoyé par e-mail."}</p>
          </div>
          <button type="button" className="tds-icon-button" onClick={reset} aria-label={"Fermer l’action sur le compte"} disabled={busy}><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m18 6-12 12M6 6l12 12" /></svg></button>
        </header>
        <form onSubmit={stage === 'credentials' ? start : finish} className="tds-dialog__content tds-account-form">
          {stage === 'credentials' ? <>
            <label className="tds-field"><span className="tds-label">{"Mot de passe actuel"}</span><input className="tds-control" type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required /></label>
            {mode === 'password' && <>
              <label className="tds-field"><span className="tds-label">{"Nouveau mot de passe"}</span><input className="tds-control" type="password" autoComplete="new-password" minLength={12} maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required /><span className="tds-hint">{"Utilisez au moins 12 caractères."}</span></label>
              <label className="tds-field"><span className="tds-label">{"Confirmer le nouveau mot de passe"}</span><input className="tds-control" type="password" autoComplete="new-password" minLength={12} maxLength={128} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required /></label>
            </>}
            {mode === 'closure' && <label className="tds-account-confirm"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /><span>{"Je comprends que la fermeture de mon compte Talel est définitive. Je dois d’abord résoudre mes demandes et offres actives."}</span></label>}
          </> : <label className="tds-field"><span className="tds-label">{"Code de confirmation par e-mail"}</span><input className="tds-control" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} required /></label>}
          {message && <p className="tds-account-message" role="status">{message}</p>}
          {error && <p className="tds-error" role="alert">{error}</p>}
          <div className="tds-dialog__actions">
            <button type="button" className="btn-secondary" onClick={reset} disabled={busy}>{"Annuler"}</button>
            <button type="submit" className={mode === 'closure' ? 'btn-danger' : 'btn-primary'} disabled={busy || (stage === 'code' && code.length !== 6)}>
              {busy ? "Veuillez patienter…" : stage === 'credentials' ? "Continuer" : mode === 'password' ? "Modifier le mot de passe" : "Supprimer le compte"}
            </button>
          </div>
        </form>
      </section>
    </div>}
  </>;
}
