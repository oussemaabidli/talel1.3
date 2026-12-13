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
  MailIcon,
  PhoneIcon,
  StoreIcon,
} from './components/Icons';

const apiBase = new URL(import.meta.env.VITE_API_BASE_URL || '/api/v1', window.location.origin).toString().replace(/\/$/, '');
const initialParams = new URLSearchParams(window.location.search);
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
  if (!response.ok) throw new Error(result?.error?.message ?? 'The request could not be completed.');
  return result.data;
}

export function AuthPage() {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [role, setRole] = useState<'CLIENT' | 'SELLER'>(initialRole);
  const [registerStage, setRegisterStage] = useState<'select-role' | 'form'>(
    initialMode === 'register' && initialHasExplicitRole ? 'form' : 'select-role',
  );
  const [step, setStep] = useState<'credentials' | 'registered' | 'email-verified' | 'forgot' | 'reset' | 'reset-done' | 'appeal-start' | 'appeal-verify' | 'appeal-done' | 'security' | 'password-stepup' | 'password-confirm' | 'closure-stepup' | 'closure-confirm' | 'contact-stepup' | 'contact-confirm' | 'contact-verify-email' | 'contact-verify-phone' | 'account-phone-verify' | 'recovery-start' | 'recovery-done' | 'recovery-phone'>('credentials');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [challengeId, setChallengeId] = useState('');
  const [phoneChallengeId, setPhoneChallengeId] = useState('');
  const [emailChallengeId, setEmailChallengeId] = useState('');
  const [phoneVerificationAvailable, setPhoneVerificationAvailable] = useState(false);
  const [emailDeliveryAvailable, setEmailDeliveryAvailable] = useState(false);
  const [accountPhoneVerified, setAccountPhoneVerified] = useState(false);
  const [phoneSetupStage, setPhoneSetupStage] = useState(false);
  const [otpRequired, setOtpRequired] = useState(false);
  const [securitySessions, setSecuritySessions] = useState<Array<{ id: string; createdAt: string; lastActivityAt: string; current: boolean; revokedAt: string | null; device: { label: string | null } | null; appSessions: Array<{ id: string; application: string | null; lastActivityAt: string; revokedAt: string | null }> }>>([]);
  const [securityBusy, setSecurityBusy] = useState(false);
  const [contactTarget, setContactTarget] = useState<{ email?: string; phone?: string }>({});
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
      if (active && typeof data?.smsConfigured === 'boolean' && typeof data?.emailConfigured === 'boolean') {
        setCapabilities({ smsConfigured: data.smsConfigured, emailConfigured: data.emailConfigured });
        setCapabilityStatus('ready');
      } else if (active) {
        setCapabilityStatus('unavailable');
      }
    }).catch(() => { if (active) setCapabilityStatus('unavailable'); });
    return () => { active = false; };
  }, []);

  const emailToken = new URLSearchParams(window.location.search).get('token');
  useEffect(() => {
    if (!emailToken || ['/reset-password', '/recover-phone'].includes(window.location.pathname)) return;
    const path = window.location.pathname;
    const endpoint = path === '/verify-contact' ? '/central/contact-change/verify-email' : path === '/verify-recovery' ? '/central/recovery/lost-phone/verify-email' : '/central/verify-email';
    void api(endpoint, { token: emailToken }).then((data) => {
      window.history.replaceState({}, '', '/');
      if (endpoint === '/central/verify-email') {
        setPhoneSetupStage(true);
        setPhoneChallengeId(String(data.phoneChallengeId ?? ''));
        setPhoneVerificationAvailable(data.phoneVerificationAvailable === true && Boolean(data.phoneChallengeId));
      }
      setStep(path === '/verify-recovery' ? 'recovery-done' : 'email-verified');
      setMessage(data?.message ?? (endpoint.includes('contact-change') ? 'Your new email is verified and active.' : 'Your email is verified.'));
    }).catch((error: unknown) => setMessage(error instanceof Error ? error.message : 'Email verification failed.'));
  }, [emailToken]);

  useEffect(() => { if (window.location.pathname === '/reset-password' && emailToken) setStep('reset'); }, [emailToken]);
  useEffect(() => { if (window.location.pathname === '/recover-phone' && emailToken) setStep('recovery-phone'); }, [emailToken]);
  useEffect(() => {
    if (window.location.pathname !== '/' || emailToken) return;
    void api('/central/session', undefined, 'GET').then((data) => {
      if (!data?.authenticated) return;
      setAccountPhoneVerified(data.phoneVerified === true);
      if (continueTo) { window.location.replace(continueTo); return; }
      setOtpRequired(true); setStep('security'); setMessage('Your central session is active. Manage sessions and sensitive account actions here.');
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (step !== 'security') return;
    let active = true;
    void api('/sessions', undefined, 'GET').then((data) => { if (active) setSecuritySessions(data); }).catch((error: unknown) => { if (active) setMessage(error instanceof Error ? error.message : 'Sessions could not be loaded.'); });
    return () => { active = false; };
  }, [step]);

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
        setMessage('The passwords do not match.');
        return;
      }
    }
    setBusy(true); setMessage('');
    try {
      if (mode === 'register') {
        const submittedEmail = String(form.get('email') ?? '').trim();
        const data = await api('/central/register', { role, email: form.get('email'), phone: form.get('phone'), password: form.get('password'), name: form.get('name'), ...(role === 'SELLER' ? { shopName: form.get('shopName'), businessPhone: form.get('businessPhone'), businessEmail: form.get('businessEmail'), address: form.get('address'), city: form.get('city') } : {}) });
        setVerificationTarget(submittedEmail);
        setPhoneChallengeId(String(data.phoneChallengeId ?? ''));
        setEmailChallengeId(String(data.emailChallengeId ?? ''));
        setPhoneVerificationAvailable(false);
        setEmailDeliveryAvailable(data.emailVerificationAvailable === true);
        setOtpResetCounter((count) => count + 1);
        setStep('registered');
        setMessage(data?.message ?? (data.emailVerificationAvailable === true
          ? 'Your account was created. Enter the email code to activate it; phone verification comes afterward and is optional.'
          : 'Your account was created but remains inactive. Email delivery is not configured yet, so a verification code cannot be sent.'));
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
          setVerificationTarget(identifierValue);
          setPhoneChallengeId(String(data.phoneChallengeId ?? ''));
          setEmailChallengeId(String(data.emailChallengeId ?? ''));
          const phoneAvailable = data.phoneVerificationAvailable === true && Boolean(data.phoneChallengeId);
          const emailRequired = data.emailVerificationRequired !== false;
          setPhoneVerificationAvailable(phoneAvailable);
          setEmailDeliveryAvailable(data.emailVerificationAvailable === true);
          setOtpResetCounter((count) => count + 1);
          setStep('registered');
          setMessage(data.emailVerificationAvailable === true
            ? pendingVerificationMessage(phoneAvailable, emailRequired)
            : 'Your account is awaiting email activation. Email delivery is not configured yet; check again after it is set up.');
          return;
        }
        if (data.authenticated !== true) throw new Error('Sign-in could not be completed. Please try again.');
        if (continueTo) window.location.assign(continueTo);
        else {
          const destination = workspaceForRoles(data?.roles);
          if (!destination) throw new Error('Your account does not have exactly one recognized workspace role. Contact Talel support.');
          window.location.assign(destination);
        }
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'The request could not be completed.'); }
    finally { setBusy(false); }
  }

  async function verifyPhone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage('');
    const form = new FormData(event.currentTarget);
    try {
      await api('/central/verify-phone', { challengeId: phoneChallengeId, code: form.get('code') });
      setPhoneVerificationAvailable(false);
      setAccountPhoneVerified(true);
      setMessage('Your phone is verified. You can now sign in.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Phone verification failed.'); }
    finally { setBusy(false); }
  }

  async function verifyEmailCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage('');
    const form = new FormData(event.currentTarget);
    try {
      const data = await api('/central/verify-email', { challengeId: emailChallengeId, code: form.get('code') });
      setPhoneSetupStage(true);
      setPhoneChallengeId(String(data.phoneChallengeId ?? ''));
      setPhoneVerificationAvailable(data.phoneVerificationAvailable === true && Boolean(data.phoneChallengeId));
      setOtpResetCounter((count) => count + 1);
      setStep('email-verified');
      setMessage('Your email is verified.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Email verification failed.'); }
    finally { setBusy(false); }
  }

  function skipOptionalPhoneVerification() {
    setPhoneVerificationAvailable(false);
    setStep('credentials');
    setMode('login');
    setPhoneSetupStage(false);
    setMessage(accountPhoneVerified
      ? 'Your phone is verified. Sign in with your email and password.'
      : 'Phone verification skipped. Your account is active, and your phone remains unverified. Sign in with your email and password.');
  }

  async function refreshEmailDelivery() {
    setBusy(true); setMessage('');
    try {
      const data = await api('/central/capabilities', undefined, 'GET');
      const available = data?.emailConfigured === true;
      setCapabilities({ smsConfigured: data?.smsConfigured === true, emailConfigured: available });
      setCapabilityStatus('ready');
      setEmailDeliveryAvailable(available);
      setMessage(available
        ? 'Email delivery is ready. Request a new verification code below.'
        : 'Email delivery is not ready yet. Your account remains pending; try again after email service is configured.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Email delivery status could not be checked.'); }
    finally { setBusy(false); }
  }

  async function requestAccountPhoneVerification() {
    setBusy(true); setMessage('');
    try {
      const data = await api('/central/phone-verification/request', {});
      if (data.verified) { setAccountPhoneVerified(true); setMessage('Your phone is already verified.'); return; }
      setPhoneChallengeId(String(data.challengeId ?? ''));
      setOtpResetCounter((count) => count + 1);
      setStep('account-phone-verify');
      setMessage('A verification code was requested for your phone.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Phone verification could not be started.'); }
    finally { setBusy(false); }
  }

  async function verifyAccountPhone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage('');
    const form = new FormData(event.currentTarget);
    try {
      await api('/central/verify-phone', { challengeId: phoneChallengeId, code: form.get('code') });
      setAccountPhoneVerified(true); setStep('security'); setMessage('Your phone is verified.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Phone verification failed.'); }
    finally { setBusy(false); }
  }

  async function resendVerification(channel: 'sms' | 'email', challengeOverride?: string) {
    const id = challengeOverride || (channel === 'sms' ? phoneChallengeId : emailChallengeId);
    if (!id) { setMessage('Verification cannot be resent for this request. Return to sign in and try again.'); return; }
    setBusy(true); setMessage('');
    try {
      await api(`/central/challenges/${encodeURIComponent(id)}/resend`, {});
      setOtpResetCounter((count) => count + 1);
      setMessage(channel === 'sms'
        ? 'If this phone verification request is still valid, a new SMS code has been requested.'
        : 'If this email verification request is still valid, a new email code has been requested.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'A new verification message could not be requested.'); }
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
        window.history.replaceState({}, '', '/'); setStep('reset-done'); setMessage('Password updated. Sign in again with your new password.');
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'The request could not be completed.'); }
    finally { setBusy(false); }
  }

  async function submitAppeal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage('');
    const form = new FormData(event.currentTarget);
    try {
      if (step === 'appeal-start') {
        const data = await api('/central/appeals/request', { identifier: form.get('identifier'), password: form.get('password') });
        setChallengeId(data.challengeId); setOtpResetCounter((count) => count + 1); setStep('appeal-verify');
        setMessage('If the credentials match an eligible restricted account, an SMS verification code will be sent.');
      } else {
        await api('/central/appeals', { challengeId, code: form.get('code'), reason: form.get('reason') });
        setStep('appeal-done'); setMessage('Your appeal was submitted for Host review. Access is not restored automatically.');
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'The appeal could not be submitted.'); }
    finally { setBusy(false); }
  }

  async function refreshSecuritySessions() { setSecurityBusy(true); try { setSecuritySessions(await api('/sessions', undefined, 'GET')); } catch (error) { setMessage(error instanceof Error ? error.message : 'Sessions could not be loaded.'); } finally { setSecurityBusy(false); } }
  async function revokeSession(id: string) { setSecurityBusy(true); setMessage(''); try { await api(`/sessions/${encodeURIComponent(id)}`, undefined, 'DELETE'); await refreshSecuritySessions(); } catch (error) { setMessage(error instanceof Error ? error.message : 'The session could not be revoked.'); setSecurityBusy(false); } }
  async function revokeOtherSessions() { setSecurityBusy(true); setMessage(''); try { await api('/sessions/revoke-others'); await refreshSecuritySessions(); } catch (error) { setMessage(error instanceof Error ? error.message : 'Other sessions could not be revoked.'); setSecurityBusy(false); } }
  async function startStepUp(event: FormEvent<HTMLFormElement>, action: 'PASSWORD_CHANGE' | 'ACCOUNT_CLOSURE', next: 'password-confirm' | 'closure-confirm') {
    event.preventDefault(); setBusy(true); setMessage(''); const form = new FormData(event.currentTarget); const password = String(form.get('password') ?? '');
    try { const data = await api('/account/step-up/challenge', { action, password }); setChallengeId(data.challengeId); setOtpResetCounter((count) => count + 1); setMessage('Enter the fresh SMS code to continue.'); setStep(next); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Fresh authentication could not be started.'); }
    finally { setBusy(false); }
  }
  async function finishSensitive(event: FormEvent<HTMLFormElement>, kind: 'password' | 'closure') {
    event.preventDefault(); setBusy(true); setMessage(''); const form = new FormData(event.currentTarget);
    try {
      if (kind === 'password') {
        const data = await api('/account/password/change', { challengeId, code: form.get('code'), currentPassword: form.get('currentPassword'), newPassword: form.get('newPassword') });
        setMessage(data.message); setStep('credentials'); setMode('login');
      } else {
        const data = await api('/account/closure/request', { challengeId, code: form.get('code'), password: form.get('password'), reason: form.get('reason') });
        setMessage(data.status === 'BLOCKED' ? `Closure blocked: ${JSON.stringify(data.blockers)}` : data.status === 'PENDING_HOST_REVIEW' ? 'Seller closure submitted for Host review.' : 'Account closure completed.');
        if (data.status === 'COMPLETED') { setStep('credentials'); setMode('login'); }
        else setStep('security');
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'The sensitive action could not be completed.'); }
    finally { setBusy(false); }
  }
  async function startContactChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage(''); const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '').trim(); const phone = String(form.get('phone') ?? '').trim(); const password = String(form.get('password') ?? '');
    if (Boolean(email) === Boolean(phone)) { setMessage('Enter exactly one new email address or phone number.'); setBusy(false); return; }
    try { const data = await api('/account/step-up/challenge', { action: 'CONTACT_CHANGE', password }); setChallengeId(data.challengeId); setOtpResetCounter((count) => count + 1); setContactTarget(email ? { email } : { phone }); setStep('contact-confirm'); setMessage('Enter the SMS code sent to your current verified phone.'); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Fresh authentication could not be started.'); }
    finally { setBusy(false); }
  }
  async function finishContactChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage(''); const form = new FormData(event.currentTarget);
    try {
      const data = await api('/account/contact-change/request', { challengeId, code: form.get('stepUpCode'), password: form.get('password'), ...contactTarget });
      if (data.channel === 'email') { setChallengeId(data.challengeId); setOtpResetCounter((count) => count + 1); setStep('contact-verify-email'); setMessage('Enter the verification code sent to the new email. The old email remains reserved for 30 days after verification.'); }
      else { setChallengeId(data.challengeId); setOtpResetCounter((count) => count + 1); setStep('contact-verify-phone'); setMessage('Enter the code sent to the new phone.'); }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'The contact change could not be requested.'); }
    finally { setBusy(false); }
  }
  async function finishPhoneChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage(''); const form = new FormData(event.currentTarget);
    try { await api('/central/contact-change/verify-phone', { challengeId, code: form.get('code') }); setStep('security'); setMessage('Phone updated. The old phone remains reserved for 30 days.'); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Phone verification failed.'); }
    finally { setBusy(false); }
  }
  async function finishEmailChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage(''); const form = new FormData(event.currentTarget);
    try { await api('/central/contact-change/verify-email', { challengeId, code: form.get('code') }); setStep('security'); setMessage('Email updated. The old email remains reserved for 30 days.'); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Email verification failed.'); }
    finally { setBusy(false); }
  }
  async function requestLostPhone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage(''); const form = new FormData(event.currentTarget);
    try { const data = await api('/central/recovery/lost-phone/request', { email: form.get('email'), password: form.get('password'), newPhone: form.get('newPhone'), evidenceSummary: form.get('evidenceSummary') }); setStep('recovery-done'); setMessage(data.message); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Recovery could not be requested.'); }
    finally { setBusy(false); }
  }
  async function completeLostPhone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage(''); const form = new FormData(event.currentTarget);
    try { const data = await api('/central/recovery/lost-phone/complete', { token: emailToken, code: form.get('code') }); setStep('credentials'); setMode('login'); setMessage(data.message); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Recovery verification failed.'); }
    finally { setBusy(false); }
  }
  async function globalLogout() {
    setBusy(true);
    try { await api('/sso/logout', {}, 'POST'); setOtpRequired(false); setStep('credentials'); setMode('login'); setMessage('You have signed out of TALEL.'); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Sign-out could not be completed.'); }
    finally { setBusy(false); }
  }

  const noticeText = step === 'credentials' ? (credentialAvailability.message || message) : message;

  return (
    <AuthShell onBrandClick={step !== 'security' ? openLogin : undefined}>
      {/* SIGN IN (Image 1) */}
      {step === 'credentials' && mode === 'login' && (
        <div className="auth-card-content">
          <h2 className="auth-card-title">Welcome back.</h2>
          <p className="auth-card-subtitle">Sign in to continue your Talel experience.</p>

          <form className="auth-form" onSubmit={submit}>
          <TunisiaPhoneField
            id="login-identifier"
            name="identifier"
            label="Email address or phone number"
            mode="identifier"
            required
            initialValue={loginIdentifier}
            onValueChange={setLoginIdentifier}
            placeholder="name@company.tn or 20 000 000"
          />

            <PasswordInput
              label="Password"
              name="password"
              autoComplete="current-password"
              minLength={12}
              maxLength={128}
              required
              placeholder="Enter your password"
            />

            <div className="auth-meta-row">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  className="checkbox-input"
                  checked={rememberMe}
                  onChange={(event) => setRememberMe(event.target.checked)}
                />
                <span>Remember me</span>
              </label>
              <button
                type="button"
                className="btn-link"
                onClick={() => { setStep('forgot'); setMessage(''); }}
              >
                Forgot password?
              </button>
            </div>

            {noticeText && <p className="status-banner" role="status">{noticeText}</p>}

            <button
              type="submit"
              className="btn-primary"
              disabled={busy || !credentialAvailability.available}
            >
              {busy ? 'Please wait…' : 'Sign in'}
            </button>
          </form>

          <hr className="auth-divider" />

          <div className="auth-switch-prompt">
            <span>New to Talel?</span>
            <button type="button" className="btn-link" onClick={openRegister}>
              Create an account
            </button>
          </div>

          <div className="auth-secondary-links">
            <button
              type="button"
              className="btn-link muted"
              onClick={() => { setStep('appeal-start'); setMessage(''); }}
            >
              Appeal a restricted account
            </button>
            <button
              type="button"
              className="btn-link muted"
              onClick={() => { setStep('recovery-start'); setMessage(''); }}
            >
              I lost access to my phone
            </button>
          </div>
        </div>
      )}

      {/* REGISTER STEP 1: ACCOUNT TYPE SELECTOR (Image 5) */}
      {step === 'credentials' && mode === 'register' && registerStage === 'select-role' && (
        <>
          <h2 className="auth-card-title">How would you like to join Talel?</h2>
          <p className="auth-card-subtitle">Select your account type to get started.</p>

          <div className="role-cards" role="radiogroup" aria-label="Account type">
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
                <span className="role-card-title">I&apos;m looking for parts.</span>
                <span className="role-card-desc">Find automotive parts and connect with businesses you can trust.</span>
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
                <span className="role-card-title">I&apos;m a business.</span>
                <span className="role-card-desc">Register your automotive business and connect with customers looking for your products and services.</span>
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
            <span>Continue</span>
            <ArrowRightIcon width={16} height={16} aria-hidden="true" />
          </button>

          <hr className="auth-divider" />

          <div className="auth-switch-prompt">
            <span>Already have an account?</span>
            <button type="button" className="btn-link" onClick={openLogin}>
              Sign in
            </button>
          </div>
        </>
      )}

      {/* REGISTER STEP 2: ACCOUNT DETAILS FORM (Image 4) */}
      {step === 'credentials' && mode === 'register' && registerStage === 'form' && (
        <>
          <h2 className="auth-card-title">Create your account.</h2>
          <p className="auth-card-subtitle">Join Talel and make finding automotive parts easier.</p>

          <div className="register-role-pill">
            <span>Account type: <strong>{role === 'SELLER' ? 'Automotive Business (Seller)' : 'Buyer (Client)'}</strong></span>
            <button
              type="button"
              className="btn-link"
              onClick={() => { setRegisterStage('select-role'); setMessage(''); }}
            >
              Change
            </button>
          </div>

          <form className="auth-form" onSubmit={submit}>
            <div className="field-group">
              <label htmlFor="reg-name" className="field-label">Full name</label>
              <input id="reg-name" name="name" autoComplete="name" required placeholder="e.g. Amine Ben Ali" className="field-input" />
            </div>

            {role === 'SELLER' && (
              <>
                <div className="field-group">
                  <label htmlFor="reg-shop" className="field-label">Business name</label>
                  <input id="reg-shop" name="shopName" required placeholder="e.g. Auto Pièces Tunis" className="field-input" />
                </div>
                <div className="field-grid-2">
                  <TunisiaPhoneField id="reg-bphone" name="businessPhone" label="Business phone" placeholder="71 000 000" />
                  <div className="field-group">
                    <label htmlFor="reg-bemail" className="field-label">Business email</label>
                    <input id="reg-bemail" name="businessEmail" type="email" placeholder="contact@company.tn" className="field-input" />
                  </div>
                </div>
                <div className="field-grid-2">
                  <div className="field-group">
                    <label htmlFor="reg-city" className="field-label">City</label>
                    <input id="reg-city" name="city" placeholder="Tunis" className="field-input" />
                  </div>
                  <div className="field-group">
                    <label htmlFor="reg-address" className="field-label">Address</label>
                    <input id="reg-address" name="address" placeholder="Street & number" className="field-input" />
                  </div>
                </div>
              </>
            )}

            <div className="field-group">
              <label htmlFor="reg-email" className="field-label">Email address</label>
              <input id="reg-email" name="email" type="email" autoComplete="email" required placeholder="amine@example.tn" className="field-input" />
            </div>

            <TunisiaPhoneField
              id="reg-phone"
              name="phone"
              label="Phone number"
              required
              placeholder="20 123 456"
            />

            <PasswordInput
              label="Password"
              name="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
              placeholder="Create a strong password (12+ characters)"
            />

            <PasswordInput
              label="Confirm password"
              name="confirmPassword"
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
              placeholder="Re-enter your password"
            />

            {noticeText && <p className="status-banner" role="status">{noticeText}</p>}

            <button
              type="submit"
              className="btn-primary"
              disabled={busy || !credentialAvailability.available}
            >
              {busy ? 'Creating account…' : 'Create account'}
            </button>
          </form>

          <p className="field-hint" style={{ marginTop: 12 }}>
            Host accounts are provisioned separately and cannot register here.
          </p>

          <hr className="auth-divider" />

          <div className="auth-switch-prompt">
            <span>Already have an account?</span>
            <button type="button" className="btn-link" onClick={openLogin}>
              Sign in
            </button>
          </div>
        </>
      )}

      {/* FORGOT PASSWORD (Image 3) */}
      {step === 'forgot' && (
        <>
          <h2 className="auth-card-title">Reset your password.</h2>
          <p className="auth-card-subtitle">Enter your registered email address to receive password reset instructions.</p>

          <div className="info-callout">
            <InfoIcon width={18} height={18} className="info-callout-icon" aria-hidden="true" />
            <span>
              {recoveryAvailability.available
                ? 'If an eligible account exists, we will send a short-lived reset link to your registered email address.'
                : recoveryAvailability.message}
            </span>
          </div>

          <form className="auth-form" onSubmit={submitRecovery}>
            <div className="field-group">
              <label htmlFor="forgot-email" className="field-label">Email address</label>
              <input
                id="forgot-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                placeholder="e.g. mechanic@garage.tn"
                className="field-input"
              />
            </div>

            {message && <p className="status-banner" role="status">{message}</p>}

            <button type="submit" className="btn-primary" disabled={busy || !recoveryAvailability.available}>
              <span>{busy ? 'Please wait…' : 'Send reset instructions'}</span>
              <ArrowRightIcon width={16} height={16} aria-hidden="true" />
            </button>
          </form>

          <hr className="auth-divider" />

          <div className="auth-switch-prompt">
            <button type="button" className="btn-link" onClick={openLogin}>
              <ArrowLeftIcon width={14} height={14} aria-hidden="true" />
              <span>Back to sign in</span>
            </button>
          </div>
        </>
      )}

      {/* RESET PASSWORD (FROM EMAIL LINK) */}
      {step === 'reset' && (
        <>
          <h2 className="auth-card-title">Choose a new password.</h2>
          <p className="auth-card-subtitle">Create a new password of at least 12 characters for your Talel account.</p>

          <form className="auth-form" onSubmit={submitRecovery}>
            <PasswordInput
              label="New password"
              name="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
              placeholder="Minimum 12 characters"
            />
            {message && <p className="status-banner" role="status">{message}</p>}
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? 'Updating…' : 'Update password'}
            </button>
          </form>
        </>
      )}

      {step === 'reset-done' && (
        <>
          <div className="auth-card-icon-badge" aria-hidden="true">
            <CheckIcon width={20} height={20} />
          </div>
          <h2 className="auth-card-title">Password updated</h2>
          <p className="auth-card-subtitle">Your password has been changed. Sign in with your new credentials.</p>
          {message && <p className="status-banner" role="status" style={{ marginBottom: 18 }}>{message}</p>}
          <button type="button" className="btn-primary" onClick={openLogin}>
            Sign in
          </button>
        </>
      )}

      {/* EMAIL VERIFICATION OTP (Images 2 & 6) */}
      {step === 'registered' && (
        <>
          <div className="auth-card-icon-badge" aria-hidden="true">
            <MailCheckIcon width={20} height={20} />
          </div>
          <h2 className="auth-card-title">Verify your account</h2>
          <p className="auth-card-subtitle">
            {verificationTarget
              ? <>Enter the 6-digit code sent to <strong>{verificationTarget}</strong>.</>
              : 'Email verification is required to activate your account. Phone verification is optional afterward.'}
          </p>

          <div className="channel-tabs" role="tablist" aria-label="Verification step">
            <button type="button" role="tab" aria-selected="true" className="channel-tab active">
              <MailIcon width={15} height={15} aria-hidden="true" />
              <span>Email</span>
            </button>
            <button type="button" role="tab" aria-selected="false" disabled className="channel-tab">
              <PhoneIcon width={15} height={15} aria-hidden="true" />
              <span>Phone</span>
            </button>
          </div>

          {message && <p className="status-banner" role="status" style={{ marginBottom: 16 }}>{message}</p>}

          {emailDeliveryAvailable ? (
            <form className="auth-form" onSubmit={verifyEmailCode}>
              <OtpCodeInput name="code" label="Verification code" resetSignal={otpResetCounter} />

              <div className="otp-meta-row">
                <CodeExpiryTimer resetKey={`email-${emailChallengeId}-${otpResetCounter}`} />
                {emailChallengeId && (
                  <button
                    type="button"
                    className="btn-link"
                    disabled={busy}
                    onClick={() => void resendVerification('email')}
                  >
                    {busy ? 'Sending…' : 'Resend code'}
                  </button>
                )}
              </div>

              <button type="submit" className="btn-primary" disabled={busy}>
                <span>{busy ? 'Verifying…' : 'Verify & Continue'}</span>
                <ArrowRightIcon width={16} height={16} aria-hidden="true" />
              </button>
            </form>
          ) : (
            <div className="auth-form">
              <p className="field-hint">
                <strong>Step 2 of 3:</strong> Email delivery is not ready yet. Check email setup or return to sign in later.
              </p>
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => void refreshEmailDelivery()}>
                Check email setup again
              </button>
            </div>
          )}

          <hr className="auth-divider" />

          <div className="auth-switch-prompt">
            <button type="button" className="btn-link muted" onClick={openLogin}>
              <ArrowLeftIcon width={14} height={14} aria-hidden="true" />
              <span>Back to sign in</span>
            </button>
          </div>
        </>
      )}

      {/* EMAIL VERIFIED + OPTIONAL PHONE OTP (Images 2 & 6) */}
      {step === 'email-verified' && (
        <>
          <div className="auth-card-icon-badge" aria-hidden="true">
            <MailCheckIcon width={20} height={20} />
          </div>
          <h2 className="auth-card-title">{phoneSetupStage ? 'Verify your account' : 'Email verified'}</h2>
          <p className="auth-card-subtitle">
            {phoneSetupStage
              ? 'Step 3 of 3: Verify your phone (optional). You can skip this and use your account with an unverified phone.'
              : 'Your email is verified and your account is active.'}
          </p>

          {phoneSetupStage && (
            <div className="channel-tabs" role="tablist" aria-label="Verification step">
              <button type="button" role="tab" aria-selected="false" disabled className="channel-tab">
                <MailIcon width={15} height={15} aria-hidden="true" />
                <span>Email</span>
              </button>
              <button type="button" role="tab" aria-selected="true" className="channel-tab active">
                <PhoneIcon width={15} height={15} aria-hidden="true" />
                <span>Phone</span>
              </button>
            </div>
          )}

          {message && <p className="status-banner" role="status" style={{ marginBottom: 16 }}>{message}</p>}

          {phoneSetupStage ? (
            <div className="auth-form">
              {phoneVerificationAvailable ? (
                <form className="auth-form" onSubmit={verifyPhone}>
                  <OtpCodeInput name="code" label="6-digit SMS code" resetSignal={otpResetCounter} />
                  <div className="otp-meta-row">
                    <CodeExpiryTimer resetKey={`phone-${phoneChallengeId}-${otpResetCounter}`} />
                    {phoneChallengeId && (
                      <button
                        type="button"
                        className="btn-link"
                        disabled={busy}
                        onClick={() => void resendVerification('sms')}
                      >
                        Resend code
                      </button>
                    )}
                  </div>
                  <button type="submit" className="btn-primary" disabled={busy}>
                    <span>{busy ? 'Verifying…' : 'Verify & Continue'}</span>
                    <ArrowRightIcon width={16} height={16} aria-hidden="true" />
                  </button>
                </form>
              ) : (
                !accountPhoneVerified && (
                  <p className="field-hint">
                    Phone verification is not available right now. You can continue and verify later in Account Security.
                  </p>
                )
              )}

              <button
                type="button"
                className={phoneVerificationAvailable ? 'btn-secondary' : 'btn-primary'}
                disabled={busy}
                onClick={skipOptionalPhoneVerification}
              >
                {accountPhoneVerified ? 'Continue to sign in' : 'Skip phone verification and continue'}
              </button>
            </div>
          ) : (
            <button type="button" className="btn-primary" onClick={openLogin}>
              Sign in
            </button>
          )}
        </>
      )}

      {/* SECURITY & ACTIVE SESSIONS */}
      {step === 'security' && (
        <section className="security-panel">
          <h2 className="auth-card-title">Account security</h2>
          <p className="auth-card-subtitle" style={{ marginBottom: 6 }}>
            Your central SSO session is active. Manage devices, credentials, and recovery options here.
          </p>
          <p className="status-banner" role="status">{message || 'Your central SSO session is active.'}</p>
          <p className="field-hint">
            Phone status: {accountPhoneVerified ? 'Verified.' : 'Unverified. You can use your account; some sensitive actions still require SMS.'}
          </p>
          {!accountPhoneVerified && (
            <button
              type="button"
              className="btn-secondary"
              disabled={busy || capabilities?.smsConfigured !== true}
              onClick={() => void requestAccountPhoneVerification()}
            >
              {capabilities?.smsConfigured === true ? 'Verify phone' : 'Phone verification is unavailable'}
            </button>
          )}
          <div className="security-actions">
            <button type="button" disabled={securityBusy} onClick={() => { setStep('password-stepup'); setMessage(''); }}>Change password</button>
            <button type="button" disabled={securityBusy} onClick={() => { setStep('contact-stepup'); setMessage(''); }}>Change email or phone</button>
            <button type="button" disabled={securityBusy} onClick={() => { setStep('closure-stepup'); setMessage(''); }}>Request account closure</button>
            <button type="button" disabled={securityBusy} onClick={() => void revokeOtherSessions()}>Sign out other devices</button>
          </div>

          <h3 className="security-heading">Active sessions</h3>
          {securitySessions.length === 0 && <p className="field-hint">No sessions were returned.</p>}
          {securitySessions.map((session) => (
            <article className="session-card" key={session.id}>
              <div>
                <strong>{session.device?.label || 'Device session'}{session.current ? ' · This session' : ''}</strong>
                <p>Last active {new Date(session.lastActivityAt).toLocaleString()}</p>
              </div>
              {!session.current && !session.revokedAt && (
                <button type="button" disabled={securityBusy} onClick={() => void revokeSession(session.id)}>Revoke</button>
              )}
              {session.appSessions.filter((appSession) => !appSession.revokedAt).map((appSession) => (
                <div className="session-child" key={appSession.id}>
                  <span>{appSession.application || 'Application'} workspace · {new Date(appSession.lastActivityAt).toLocaleString()}</span>
                  <button type="button" disabled={securityBusy} onClick={() => void revokeSession(appSession.id)}>Revoke workspace</button>
                </div>
              ))}
            </article>
          ))}

          <div className="field-grid-2">
            <button type="button" className="btn-secondary" disabled={securityBusy} onClick={() => void refreshSecuritySessions()}>Refresh sessions</button>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => void globalLogout()}>Sign out everywhere</button>
          </div>
          {otpRequired && continueTo && (
            <button type="button" className="btn-primary" onClick={() => { window.location.assign(continueTo); }}>
              <span>Continue to workspace</span>
              <ArrowRightIcon width={16} height={16} aria-hidden="true" />
            </button>
          )}
        </section>
      )}

      {step === 'account-phone-verify' && (
        <>
          <h2 className="auth-card-title">Verify your phone</h2>
          <p className="auth-card-subtitle">Enter the 6-digit SMS code sent to your account phone.</p>
          <form className="auth-form" onSubmit={verifyAccountPhone}>
            <OtpCodeInput name="code" label="6-digit SMS code" resetSignal={otpResetCounter} />
            {message && <p className="status-banner" role="status">{message}</p>}
            <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Verifying…' : 'Verify phone'}</button>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => { setStep('security'); setMessage('Phone verification skipped. Your account remains available.'); }}>
              Skip for now
            </button>
          </form>
        </>
      )}

      {step === 'password-stepup' && (
        <>
          <h2 className="auth-card-title">Change password</h2>
          <p className="auth-card-subtitle">Enter your current password. A fresh SMS code is also required.</p>
          <form className="auth-form" onSubmit={(event) => void startStepUp(event, 'PASSWORD_CHANGE', 'password-confirm')}>
            <PasswordInput label="Current password" name="password" autoComplete="current-password" required />
            {message && <p className="status-banner" role="status">{message}</p>}
            <button type="submit" className="btn-primary" disabled={busy}>Send SMS verification</button>
            <button type="button" className="btn-secondary" onClick={() => setStep('security')}>Cancel</button>
          </form>
        </>
      )}

      {step === 'password-confirm' && (
        <>
          <h2 className="auth-card-title">Confirm password change</h2>
          <p className="auth-card-subtitle">Enter the SMS verification code and your new password.</p>
          <form className="auth-form" onSubmit={(event) => void finishSensitive(event, 'password')}>
            <OtpCodeInput name="code" label="SMS code" resetSignal={otpResetCounter} />
            <PasswordInput label="Current password" name="currentPassword" autoComplete="current-password" required />
            <PasswordInput label="New password" name="newPassword" minLength={12} maxLength={128} autoComplete="new-password" required />
            {message && <p className="status-banner" role="status">{message}</p>}
            <button type="submit" className="btn-primary" disabled={busy}>Change password</button>
          </form>
        </>
      )}

      {step === 'closure-stepup' && (
        <>
          <h2 className="auth-card-title">Close account</h2>
          <p className="auth-card-subtitle">Account closure requires your current password and a fresh SMS code. Client closure checks active orders/support cases; Seller closure requires Host review.</p>
          <form className="auth-form" onSubmit={(event) => void startStepUp(event, 'ACCOUNT_CLOSURE', 'closure-confirm')}>
            <PasswordInput label="Current password" name="password" autoComplete="current-password" required />
            {message && <p className="status-banner" role="status">{message}</p>}
            <button type="submit" className="btn-primary" disabled={busy}>Continue securely</button>
            <button type="button" className="btn-secondary" onClick={() => setStep('security')}>Cancel</button>
          </form>
        </>
      )}

      {step === 'closure-confirm' && (
        <>
          <h2 className="auth-card-title">Confirm account closure</h2>
          <p className="auth-card-subtitle">Provide your SMS code and password to submit the closure request.</p>
          <form className="auth-form" onSubmit={(event) => void finishSensitive(event, 'closure')}>
            <OtpCodeInput name="code" label="SMS code" resetSignal={otpResetCounter} />
            <PasswordInput label="Current password" name="password" autoComplete="current-password" required />
            <div className="field-group">
              <label htmlFor="closure-reason" className="field-label">Reason (optional)</label>
              <textarea id="closure-reason" name="reason" maxLength={1000} className="field-textarea" />
            </div>
            {message && <p className="status-banner" role="status">{message}</p>}
            <button type="submit" className="btn-primary" disabled={busy}>Submit closure request</button>
          </form>
        </>
      )}

      {step === 'contact-stepup' && (
        <>
          <h2 className="auth-card-title">Change contact details</h2>
          <p className="auth-card-subtitle">Enter one new contact. A fresh SMS code and your current password are required.</p>
          <form className="auth-form" onSubmit={startContactChange}>
            <div className="field-group">
              <label htmlFor="new-contact-email" className="field-label">New email</label>
              <input id="new-contact-email" name="email" type="email" autoComplete="email" className="field-input" />
            </div>
            <TunisiaPhoneField id="new-contact-phone" name="phone" label="New phone number" placeholder="20 123 456" />
            <PasswordInput label="Current password" name="password" autoComplete="current-password" required />
            {message && <p className="status-banner" role="status">{message}</p>}
            <button type="submit" className="btn-primary" disabled={busy}>Send current-phone verification</button>
            <button type="button" className="btn-secondary" onClick={() => setStep('security')}>Cancel</button>
          </form>
        </>
      )}

      {step === 'contact-confirm' && (
        <>
          <h2 className="auth-card-title">Verify current phone</h2>
          <p className="auth-card-subtitle">Confirm your current phone and password before verifying the new contact.</p>
          <form className="auth-form" onSubmit={finishContactChange}>
            <OtpCodeInput name="stepUpCode" label="SMS code sent to your current phone" resetSignal={otpResetCounter} />
            <PasswordInput label="Current password" name="password" autoComplete="current-password" required />
            {message && <p className="status-banner" role="status">{message}</p>}
            <button type="submit" className="btn-primary" disabled={busy}>Verify and send new-contact code</button>
          </form>
        </>
      )}

      {step === 'contact-verify-email' && (
        <>
          <h2 className="auth-card-title">Verify new email</h2>
          <p className="auth-card-subtitle">Enter the six-digit code sent to your new email. Codes expire after five minutes.</p>
          <form className="auth-form" onSubmit={finishEmailChange}>
            <OtpCodeInput name="code" label="Email verification code" resetSignal={otpResetCounter} />
            {message && <p className="status-banner" role="status">{message}</p>}
            <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Verifying…' : 'Verify new email'}</button>
          </form>
          <div style={{ marginTop: 14, textAlign: 'center' }}>
            <button type="button" className="btn-link" disabled={busy} onClick={() => void resendVerification('email', challengeId)}>
              Resend email code
            </button>
          </div>
        </>
      )}

      {step === 'contact-verify-phone' && (
        <>
          <h2 className="auth-card-title">Verify new phone</h2>
          <p className="auth-card-subtitle">A confirmation will be sent to your current email after the new phone is verified.</p>
          <form className="auth-form" onSubmit={finishPhoneChange}>
            <OtpCodeInput name="code" label="SMS code sent to new phone" resetSignal={otpResetCounter} />
            {message && <p className="status-banner" role="status">{message}</p>}
            <button type="submit" className="btn-primary" disabled={busy}>Verify new phone</button>
          </form>
        </>
      )}

      {step === 'appeal-start' && (
        <>
          <h2 className="auth-card-title">Account appeal</h2>
          <p className="auth-card-subtitle">Verify with your account password and the phone already verified on your identity.</p>
          <form className="auth-form" onSubmit={submitAppeal}>
            <TunisiaPhoneField id="appeal-id" name="identifier" label="Email or verified phone" mode="identifier" required />
            <PasswordInput label="Password" name="password" autoComplete="current-password" required />
            {message && <p className="status-banner" role="status">{message}</p>}
            <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Please wait…' : 'Continue to appeal'}</button>
          </form>
          <hr className="auth-divider" />
          <div className="auth-switch-prompt">
            <button type="button" className="btn-link muted" onClick={openLogin}>
              <ArrowLeftIcon width={14} height={14} aria-hidden="true" />
              <span>Back to sign in</span>
            </button>
          </div>
        </>
      )}

      {step === 'appeal-verify' && (
        <>
          <h2 className="auth-card-title">Submit account appeal</h2>
          <p className="auth-card-subtitle">Enter the SMS code and explain why you are appealing. Submission does not restore access automatically.</p>
          <form className="auth-form" onSubmit={submitAppeal}>
            <OtpCodeInput name="code" label="6-digit SMS code" resetSignal={otpResetCounter} />
            <div className="field-group">
              <label htmlFor="appeal-reason" className="field-label">Appeal reason</label>
              <textarea id="appeal-reason" name="reason" minLength={10} maxLength={2000} required className="field-textarea" />
            </div>
            {message && <p className="status-banner" role="status">{message}</p>}
            <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Submitting…' : 'Submit appeal'}</button>
          </form>
        </>
      )}

      {step === 'appeal-done' && (
        <>
          <h2 className="auth-card-title">Appeal submitted</h2>
          <p className="auth-card-subtitle">Your appeal has been queued for Host review.</p>
          {message && <p className="status-banner" role="status" style={{ marginBottom: 18 }}>{message}</p>}
          <button type="button" className="btn-primary" onClick={openLogin}>Back to sign in</button>
        </>
      )}

      {step === 'recovery-start' && (
        <>
          <h2 className="auth-card-title">Recover your phone</h2>
          <p className="auth-card-subtitle">Recovery requires your password, email verification, Host review of your evidence, and SMS verification of the replacement phone.</p>
          <form className="auth-form" onSubmit={requestLostPhone}>
            <div className="field-group">
              <label htmlFor="rec-email" className="field-label">Verified account email</label>
              <input id="rec-email" name="email" type="email" autoComplete="email" required className="field-input" />
            </div>
            <PasswordInput label="Password" name="password" autoComplete="current-password" required />
            <TunisiaPhoneField id="rec-phone" name="newPhone" label="Replacement phone" required placeholder="20 123 456" />
            <div className="field-group">
              <label htmlFor="rec-evidence" className="field-label">Identity evidence summary</label>
              <textarea id="rec-evidence" name="evidenceSummary" minLength={20} maxLength={2000} required className="field-textarea" />
            </div>
            {message && <p className="status-banner" role="status">{message}</p>}
            <button type="submit" className="btn-primary" disabled={busy}>Request recovery review</button>
          </form>
          <hr className="auth-divider" />
          <div className="auth-switch-prompt">
            <button type="button" className="btn-link muted" onClick={openLogin}>
              <ArrowLeftIcon width={14} height={14} aria-hidden="true" />
              <span>Back to sign in</span>
            </button>
          </div>
        </>
      )}

      {step === 'recovery-done' && (
        <>
          <h2 className="auth-card-title">Recovery update</h2>
          <p className="auth-card-subtitle">Follow the instructions below to complete your phone recovery.</p>
          {message && <p className="status-banner" role="status" style={{ marginBottom: 18 }}>{message}</p>}
          <button type="button" className="btn-primary" onClick={openLogin}>Back to sign in</button>
        </>
      )}

      {step === 'recovery-phone' && (
        <>
          <h2 className="auth-card-title">Verify replacement phone</h2>
          <p className="auth-card-subtitle">Host approved the recovery request. Enter the SMS code sent to your replacement phone.</p>
          <form className="auth-form" onSubmit={completeLostPhone}>
            <OtpCodeInput name="code" label="Replacement phone SMS code" resetSignal={otpResetCounter} />
            {message && <p className="status-banner" role="status">{message}</p>}
            <button type="submit" className="btn-primary" disabled={busy}>Verify replacement phone</button>
          </form>
        </>
      )}
    </AuthShell>
  );
}
