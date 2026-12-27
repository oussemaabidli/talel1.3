import { useSellerWorkspaceReads } from '../../data/useSellerWorkspaceReads';
import React, { useEffect, useState } from 'react';
import { Avatar } from '../../components/ui';
import { Save } from 'lucide-react';
import { api, ApiError } from '../../api/client';
import { useStore } from '../../store/useStore';
import { AccountActions } from '@talel/design-system';
import { centralAuthUrl } from '../../../../shared/unifiedAuth';

type Profile = { name: string; shopName: string; description: string; address: string | null; city: string | null; specialties: string[]; businessPhone: string | null; user: { email: string; phone: string | null } };

export const SellerProfile: React.FC = () => {
  const reads = useSellerWorkspaceReads();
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
      const result = await reads.get<{ data: Profile }>('/seller/profile');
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
      setLoadError(error instanceof ApiError ? error.message : 'Impossible de charger le profil vendeur.');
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
      addToast('success', "Profil de la boutique mis à jour");
    } catch (error) {
      addToast('error', error instanceof ApiError ? error.message : "Impossible d’enregistrer le profil vendeur.");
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

  if (loading) return <div className="card mx-auto max-w-4xl p-8 text-sm text-text-secondary">{"Chargement du profil vendeur…"}</div>;
  if (!profile) return <div className="card mx-auto max-w-4xl p-8"><p role="alert" className="text-sm text-danger">{loadError}</p><button className="btn-secondary mt-4" onClick={() => void loadProfile()}>{"Réessayer"}</button></div>;

  return <div className="mx-auto max-w-4xl space-y-6 pb-16">
    <div><h1 className="text-2xl font-extrabold text-navy-900">{"Profil et paramètres de la boutique"}</h1><p className="text-sm text-text-secondary">{"Gérez le profil professionnel enregistré par Talel."}</p></div>
    {loadError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{loadError}</p>}
    <div className="card flex flex-col items-center gap-5 p-6 sm:flex-row"><Avatar name={profile.shopName} size="lg" className="h-16 w-16 text-xl" /><div className="flex-1 text-center sm:text-left"><div className="flex items-center gap-2"><h2 className="text-lg font-bold text-navy-900">{profile.shopName}</h2><span className="badge badge-success">{"Vérifié automatiquement"}</span></div><p className="mt-1 text-xs text-text-secondary">{profile.city ? `${profile.city}, Tunisie` : "Tunisie"} · {profile.user.email}</p></div></div>
      <form data-guest-action="general" onSubmit={handleSave} className="card space-y-6 p-6 sm:p-8">
      <h3 className="border-b border-border pb-2 text-sm font-bold uppercase tracking-wider text-navy-900">{"Profil de l’entreprise"}</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label className="label" htmlFor="shopName">{"Nom de la boutique *"}</label><input id="shopName" value={shopName} onChange={(e) => setShopName(e.target.value)} className="input-field" required /></div>
        <div><label className="label" htmlFor="contactName">{"Contact principal *"}</label><input id="contactName" value={name} onChange={(e) => setName(e.target.value)} className="input-field" required /></div>
        <div><label className="label" htmlFor="accountEmail">{"E-mail du compte"}</label><input id="accountEmail" type="email" value={profile.user.email} className="input-field bg-slate-50" readOnly /></div>
        <div><label className="label" htmlFor="businessPhone">{"Téléphone professionnel"}</label><input id="businessPhone" type="tel" value={businessPhone} onChange={(e) => setBusinessPhone(e.target.value)} className="input-field" placeholder="+216 22 345 678" /></div>
        <div><label className="label" htmlFor="city">{"Ville"}</label><input id="city" value={city} onChange={(e) => setCity(e.target.value)} className="input-field" /></div>
        <div><label className="label" htmlFor="address">{"Adresse professionnelle"}</label><input id="address" value={address} onChange={(e) => setAddress(e.target.value)} className="input-field" /></div>
      </div>
      <div><label className="label" htmlFor="specialties">{"Spécialités (séparées par des virgules)"}</label><input id="specialties" value={specialties} onChange={(e) => setSpecialties(e.target.value)} className="input-field" placeholder={"Systèmes de freinage, pièces moteur"} /></div>
      <div><label className="label" htmlFor="description">{"Description professionnelle"}</label><textarea id="description" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className="input-field resize-none" /></div>
        <div className="flex justify-end border-t border-border pt-3"><button type="submit" data-guest-action="general" disabled={saving} className="btn-primary flex items-center gap-2 disabled:opacity-60"><Save size={16} />{saving ? "Enregistrement…" : "Enregistrer le profil de la boutique"}</button></div>
    </form>
      <div data-guest-action="general"><AccountActions
      api={{
        requestStepUp: async (action, password) => (await api.post<{ data: { challengeId: string } }>('/account/step-up/challenge', { action, password })).data,
        changePassword: async (input) => (await api.post<{ data: { message?: string } }>('/account/password/change', input)).data,
        requestClosure: async (input) => (await api.post<{ data: { status: string; blockers?: Array<{ type: string; id: string; status?: string }>; message?: string } }>('/account/closure/request', input)).data,
      }}
      onSessionEnded={handleAccountSessionEnded}
      closureReviewRequired
      /></div>
  </div>;
};

export default SellerProfile;
