import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, RefreshCw, X } from 'lucide-react';
import { hostApi } from '../../api/host';

type Closure = { id: string; userId: string; requestedAt: string; reason: string | null; blockers: unknown; user: { id: string; email: string; sellerProfile: { name: string; shopName: string } | null } };
type Appeal = { id: string; userId: string; reason: string; status: string; submittedAt: string };
type PhoneRecovery = { id: string; newPhoneNormalized: string; evidenceSummary: string; status: string; createdAt: string; user: { id: string; email: string; phone: string | null; clientProfile: { name: string } | null; sellerProfile: { name: string; shopName: string } | null } };

const HostAccountReviews: React.FC = () => {
  const [closures, setClosures] = useState<Closure[]>([]);
  const [appeals, setAppeals] = useState<Appeal[]>([]);
  const [recoveries, setRecoveries] = useState<PhoneRecovery[]>([]);
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    setBusy(true); setMessage('');
    try {
      const [nextClosures, nextAppeals, nextRecoveries] = await Promise.all([
        hostApi<Closure[]>('/host/account-closures'), hostApi<Appeal[]>('/host/account-appeals'), hostApi<PhoneRecovery[]>('/host/phone-recoveries'),
      ]);
      setClosures(nextClosures); setAppeals(nextAppeals); setRecoveries(nextRecoveries);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Account reviews could not be loaded.'); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  async function review(path: string, decision: string) {
    if (reason.trim().length < 1) { setMessage('Enter a reason before recording a decision.'); return; }
    setBusy(true); setMessage('');
    try {
      const outcome = await hostApi<{ reviewRequired?: boolean }>(path, { method: 'POST', body: JSON.stringify({ decision, reason }) });
      setReason(''); await refresh();
      if (outcome.reviewRequired) setMessage('Saved closure details changed during review. Refresh the details and submit your decision again.');
    }
    catch (error) { setMessage(error instanceof Error ? error.message : 'The decision could not be recorded.'); setBusy(false); }
  }
  return <main className="mx-auto max-w-5xl space-y-6 p-6">
    <header className="flex items-start justify-between gap-4"><div><p className="text-sm font-semibold text-amber-700">Host review</p><h1 className="mt-1 text-2xl font-bold text-slate-900">Talel Admin — Account Appeals &amp; Closures</h1><p className="mt-2 text-sm text-slate-600">Review decisions are audited. Approving an appeal restores sign-in eligibility; approving a Seller closure closes the identity and archives active inventory.</p></div><button type="button" onClick={() => void refresh()} disabled={busy} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"><RefreshCw size={16} />Refresh</button></header>
    {message && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{message}</p>}
    <label className="block text-sm font-medium text-slate-700">Decision reason<textarea className="mt-1 w-full rounded-lg border border-slate-300 p-3" rows={2} maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Required for every decision" /></label>
    <section className="space-y-3"><h2 className="text-lg font-semibold">Seller closure requests ({closures.length})</h2>{closures.length === 0 && <p className="rounded-xl border bg-white p-5 text-sm text-slate-500">No Seller closure requests need review.</p>}{closures.map((item) => <article key={item.id} className="rounded-xl border bg-white p-5"><h3 className="font-semibold">{item.user.sellerProfile?.shopName ?? item.user.email}</h3><p className="mt-1 text-sm text-slate-600">Owner: {item.user.sellerProfile?.name ?? item.user.email} · Requested {new Date(item.requestedAt).toLocaleString()}</p><p className="mt-2 text-sm">Owner reason: {item.reason || 'Not provided'}</p><p className="mt-2 rounded bg-slate-50 p-3 text-xs">{Array.isArray(item.blockers) && item.blockers.length ? `Current closure notes: ${JSON.stringify(item.blockers)}` : 'No closure blockers recorded.'}</p><div className="mt-4 flex gap-2"><button type="button" disabled={busy} onClick={() => void review(`/host/account-closures/${encodeURIComponent(item.id)}/review`, 'APPROVE')} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white"><Check size={16} />Approve and close</button><button type="button" disabled={busy} onClick={() => void review(`/host/account-closures/${encodeURIComponent(item.id)}/review`, 'REJECT')} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"><X size={16} />Reject</button></div></article>)}</section>
    <section className="space-y-3"><h2 className="text-lg font-semibold">Suspension appeals ({appeals.length})</h2>{appeals.length === 0 && <p className="rounded-xl border bg-white p-5 text-sm text-slate-500">No appeals need review.</p>}{appeals.map((item) => <article key={item.id} className="rounded-xl border bg-white p-5"><p className="text-sm text-slate-500">Identity {item.userId} · Submitted {new Date(item.submittedAt).toLocaleString()}</p><p className="mt-2 whitespace-pre-wrap text-sm">{item.reason}</p><div className="mt-4 flex gap-2"><button type="button" disabled={busy} onClick={() => void review(`/host/account-appeals/${encodeURIComponent(item.id)}/review`, 'APPROVED')} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white"><Check size={16} />Restore account</button><button type="button" disabled={busy} onClick={() => void review(`/host/account-appeals/${encodeURIComponent(item.id)}/review`, 'REJECTED')} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"><AlertTriangle size={16} />Reject appeal</button></div></article>)}</section>
    <section className="space-y-3"><h2 className="text-lg font-semibold">Lost-phone recovery ({recoveries.length})</h2>{recoveries.length === 0 && <p className="rounded-xl border bg-white p-5 text-sm text-slate-500">No phone recovery requests need review.</p>}{recoveries.map((item) => <article key={item.id} className="rounded-xl border bg-white p-5"><h3 className="font-semibold">{item.user.sellerProfile?.shopName ?? item.user.clientProfile?.name ?? item.user.email}</h3><p className="mt-1 text-sm text-slate-600">Current phone: {item.user.phone || 'Unavailable'} · Replacement: {item.newPhoneNormalized} · Verified by email {new Date(item.createdAt).toLocaleString()}</p><p className="mt-2 whitespace-pre-wrap text-sm">Evidence summary: {item.evidenceSummary}</p><div className="mt-4 flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={() => void review(`/host/phone-recoveries/${encodeURIComponent(item.id)}/review`, 'APPROVE')} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white"><Check size={16} />Approve and verify replacement</button><button type="button" disabled={busy} onClick={() => void review(`/host/phone-recoveries/${encodeURIComponent(item.id)}/review`, 'ADDITIONAL_INFORMATION_REQUIRED')} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">Request more information</button><button type="button" disabled={busy} onClick={() => void review(`/host/phone-recoveries/${encodeURIComponent(item.id)}/review`, 'REJECT')} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"><AlertTriangle size={16} />Reject recovery</button></div></article>)}</section>
  </main>;
};

export default HostAccountReviews;
