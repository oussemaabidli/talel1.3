import React, { useCallback, useEffect, useState } from 'react';
import { Check, RefreshCw, X } from 'lucide-react';
import { hostApi } from '../../api/host';

type Closure = {
  id: string;
  userId: string;
  requestedAt: string;
  reason: string | null;
  blockers: unknown;
  user: { id: string; email: string; sellerProfile: { name: string; shopName: string } | null };
};

const HostAccountReviews: React.FC = () => {
  const [closures, setClosures] = useState<Closure[]>([]);
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setBusy(true);
    setMessage('');
    try {
      setClosures(await hostApi<Closure[]>('/host/account-closures'));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Account closures could not be loaded.');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  async function review(requestId: string, decision: 'APPROVE' | 'REJECT') {
    if (reason.trim().length < 1) {
      setMessage('Enter a reason before recording a decision.');
      return;
    }

    setBusy(true);
    setMessage('');
    try {
      const outcome = await hostApi<{ reviewRequired?: boolean }>(
        `/host/account-closures/${encodeURIComponent(requestId)}/review`,
        { method: 'POST', body: JSON.stringify({ decision, reason }) },
      );
      setReason('');
      await refresh();
      if (outcome.reviewRequired) {
        setMessage('Saved closure details changed during review. Refresh the details and submit your decision again.');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The decision could not be recorded.');
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <header className="tds-page-banner flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-amber-700">Host review</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Talel Admin — Account Closures</h1>
          <p className="mt-2 text-sm text-slate-600">Review decisions are audited. Approving a Seller closure closes the identity and archives active inventory.</p>
        </div>
        <button type="button" onClick={() => void refresh()} disabled={busy} className="btn-secondary inline-flex items-center gap-2">
          <RefreshCw size={16} />Refresh
        </button>
      </header>

      {message && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{message}</p>}

      <label className="block text-sm font-medium text-slate-700">
        Decision reason
        <textarea className="mt-1 w-full rounded-lg border border-slate-300 p-3" rows={2} maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Required for every decision" />
      </label>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Seller closure requests ({closures.length})</h2>
        {closures.length === 0 && <p className="rounded-xl border bg-white p-5 text-sm text-slate-500">No Seller closure requests need review.</p>}
        {closures.map((item) => (
          <article key={item.id} className="rounded-xl border bg-white p-5">
            <h3 className="font-semibold">{item.user.sellerProfile?.shopName ?? item.user.email}</h3>
            <p className="mt-1 text-sm text-slate-600">Owner: {item.user.sellerProfile?.name ?? item.user.email} · Requested {new Date(item.requestedAt).toLocaleString()}</p>
            <p className="mt-2 text-sm">Owner reason: {item.reason || 'Not provided'}</p>
            <p className="mt-2 rounded bg-slate-50 p-3 text-xs">{Array.isArray(item.blockers) && item.blockers.length ? `Current closure notes: ${JSON.stringify(item.blockers)}` : 'No closure blockers recorded.'}</p>
            <div className="mt-4 flex gap-2">
              <button type="button" disabled={busy} onClick={() => void review(item.id, 'APPROVE')} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white">
                <Check size={16} />Approve and close
              </button>
              <button type="button" disabled={busy} onClick={() => void review(item.id, 'REJECT')} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
                <X size={16} />Reject
              </button>
            </div>
          </article>
        ))}
      </section>
    </main>
  );
};

export default HostAccountReviews;
