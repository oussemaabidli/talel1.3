import { frenchApiMessage } from '../../shared/frenchMessages.ts';
import { useEffect, useState, type FormEvent } from 'react';
import { workspaceForRoles } from './workspace-routing.mjs';
import { getAuthActionAvailability, type AuthCapabilities, type AuthCapabilityStatus } from './availability';
import { pendingVerificationMessage } from './verification-flow';
import { AuthShell } from './components/AuthShell';
import { CodeExpiryTimer, OtpCodeInput, PasswordInput } from './components/AuthFields';
import { TunisiaPhoneField } from './components/TunisiaPhoneField';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CarIcon,
  CheckIcon,
  InfoIcon,
  MailCheckIcon,
  StoreIcon,
} from './components/Icons';

const apiBase = new URL(import.meta.env.VITE_API_BASE_URL || '/api/v1', window.location.origin).toString().replace(/\/$/, '');
const initialParams = new URLSearchParams(window.location.search);
const accountActionNotice = initialParams.get('notice') === 'password-changed'
  ? 'Mot de passe modifié. Connectez-vous avec votre nouveau mot de passe.'
  : initialParams.get('notice') === 'account-closed'
    ? 'Votre compte Talel a été fermé.'
    : '';
const requestedContinue = initialParams.get('continue') ?? '';
function safeContinue(value: string): string {
  try {
    const url = new URL(value);
    const base = new URL(apiBase);
    return url.origin === base.origin && url.pathname === `${base.pathname}/sso/authorize` ? url.toString() : '';
  } catch { return ''; }
}
const continueTo = safeContinue(requestedContinue);
const initialMode = initialParams.get('mode') === 'register' ? 'register' : 'login';
const initialRole = initialParams.get('role') === 'SELLER' ? 'SELLER' : 'CLIENT';
const initialHasExplicitRole = initialParams.has('role');
const REMEMBERED_IDENTIFIER_KEY = 'talel.auth.rememberedIdentifier';

function readRememberedIdentifier(): string {
  try {
    return window.localStorage.getItem(REMEMBERED_IDENTIFIER_KEY) ?? '';
  } catch {
    return '';
  }
}

