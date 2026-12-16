import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Avatar } from '../../components/ui';
import { Save } from 'lucide-react';
import { api, ApiError } from '../../api/client';
import { useStore } from '../../store/useStore';
import { AccountActions } from '@talel/design-system';
import { centralAuthUrl } from '../../../../shared/unifiedAuth';

type Profile = { name: string; shopName: string; description: string; address: string | null; city: string | null; specialties: string[]; businessPhone: string | null; verificationStatus: string; verificationRejectionReason?: string | null; user: { email: string; phone: string | null } };

export const SellerProfile: React.FC = () => {
  const { addToast, updateSeller, logout } = useStore();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [shopName, setShopName] = useState('');
  const [description, setDescription] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [businessPhone, setBusinessPhone] = useState('');
  const [specialties, setSpecialties] = useState('');

  const loadProfile = async () => {
    setLoading(true);
    try {
      const result = await api.get<{ data: Profile }>('/seller/profile');
      const data = result.data;
      setProfile(data);
      setName(data.name);
      setShopName(data.shopName);
      setDescription(data.description);
      setAddress(data.address ?? '');
      setCity(data.city ?? '');
      setBusinessPhone(data.businessPhone ?? '');
      setSpecialties(data.specialties.join(', '));
      setLoadError('');
    } catch (error) {
      setProfile(null);
      setLoadError(error instanceof ApiError ? error.message : 'Unable to load the seller profile.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void loadProfile(); }, []);

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      const result = await api.patch<{ data: Profile }>('/seller/profile', { name, shopName, description, address, city, businessPhone: businessPhone || undefined, specialties: specialties.split(',').map((value) => value.trim()).filter(Boolean) });
      if (profile) setProfile({ ...profile, ...result.data });
      updateSeller({ name, shopName, shopDescription: description, address, city, specialties: specialties.split(',').map((value) => value.trim()).filter(Boolean) });
      addToast('success', 'Shop profile updated successfully');
    } catch (error) {
      addToast('error', error instanceof ApiError ? error.message : 'Unable to save the seller profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleAccountSessionEnded = (message: string) => {
    logout();
    const destination = new URL(centralAuthUrl(import.meta.env.VITE_AUTH_BASE_URL || 'http://localhost:3004', { role: 'SELLER' }));
    destination.searchParams.set('notice', message.startsWith('Password changed') ? 'password-changed' : 'account-closed');
    window.location.replace(destination.toString());
  };

  const verificationCopy: Record<string, { label: string; message: string }> = {
    not_submitted: { label: 'Verification not submitted', message: 'Submit the required business documents so Talel can review your seller account.' },
    pending_review: { label: 'Verification pending', message: 'Your documents have been received and are waiting for Talel review. We will update this status when the review is complete.' },
    under_review: { label: 'Verification under review', message: 'Talel is reviewing your business documents. You can check the verification page for document-level updates.' },
    additional_information_required: { label: 'More information required', message: 'Talel needs additional information before completing verification. Open the verification page and review the notes.' },
    rejected: { label: 'Verification not approved', message: 'Review the feedback below and update your documents on the verification page.' },
    revoked: { label: 'Verification revoked', message: 'Your commercial approval is no longer active. Open the verification page for the review details.' },
    approved: { label: 'Seller verified', message: 'Your seller verification is approved.' },
    verified: { label: 'Seller verified', message: 'Your seller verification is approved.' },
  };
  const verificationStatus = profile?.verificationStatus.toLowerCase() ?? 'not_submitted';
  const verification = verificationCopy[verificationStatus] ?? { label: 'Verification status', message: profile?.verificationStatus.replaceAll('_', ' ') ?? '' };

  if (loading) return <div className="card mx-auto max-w-4xl p-8 text-sm text-text-secondary">Loading seller profile…</div>;
  if (!profile) return <div className="card mx-auto max-w-4xl p-8"><p role="alert" className="text-sm text-danger">{loadError}</p><button className="btn-secondary mt-4" onClick={() => void loadProfile()}>Retry</button></div>;

  return <div className="mx-auto max-w-4xl space-y-6 pb-16">
    <div><h1 className="text-2xl font-extrabold text-navy-900">Shop Profile & Settings</h1><p className="text-sm text-text-secondary">Manage the business profile stored by Talel.</p></div>
    {loadError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{loadError}</p>}
    <div className="card flex flex-col items-center gap-5 p-6 sm:flex-row"><Avatar name={profile.shopName} size="lg" className="h-16 w-16 text-xl" /><div className="flex-1 text-center sm:text-left"><div className="flex items-center justify-center gap-2 sm:justify-start"><h2 className="text-lg font-bold text-navy-900">{profile.shopName}</h2>{(verificationStatus === 'approved' || verificationStatus === 'verified') && <span className="badge badge-success">Verified</span>}</div><p className="mt-1 text-xs text-text-secondary">{profile.city ? `${profile.city}, Tunisia` : 'Tunisia'} · {profile.user.email}</p><p className="mt-2 text-xs font-semibold text-text-primary">{verification.label}</p></div></div>
    <section className={`tds-verification-profile tds-verification-profile--${verificationStatus}`} aria-labelledby="seller-verification-profile-title">
      <div><h2 id="seller-verification-profile-title">{verification.label}</h2><p>{verification.message}</p>{profile.verificationRejectionReason && <p className="tds-verification-profile__reason">Review note: {profile.verificationRejectionReason}</p>}</div>
      <Link to="/seller/status" className="btn-secondary">View verification details</Link>
    </section>
    <form onSubmit={handleSave} className="card space-y-6 p-6 sm:p-8">
      <h3 className="border-b border-border pb-2 text-sm font-bold uppercase tracking-wider text-navy-900">Business Profile</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label className="label" htmlFor="shopName">Shop Name *</label><input id="shopName" value={shopName} onChange={(e) => setShopName(e.target.value)} className="input-field" required /></div>
        <div><label className="label" htmlFor="contactName">Primary Contact *</label><input id="contactName" value={name} onChange={(e) => setName(e.target.value)} className="input-field" required /></div>
        <div><label className="label" htmlFor="accountEmail">Account Email</label><input id="accountEmail" type="email" value={profile.user.email} className="input-field bg-slate-50" readOnly /></div>
        <div><label className="label" htmlFor="businessPhone">Business Phone</label><input id="businessPhone" type="tel" value={businessPhone} onChange={(e) => setBusinessPhone(e.target.value)} className="input-field" placeholder="+216 22 345 678" /></div>
        <div><label className="label" htmlFor="city">City</label><input id="city" value={city} onChange={(e) => setCity(e.target.value)} className="input-field" /></div>
        <div><label className="label" htmlFor="address">Business Address</label><input id="address" value={address} onChange={(e) => setAddress(e.target.value)} className="input-field" /></div>
      </div>
      <div><label className="label" htmlFor="specialties">Specialties (comma separated)</label><input id="specialties" value={specialties} onChange={(e) => setSpecialties(e.target.value)} className="input-field" placeholder="Brake systems, engine parts" /></div>
      <div><label className="label" htmlFor="description">Business Description</label><textarea id="description" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className="input-field resize-none" /></div>
      <div className="flex justify-end border-t border-border pt-3"><button type="submit" disabled={saving} className="btn-primary flex items-center gap-2 disabled:opacity-60"><Save size={16} />{saving ? 'Saving…' : 'Save Shop Profile'}</button></div>
    </form>
    <AccountActions
      api={{
        requestStepUp: async (action, password) => (await api.post<{ data: { challengeId: string } }>('/account/step-up/challenge', { action, password })).data,
        changePassword: async (input) => (await api.post<{ data: { message?: string } }>('/account/password/change', input)).data,
        requestClosure: async (input) => (await api.post<{ data: { status: string; blockers?: Array<{ type: string; id: string; status?: string }>; message?: string } }>('/account/closure/request', input)).data,
      }}
      onSessionEnded={handleAccountSessionEnded}
      closureReviewRequired
    />
  </div>;
};

export default SellerProfile;
