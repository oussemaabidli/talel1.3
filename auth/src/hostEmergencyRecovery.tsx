import { frenchApiMessage } from '../../shared/frenchMessages.ts';
import { useState, type FormEvent } from 'react';
import { AuthShell } from './components/AuthShell';
import { PasswordInput } from './components/AuthFields';

type RecoveryChallenge = { challengeId: string; nonce: string; expiresAt: string; signingMessage: string; requiredKeyIds: ['OWNER_KEY_1', 'OWNER_KEY_2'] };

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(frenchApiMessage(result?.error?.message, 'Impossible de terminer la demande de récupération.'));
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
    catch (error) { setMessage(error instanceof Error ? error.message : "La récupération d’urgence est indisponible."); }
    finally { setBusy(false); }
  }

  async function recover(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    if (!challenge) { setMessage("Émettez d’abord un défi de récupération."); return; }
    if (password !== confirmation) { setMessage("Les nouveaux mots de passe ne correspondent pas."); return; }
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
      setMessage("Mot de passe administrateur réinitialisé. Toutes les sessions précédentes ont été révoquées. Connectez-vous avec le nouveau mot de passe.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Impossible de vérifier la preuve de récupération."); }
    finally { setBusy(false); }
  }

  return (
    <AuthShell
      heroEyebrow="RÉCUPÉRATION DU COMPTE PROPRIÉTAIRE TALEL"
      heroTitle="Deux signatures indépendantes des propriétaires sont requises."
      heroSubtitle="La récupération hors bande du mot de passe administrateur révoque les sessions existantes et rétablit l’accès sans contourner l’authentification habituelle."
    >
      <h2 className="auth-card-title">{"Récupérer le compte administrateur"}</h2>
      <p className="auth-card-subtitle">
        {"Cette opération réinitialise le mot de passe administrateur et révoque toutes les sessions. Elle ne crée aucune session et ne contourne pas la connexion habituelle. Conservez les deux clés privées hors ligne."}
      </p>

      {message && <p role="status" className="status-banner" style={{ marginBottom: 16 }}>{message}</p>}

      {complete ? (
        <button type="button" className="btn-primary" onClick={() => { setComplete(false); setMessage(''); }}>
          {"Démarrer une autre récupération"}
        </button>
      ) : (
        <>
          {!challenge ? (
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void issueChallenge()}>
              {busy ? "Préparation…" : "Émettre un défi à usage unique"}
            </button>
          ) : (
            <form className="auth-form" onSubmit={(event) => void recover(event)}>
              <div className="field-group">
                <label htmlFor="signing-message" className="field-label">{"Signature du message"}</label>
                <textarea id="signing-message" readOnly rows={4} className="field-textarea" value={challenge.signingMessage} />
                <p className="field-hint">
                  {"Expire le"} {new Date(challenge.expiresAt).toLocaleString('fr-TN')}. Chaque détenteur de clé doit vérifier et signer ces octets indépendamment, hors ligne. Ne modifiez pas le message.
                </p>
              </div>
              <div className="field-group">
                <label htmlFor="sig-1" className="field-label">{"Signature de la clé propriétaire 1"}</label>
                <textarea id="sig-1" required rows={2} autoComplete="off" className="field-textarea" value={signature1} onChange={(event) => setSignature1(event.target.value)} />
              </div>
              <div className="field-group">
                <label htmlFor="sig-2" className="field-label">{"Signature de la clé propriétaire 2"}</label>
                <textarea id="sig-2" required rows={2} autoComplete="off" className="field-textarea" value={signature2} onChange={(event) => setSignature2(event.target.value)} />
              </div>
              <PasswordInput
                label={"Nouveau mot de passe administrateur"}
                required
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <PasswordInput
                label={"Confirmer le nouveau mot de passe de l’administrateur"}
                required
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
              />
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? "Vérification des deux clés…" : "Réinitialiser le mot de passe administrateur et révoquer les sessions"}
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={() => { setChallenge(null); setSignature1(''); setSignature2(''); setPassword(''); setConfirmation(''); setMessage(''); }}
              >
                {"Abandonner la vérification"}
              </button>
            </form>
          )}
        </>
      )}

      <hr className="auth-divider" />
      <p className="field-hint" style={{ textAlign: 'center' }}>
        {"Chaque récupération émise, refusée ou terminée est consignée dans le journal d’audit de sécurité non modifiable."}
      </p>
    </AuthShell>
  );
}