async function api(path: string, body?: unknown, method = 'POST') {
  const response = await fetch(`${apiBase}${path}`, { method, credentials: 'include', ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(frenchApiMessage(result?.error?.message, 'Impossible de terminer la demande.'));
  return result.data && typeof result.data.message === 'string' ? { ...result.data, message: frenchApiMessage(result.data.message) } : result.data;
}

export function AuthPage() {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [role, setRole] = useState<'CLIENT' | 'SELLER'>(initialRole);
  const [registerStage, setRegisterStage] = useState<'select-role' | 'form'>(
    initialMode === 'register' && initialHasExplicitRole ? 'form' : 'select-role',
  );
  const [step, setStep] = useState<'credentials' | 'registered' | 'email-verified' | 'forgot' | 'reset' | 'reset-done'>('credentials');
  const [message, setMessage] = useState(accountActionNotice);
  const [busy, setBusy] = useState(false);
  const [emailChallengeId, setEmailChallengeId] = useState('');
  const [emailDeliveryAvailable, setEmailDeliveryAvailable] = useState(false);
  const [capabilities, setCapabilities] = useState<AuthCapabilities | null>(null);
  const [capabilityStatus, setCapabilityStatus] = useState<AuthCapabilityStatus>('loading');
  const [loginIdentifier, setLoginIdentifier] = useState(() => readRememberedIdentifier());
  const [rememberMe, setRememberMe] = useState(() => Boolean(readRememberedIdentifier()));
  const [verificationTarget, setVerificationTarget] = useState('');
  const [otpResetCounter, setOtpResetCounter] = useState(0);

  const credentialAvailability = getAuthActionAvailability(mode === 'login' ? 'login' : 'registration', capabilityStatus, capabilities);
  const recoveryAvailability = getAuthActionAvailability('password-recovery', capabilityStatus, capabilities);

  useEffect(() => {
    let active = true;
    void api('/central/capabilities', undefined, 'GET').then((data) => {
      if (active && typeof data?.emailConfigured === 'boolean') {
        setCapabilities({ emailConfigured: data.emailConfigured });
        setCapabilityStatus('ready');
      } else if (active) {
        setCapabilityStatus('unavailable');
      }
    }).catch(() => { if (active) setCapabilityStatus('unavailable'); });
    return () => { active = false; };
  }, []);

  const emailToken = new URLSearchParams(window.location.search).get('token');
  useEffect(() => {
    if (!emailToken || window.location.pathname === '/reset-password') return;
    const path = window.location.pathname;
    const endpoint = path === '/verify-contact' ? '/central/contact-change/verify-email' : '/central/verify-email';
    void api(endpoint, { token: emailToken }).then((data) => {
      window.history.replaceState({}, '', '/');
      setStep('email-verified');
      setMessage(data?.message ?? (endpoint.includes('contact-change') ? "Votre nouvelle adresse e-mail est vérifiée et active." : "Votre adresse e-mail est vérifiée."));
    }).catch((error: unknown) => setMessage(error instanceof Error ? error.message : "La vérification de l’adresse e-mail a échoué."));
  }, [emailToken]);

  useEffect(() => { if (window.location.pathname === '/reset-password' && emailToken) setStep('reset'); }, [emailToken]);
  useEffect(() => {
    if (window.location.pathname !== '/' || emailToken) return;
    void api('/central/session', undefined, 'GET').then((data) => {
      if (!data?.authenticated) return;
      const destination = continueTo || workspaceForRoles(data.roles);
      if (destination) { window.location.replace(destination); return; }
      setMessage("Ce compte ne possède pas un rôle reconnu unique. Contactez l’assistance Talel.");
    }).catch(() => undefined);
  }, []);

  function openLogin() {
    setStep('credentials');
    setMode('login');
    setMessage('');
  }

  function openRegister() {
    setStep('credentials');
    setMode('register');
    setRegisterStage('select-role');
    setMessage('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!credentialAvailability.available) { setMessage(credentialAvailability.message); return; }
    const form = new FormData(event.currentTarget);
    if (mode === 'register') {
      const passwordValue = String(form.get('password') ?? '');
      const confirmValue = String(form.get('confirmPassword') ?? '');
      if (passwordValue !== confirmValue) {
        setMessage("Les mots de passe ne correspondent pas.");
        return;
      }
    }
    setBusy(true); setMessage('');
    try {
      if (mode === 'register') {
        const submittedEmail = String(form.get('email') ?? '').trim();
        const data = await api('/central/register', { role, email: form.get('email'), phone: form.get('phone'), password: form.get('password'), name: form.get('name'), ...(role === 'SELLER' ? { shopName: form.get('shopName'), businessPhone: form.get('businessPhone'), businessEmail: form.get('businessEmail'), address: form.get('address'), city: form.get('city') } : {}) });
        setVerificationTarget(submittedEmail);
        setEmailChallengeId(String(data.emailChallengeId ?? ''));
        setEmailDeliveryAvailable(data.emailVerificationAvailable === true);
        setOtpResetCounter((count) => count + 1);
        setStep('registered');
        setMessage(data?.message ?? (data.emailVerificationAvailable === true
          ? "Votre compte a été créé. Saisissez le code reçu par e-mail pour l’activer."
          : "Votre compte a été créé mais reste inactif. L’envoi d’e-mails n’est pas encore configuré, aucun code de vérification ne peut être envoyé."));
      } else {
        const identifierValue = String(form.get('identifier') ?? '').trim();
        try {
          if (rememberMe && identifierValue) window.localStorage.setItem(REMEMBERED_IDENTIFIER_KEY, identifierValue);
          else window.localStorage.removeItem(REMEMBERED_IDENTIFIER_KEY);
        } catch {
          // Ignore storage unavailability in restricted browser contexts.
        }
        const data = await api('/central/login', { identifier: form.get('identifier'), password: form.get('password') });
        if (data.status === 'PENDING_VERIFICATION') {
          setVerificationTarget(identifierValue.includes('@') ? identifierValue : '');
          setEmailChallengeId(String(data.emailChallengeId ?? ''));
          setEmailDeliveryAvailable(data.emailVerificationAvailable === true);
          setOtpResetCounter((count) => count + 1);
          setStep('registered');
          setMessage(pendingVerificationMessage(data.emailVerificationAvailable === true));
          return;
        }
        if (data.authenticated !== true) throw new Error("Impossible de terminer la connexion. Réessayez.");
        if (continueTo) window.location.assign(continueTo);
        else {
          const destination = workspaceForRoles(data?.roles);
          if (!destination) throw new Error("Votre compte ne possède pas un rôle reconnu unique. Contactez l’assistance Talel.");
          window.location.assign(destination);
        }
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : "Impossible de terminer la demande."); }
    finally { setBusy(false); }
  }

  async function verifyEmailCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage('');
    const form = new FormData(event.currentTarget);
    try {
      await api('/central/verify-email', { challengeId: emailChallengeId, code: form.get('code') });
      setOtpResetCounter((count) => count + 1);
      setStep('email-verified');
      setMessage("Votre adresse e-mail est vérifiée.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "La vérification de l’adresse e-mail a échoué."); }
    finally { setBusy(false); }
  }

  async function refreshEmailDelivery() {
    setBusy(true); setMessage('');
    try {
      const data = await api('/central/capabilities', undefined, 'GET');
      const available = data?.emailConfigured === true;
      setCapabilities({ emailConfigured: available });
      setCapabilityStatus('ready');
      setEmailDeliveryAvailable(available);
      setMessage(available
        ? "L’envoi d’e-mails est disponible. Demandez un nouveau code ci-dessous."
        : "L’envoi d’e-mails n’est pas encore disponible. Votre compte reste en attente. Réessayez une fois le service configuré.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Impossible de vérifier l’état du service d’envoi d’e-mails."); }
    finally { setBusy(false); }
  }

  async function resendVerification(challengeOverride?: string) {
    const id = challengeOverride || emailChallengeId;
    if (!id) { setMessage("Impossible de renvoyer le code pour cette demande. Revenez à la connexion et réessayez."); return; }
    setBusy(true); setMessage('');
    try {
      await api(`/central/challenges/${encodeURIComponent(id)}/resend`, {});
      setOtpResetCounter((count) => count + 1);
      setMessage("Si cette demande de vérification est toujours valide, un nouveau code a été demandé.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Impossible de demander un nouveau message de vérification."); }
    finally { setBusy(false); }
  }

  async function submitRecovery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === 'forgot' && !recoveryAvailability.available) { setMessage(recoveryAvailability.message); return; }
    setBusy(true); setMessage('');
    const form = new FormData(event.currentTarget);
    try {
      if (step === 'forgot') {
        const data = await api('/central/password/forgot', { email: form.get('email') });
        setMessage(data.message);
      } else {
        await api('/central/password/reset', { token: emailToken, password: form.get('password') });
        window.history.replaceState({}, '', '/'); setStep('reset-done'); setMessage("Mot de passe mis à jour. Reconnectez-vous avec votre nouveau mot de passe.");
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : "Impossible de terminer la demande."); }
    finally { setBusy(false); }
  }

  const noticeText = step === 'credentials' ? (credentialAvailability.message || message) : message;

  return (
    <AuthShell onBrandClick={openLogin}>
      {/* SIGN IN (Image 1) */}
      {step === 'credentials' && mode === 'login' && (
        <div className="auth-card-content">
          <h2 className="auth-card-title">{"Bon retour."}</h2>
          <p className="auth-card-subtitle">{"Connectez-vous pour accéder à votre espace Talel."}</p>

          <form className="auth-form" onSubmit={submit}>
          <TunisiaPhoneField
            id="login-identifier"
            name="identifier"
            label={"Adresse e-mail ou téléphone"}
            mode="identifier"
            required
            initialValue={loginIdentifier}
            onValueChange={setLoginIdentifier}
            placeholder={"nom@entreprise.tn ou 20 000 000"}
          />

            <PasswordInput
              label={"Mot de passe"}
              name="password"
              autoComplete="current-password"
              minLength={12}
              maxLength={128}
              required
              placeholder={"Saisissez votre mot de passe"}
            />

            <div className="auth-meta-row">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  className="checkbox-input"
                  checked={rememberMe}
                  onChange={(event) => setRememberMe(event.target.checked)}
                />
                <span>{"Se souvenir de moi"}</span>
              </label>
              <button
                type="button"
                className="btn-link"
                onClick={() => { setStep('forgot'); setMessage(''); }}
              >
                {"Mot de passe oublié ?"}
              </button>
            </div>

            {noticeText && <p className="status-banner" role="status">{noticeText}</p>}

            <button
              type="submit"
              className="btn-primary"
              disabled={busy || !credentialAvailability.available}
            >
              {busy ? "Veuillez patienter…" : "Se connecter"}
            </button>
          </form>

          <hr className="auth-divider" />

          <div className="auth-switch-prompt">
            <span>{"Nouveau sur Talel ?"}</span>
            <button type="button" className="btn-link" onClick={openRegister}>
              {"Créer un compte"}
            </button>
          </div>

        </div>
      )}

      {/* REGISTER STEP 1: ACCOUNT TYPE SELECTOR (Image 5) */}
      {step === 'credentials' && mode === 'register' && registerStage === 'select-role' && (
        <>
          <h2 className="auth-card-title">{"Comment souhaitez-vous rejoindre Talel ?"}</h2>
          <p className="auth-card-subtitle">{"Sélectionnez votre type de compte pour commencer."}</p>

          <div className="role-cards" role="radiogroup" aria-label={"Type de compte"}>
            <button
              type="button"
              role="radio"
              aria-checked={role === 'CLIENT'}
              className={`role-card${role === 'CLIENT' ? ' selected' : ''}`}
              onClick={() => { setRole('CLIENT'); setMessage(''); }}
            >
              <span className="role-card-icon" aria-hidden="true">
                <CarIcon width={20} height={20} />
              </span>
              <span className="role-card-text">
                <span className="role-card-title">{"Je recherche des pièces."}</span>
                <span className="role-card-desc">{"Trouvez des pièces automobiles auprès de professionnels de confiance."}</span>
              </span>
              <span className="role-card-radio" aria-hidden="true">
                {role === 'CLIENT' && <CheckIcon width={12} height={12} />}
              </span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={role === 'SELLER'}
              className={`role-card${role === 'SELLER' ? ' selected' : ''}`}
              onClick={() => { setRole('SELLER'); setMessage(''); }}
            >
              <span className="role-card-icon" aria-hidden="true">
                <StoreIcon width={20} height={20} />
              </span>
              <span className="role-card-text">
                <span className="role-card-title">{"Je suis une entreprise."}</span>
                <span className="role-card-desc">{"Inscrivez votre entreprise automobile et échangez avec les clients qui recherchent vos produits et services."}</span>
              </span>
              <span className="role-card-radio" aria-hidden="true">
                {role === 'SELLER' && <CheckIcon width={12} height={12} />}
              </span>
            </button>
          </div>

          <button
            type="button"
            className="btn-primary"
            onClick={() => { setRegisterStage('form'); setMessage(''); }}
          >
            <span>{"Continuer"}</span>
            <ArrowRightIcon width={16} height={16} aria-hidden="true" />
          </button>

          <hr className="auth-divider" />

          <div className="auth-switch-prompt">
            <span>{"Déjà inscrit ?"}</span>
            <button type="button" className="btn-link" onClick={openLogin}>
              {"Se connecter"}
            </button>
          </div>
        </>
      )}

      {/* REGISTER STEP 2: ACCOUNT DETAILS FORM (Image 4) */}
      {step === 'credentials' && mode === 'register' && registerStage === 'form' && (
        <>
          <h2 className="auth-card-title">{"Créez votre compte."}</h2>
          <p className="auth-card-subtitle">{"Rejoignez Talel pour trouver plus facilement vos pièces automobiles."}</p>

          <div className="register-role-pill">
            <span>{"Type de compte :"} <strong>{role === 'SELLER' ? "Professionnel de l’automobile (vendeur)" : "Acheteur (client)"}</strong></span>
            <button
              type="button"
              className="btn-link"
              onClick={() => { setRegisterStage('select-role'); setMessage(''); }}
            >
              {"Modifier"}
            </button>
          </div>

          <form className="auth-form" onSubmit={submit}>
            <div className="field-group">
              <label htmlFor="reg-name" className="field-label">{"Nom complet"}</label>
              <input id="reg-name" name="name" autoComplete="name" required placeholder={"p. ex. Amine Ben Ali"} className="field-input" />
            </div>

            {role === 'SELLER' && (
              <>
                <div className="field-group">
                  <label htmlFor="reg-shop" className="field-label">{"Raison sociale"}</label>
                  <input id="reg-shop" name="shopName" required placeholder={"p. ex. Auto Pièces Tunis"} className="field-input" />
                </div>
                <div className="field-grid-2">
                  <TunisiaPhoneField id="reg-bphone" name="businessPhone" label={"Téléphone professionnel"} placeholder="71 000 000" />
                  <div className="field-group">
                    <label htmlFor="reg-bemail" className="field-label">{"E-mail professionnel"}</label>
                    <input id="reg-bemail" name="businessEmail" type="email" placeholder="contact@company.tn" className="field-input" />
                  </div>
                </div>
                <div className="field-grid-2">
                  <div className="field-group">
                    <label htmlFor="reg-city" className="field-label">{"Ville"}</label>
                    <input id="reg-city" name="city" placeholder="Tunis" className="field-input" />
                  </div>
                  <div className="field-group">
                    <label htmlFor="reg-address" className="field-label">{"Adresse"}</label>
                    <input id="reg-address" name="address" placeholder={"Rue et numéro"} className="field-input" />
                  </div>
                </div>
              </>
            )}

            <div className="field-group">
              <label htmlFor="reg-email" className="field-label">{"Adresse e-mail"}</label>
              <input id="reg-email" name="email" type="email" autoComplete="email" required placeholder="amine@example.tn" className="field-input" />
            </div>

            <TunisiaPhoneField
              id="reg-phone"
              name="phone"
              label={"Numéro de téléphone"}
              required
              placeholder="20 123 456"
            />

            <PasswordInput
              label={"Mot de passe"}
              name="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
              placeholder={"Créez un mot de passe robuste (12 caractères ou plus)"}
            />

            <PasswordInput
              label={"Confirmer le mot de passe"}
              name="confirmPassword"
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
              placeholder={"Saisissez à nouveau votre mot de passe"}
            />

            {noticeText && <p className="status-banner" role="status">{noticeText}</p>}

            <button
              type="submit"
              className="btn-primary"
              disabled={busy || !credentialAvailability.available}
            >
              {busy ? "Création du compte…" : "Créer un compte"}
            </button>
          </form>

          <p className="field-hint" style={{ marginTop: 12 }}>
            {"Les comptes administrateurs sont créés séparément et ne peuvent pas être inscrits ici."}
          </p>

          <hr className="auth-divider" />

          <div className="auth-switch-prompt">
            <span>{"Déjà inscrit ?"}</span>
            <button type="button" className="btn-link" onClick={openLogin}>
              {"Se connecter"}
            </button>
          </div>
        </>
      )}

      {/* FORGOT PASSWORD (Image 3) */}
      {step === 'forgot' && (
        <>
          <h2 className="auth-card-title">{"Réinitialisez votre mot de passe."}</h2>
          <p className="auth-card-subtitle">{"Saisissez votre adresse e-mail pour recevoir les instructions de réinitialisation."}</p>

          <div className="info-callout">
            <InfoIcon width={18} height={18} className="info-callout-icon" aria-hidden="true" />
            <span>
              {recoveryAvailability.available
                ? "Si un compte éligible existe, un lien temporaire sera envoyé à votre adresse e-mail."
                : recoveryAvailability.message}
            </span>
          </div>

          <form className="auth-form" onSubmit={submitRecovery}>
            <div className="field-group">
              <label htmlFor="forgot-email" className="field-label">{"Adresse e-mail"}</label>
              <input
                id="forgot-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                placeholder={"p. ex. mecanicien@garage.tn"}
                className="field-input"
              />
            </div>

            {message && <p className="status-banner" role="status">{message}</p>}

            <button type="submit" className="btn-primary" disabled={busy || !recoveryAvailability.available}>
              <span>{busy ? "Veuillez patienter…" : "Envoyer les instructions de réinitialisation"}</span>
              <ArrowRightIcon width={16} height={16} aria-hidden="true" />
            </button>
          </form>

          <hr className="auth-divider" />

          <div className="auth-switch-prompt">
            <button type="button" className="btn-link" onClick={openLogin}>
              <ArrowLeftIcon width={14} height={14} aria-hidden="true" />
              <span>{"Retour à la connexion"}</span>
            </button>
          </div>
        </>
      )}

      {/* RESET PASSWORD (FROM EMAIL LINK) */}
      {step === 'reset' && (
        <>
          <h2 className="auth-card-title">{"Choisissez un nouveau mot de passe."}</h2>
          <p className="auth-card-subtitle">{"Créez un mot de passe d’au moins 12 caractères pour votre compte Talel."}</p>

          <form className="auth-form" onSubmit={submitRecovery}>
            <PasswordInput
              label={"Nouveau mot de passe"}
              name="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
              placeholder={"12 caractères minimum"}
            />
            {message && <p className="status-banner" role="status">{message}</p>}
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? "Mise à jour…" : "Modifier le mot de passe"}
            </button>
          </form>
        </>
      )}

      {step === 'reset-done' && (
        <>
          <div className="auth-card-icon-badge" aria-hidden="true">
            <CheckIcon width={20} height={20} />
          </div>
          <h2 className="auth-card-title">{"Mot de passe mis à jour"}</h2>
          <p className="auth-card-subtitle">{"Votre mot de passe a été modifié. Connectez-vous avec vos nouveaux identifiants."}</p>
          {message && <p className="status-banner" role="status" style={{ marginBottom: 18 }}>{message}</p>}
          <button type="button" className="btn-primary" onClick={openLogin}>
            {"Se connecter"}
          </button>
        </>
      )}

      {/* EMAIL VERIFICATION OTP (Images 2 & 6) */}
      {step === 'registered' && (
        <>
          <div className="auth-card-icon-badge" aria-hidden="true">
            <MailCheckIcon width={20} height={20} />
          </div>
          <h2 className="auth-card-title">{"Vérifiez votre compte"}</h2>
          <p className="auth-card-subtitle">
            {verificationTarget
              ? <>{"Saisissez le code à 6 chiffres envoyé à"} <strong>{verificationTarget}</strong>.</>
              : "La vérification de votre adresse e-mail est nécessaire pour activer votre compte."}
          </p>

          {message && <p className="status-banner" role="status" style={{ marginBottom: 16 }}>{message}</p>}

          {emailDeliveryAvailable ? (
            <form className="auth-form" onSubmit={verifyEmailCode}>
              <OtpCodeInput name="code" label={"Code de vérification"} resetSignal={otpResetCounter} />

              <div className="otp-meta-row">
                <CodeExpiryTimer resetKey={`email-${emailChallengeId}-${otpResetCounter}`} />
                {emailChallengeId && (
                  <button
                    type="button"
                    className="btn-link"
                    disabled={busy}
                    onClick={() => void resendVerification()}
                  >
                    {busy ? "Envoi…" : "Renvoyer le code"}
                  </button>
                )}
              </div>

              <button type="submit" className="btn-primary" disabled={busy}>
                <span>{busy ? "Vérification…" : "Vérifier et continuer"}</span>
                <ArrowRightIcon width={16} height={16} aria-hidden="true" />
              </button>
            </form>
          ) : (
            <div className="auth-form">
              <p className="field-hint">
                <strong>{"Étape 2 sur 2 :"}</strong> {"L’envoi d’e-mails n’est pas encore disponible. Vérifiez la configuration ou reconnectez-vous plus tard."}
              </p>
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => void refreshEmailDelivery()}>
                {"Vérifier à nouveau l’envoi d’e-mails"}
              </button>
            </div>
          )}

          <hr className="auth-divider" />

          <div className="auth-switch-prompt">
            <button type="button" className="btn-link muted" onClick={openLogin}>
              <ArrowLeftIcon width={14} height={14} aria-hidden="true" />
              <span>{"Retour à la connexion"}</span>
            </button>
          </div>
        </>
      )}

      {/* EMAIL VERIFIED */}
      {step === 'email-verified' && (
        <>
          <div className="auth-card-icon-badge" aria-hidden="true">
            <MailCheckIcon width={20} height={20} />
          </div>
          <h2 className="auth-card-title">{"Adresse e-mail vérifiée"}</h2>
          <p className="auth-card-subtitle">{"Votre adresse e-mail est vérifiée et votre compte est actif."}</p>

          {message && <p className="status-banner" role="status" style={{ marginBottom: 16 }}>{message}</p>}

          <button type="button" className="btn-primary" onClick={openLogin}>
            {"Se connecter"}
          </button>
        </>
      )}

    </AuthShell>
  );
}
