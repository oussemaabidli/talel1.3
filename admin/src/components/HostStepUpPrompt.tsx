import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, LockKeyhole, MessageSquareLock } from 'lucide-react';
import { HostApiError, registerHostStepUpHandler, type HostStepUpProof, type HostStepUpScope } from '../api/host';

type PendingStepUp = {
  scope: HostStepUpScope;
  issueChallenge: (password: string) => Promise<string>;
  resolve: (proof: HostStepUpProof) => void;
  reject: (error: Error) => void;
};

const scopeLabels: Record<HostStepUpScope, string> = {
  ACCOUNT_STATUS: 'change an account status',
  SELLER_DECISION: 'review Seller verification',
  ACCOUNT_CLOSURE: 'review an account closure',
  ACCOUNT_APPEAL: 'decide an account appeal',
  PHONE_RECOVERY: 'review a phone recovery',
};

const HostStepUpPrompt: React.FC = () => {
  const pendingRef = useRef<PendingStepUp | null>(null);
  const [pending, setPending] = useState<PendingStepUp | null>(null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    const unregister = registerHostStepUpHandler((scope, issueChallenge) => new Promise<HostStepUpProof>((resolve, reject) => {
      if (pendingRef.current) { reject(new HostApiError('Finish the current Host verification first.', 409)); return; }
      const next = { scope, issueChallenge, resolve, reject };
      pendingRef.current = next;
      setPassword(''); setCode(''); setChallengeId(''); setMessage(''); setBusy(false); setPending(next);
    }));
    return () => {
      unregister();
      pendingRef.current?.reject(new HostApiError('Host verification was interrupted.', 428));
      pendingRef.current = null;
    };
  }, []);

  const close = (error?: Error) => {
    const current = pendingRef.current;
    pendingRef.current = null;
    setPending(null); setPassword(''); setCode(''); setChallengeId(''); setMessage(''); setBusy(false);
    if (error) current?.reject(error);
  };

  const sendCode = async (event: React.FormEvent) => {
    event.preventDefault();
    const current = pendingRef.current;
    if (!current || !password) return;
    setBusy(true); setMessage('');
    try { setChallengeId(await current.issueChallenge(password)); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'SMS verification could not be started.'); }
    finally { setBusy(false); }
  };

  const confirm = (event: React.FormEvent) => {
    event.preventDefault();
    const current = pendingRef.current;
    if (!current || !challengeId || !/^\d{6}$/.test(code)) return;
    const proof = { code, challengeId };
    pendingRef.current = null;
    setPending(null); setPassword(''); setCode(''); setChallengeId(''); setMessage('');
    current.resolve(proof);
  };

  if (!pending) return null;
  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-slate-950/60 p-4" role="presentation">
      <section role="dialog" aria-modal="true" aria-labelledby="host-step-up-title" className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-start gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-800"><LockKeyhole size={22} /></span>
          <div>
            <h2 id="host-step-up-title" className="text-lg font-semibold text-slate-900">Confirm this Host action</h2>
            <p className="mt-1 text-sm text-slate-600">To {scopeLabels[pending.scope]}, enter your Host password and verify the SMS code sent to your registered phone.</p>
          </div>
        </div>
        {message && <p role="alert" className="mt-4 flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"><AlertTriangle size={17} className="mt-0.5 shrink-0" />{message}</p>}
        {!challengeId ? (
          <form className="mt-5 space-y-4" onSubmit={sendCode}>
            <label className="block text-sm font-medium text-slate-700">Host password
              <input autoFocus type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" />
            </label>
            <button type="submit" disabled={busy || !password} className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Sending code…' : 'Send SMS code'}</button>
          </form>
        ) : (
          <form className="mt-5 space-y-4" onSubmit={confirm}>
            <label className="block text-sm font-medium text-slate-700">6-digit SMS code
              <input autoFocus type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 tracking-[0.3em]" />
            </label>
            <p className="flex items-center gap-2 text-xs text-slate-500"><MessageSquareLock size={15} />The code expires in 5 minutes and can only be used once.</p>
            <button type="submit" disabled={busy || code.length !== 6} className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">Verify and continue</button>
          </form>
        )}
        <button type="button" onClick={() => close(new HostApiError('Host verification was cancelled.', 428))} disabled={busy} className="mt-3 w-full rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 disabled:opacity-50">Cancel action</button>
      </section>
    </div>
  );
};

export default HostStepUpPrompt;
