import React, { useEffect, useState } from 'react';
import { Navigate, NavLink } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Clock3, LogOut, ShieldCheck, Upload } from 'lucide-react';
import { useStore } from '../store/useStore';
import { api, API_BASE_URL } from '../api/client';
import { centralAuthApiBase, centralAuthUrl, signOutEverywhere } from '../../../shared/unifiedAuth';

const authBase = import.meta.env.VITE_AUTH_BASE_URL || 'http://localhost:3004';
type SellerDocument = { id: string; kind: string; originalName: string; status: 'PENDING' | 'APPROVED' | 'REJECTED'; rejectionReason: string | null; submittedAt: string };
const requiredDocuments = [
  ['RNE_DOC', 'Registre National des Entreprises (RNE)'],
  ['TAX_DOC', 'Patente & Matricule Fiscal'],
  ['ADDRESS_DOC', 'Business address proof'],
  ['AUTHORIZATION_DOC', 'Owner authorization'],
] as const;

const SellerStatusPage: React.FC = () => {
  const { isAuthenticated, isSellerVerified, logout } = useStore();
  const [documents, setDocuments] = useState<SellerDocument[]>([]);
  const [verification, setVerification] = useState({ status: 'not_submitted', reason: '' });
  const [busy, setBusy] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [message, setMessage] = useState('');
  async function refreshVerification() {
    const account = await api.get<{ data: { verificationStatus?: string; profile?: { verificationRejectionReason?: string | null } | null } }>('/auth/me');
    setVerification({ status: account.data.verificationStatus ?? 'not_submitted', reason: account.data.profile?.verificationRejectionReason ?? '' });
  }
  useEffect(() => {
    let active = true;
    void Promise.all([api.get<{ data: SellerDocument[] }>('/seller/documents'), api.get<{ data: { verificationStatus?: string; profile?: { verificationRejectionReason?: string | null } | null } }>('/auth/me')]).then(([result, account]) => {
      if (active) {
        setDocuments(result.data);
        setVerification({ status: account.data.verificationStatus ?? 'not_submitted', reason: account.data.profile?.verificationRejectionReason ?? '' });
      }
    })
      .catch(() => { if (active) setMessage('Documents could not be loaded. Please retry.'); });
    return () => { active = false; };
  }, []);
  if (!isAuthenticated) return <Navigate to="/" replace />;
  if (isSellerVerified) return <Navigate to="/seller/dashboard" replace />;
  async function upload(kind: string, file?: File) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { setMessage('Each document must be 5 MiB or smaller.'); return; }
    setBusy(kind); setMessage('');
    try {
      await api.upload(`/seller/documents?kind=${encodeURIComponent(kind)}`, file);
      const refreshed = await api.get<{ data: SellerDocument[] }>('/seller/documents');
      setDocuments(refreshed.data); await refreshVerification(); setMessage('Document submitted for Host review.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'The document could not be uploaded.'); }
    finally { setBusy(''); }
  }
  async function handleLogout() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOutEverywhere(API_BASE_URL, 'SELLER', centralAuthApiBase(authBase));
      logout();
      window.location.replace(centralAuthUrl(authBase));
    } catch (error) {
      setSigningOut(false);
      setMessage(error instanceof Error ? error.message : 'Could not end your Talel session. Please retry before switching workspaces.');
    }
  }
  const statusLabels: Record<string, string> = { not_submitted: 'Not submitted', pending_review: 'Waiting for Host review', under_review: 'Under review', additional_information_required: 'Additional information required', rejected: 'Application rejected; you may correct and resubmit documents', revoked: 'Commercial approval revoked', approved: 'Approved' };
  return (
    <div className="tds-workspace tds-workspace--seller min-h-screen">
      <header className="tds-site-header">
        <div className="tds-site-header__inner">
          <NavLink to="/seller/status" className="tds-site-brand" aria-label="Talel seller status">TALEL</NavLink>
          <span className="tds-seller-status-context">EDITION TUNIS · SUPPLIER</span>
          <NavLink to="/seller/profile" className="tds-site-profile">Profile</NavLink>
          <button type="button" onClick={() => void handleLogout()} disabled={signingOut} aria-busy={signingOut} className="tds-site-profile"><LogOut size={15} aria-hidden="true" /> {signingOut ? 'Signing out…' : 'Sign out'}</button>
        </div>
      </header>
      <main className="tds-workspace__main min-h-[calc(100vh-4rem)]">
        <div className="page-enter">
          <div className="tds-verification-page mx-auto w-full max-w-5xl pb-12">
            <header className="tds-verification-page__header">
              <p className="tds-eyebrow">Seller access</p>
              <h1>Business Verification &amp; Compliance</h1>
              <p>Your seller identity is active. Commercial features become available after Talel review.</p>
            </header>
            <section className="tds-verification-card card mx-auto my-8 w-full p-6 sm:p-10" aria-labelledby="verification-status-heading">
              <p className="tds-eyebrow mb-4">Overview &amp; Details</p>
              <div className="tds-verification-status">
                <div className="tds-verification-status__icon" aria-hidden="true"><Clock3 size={23} /></div>
                <div>
                  <p className="tds-eyebrow">Application status</p>
                  <h2 id="verification-status-heading">{statusLabels[verification.status] ?? verification.status.replaceAll('_', ' ')}</h2>
                  {verification.reason && <p className="mt-2 whitespace-pre-wrap text-sm text-text-secondary">{verification.reason}</p>}
                </div>
              </div>
              <div className="tds-verification-instructions flex items-start gap-3 p-4 text-left text-sm leading-6">
                <ShieldCheck className="mt-0.5 shrink-0" size={19} aria-hidden="true" />
                <span>Upload the required business documents below. You can replace rejected files and submit a new version for review.</span>
              </div>
              <h2 className="tds-verification-documents-heading mt-6">Business Documents</h2>
              <div className="tds-verification-documents mt-6">
                {requiredDocuments.map(([kind, title], index) => {
                  const doc = documents.find((item) => item.kind === kind);
                  return <div key={kind} className="tds-verification-document">
                    <div className="tds-verification-document__index">0{index + 1}</div>
                    <div className="min-w-0 flex-1">
                      <h3>{title}</h3>
                      <p>{doc ? `${doc.originalName} · ${doc.status.toLowerCase()}` : 'Not submitted'}</p>
                      {doc?.rejectionReason && <p role="alert" className="tds-verification-document__reason"><AlertCircle size={16} aria-hidden="true" />{doc.rejectionReason}</p>}
                    </div>
                    {doc?.status === 'APPROVED' ? <span className="tds-verification-document__approved"><CheckCircle2 size={18} aria-hidden="true" />Approved</span> : <label className="tds-verification-upload">
                      <Upload size={15} aria-hidden="true" />{busy === kind ? 'Uploading…' : doc?.status === 'REJECTED' ? 'Replace file' : 'Upload file'}
                      <input className="sr-only" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={Boolean(busy)} onChange={(event) => { void upload(kind, event.currentTarget.files?.[0]); event.currentTarget.value = ''; }} />
                    </label>}
                  </div>;
                })}
              </div>
              {message && <p role="status" className="tds-verification-message mt-4 p-3 text-left text-sm">{message}</p>}
            </section>
          </div>
        </div>
      </main>
    </div>
  );
};

export default SellerStatusPage;
