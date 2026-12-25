import React, { useEffect, useState } from 'react';
import { LoaderCircle, ShieldCheck } from 'lucide-react';
import { Modal } from './ui';
import { getHostRegistration, type HostRegistration } from '../api/host';

type Props = {
  userId: string;
  role: 'CLIENT' | 'SELLER';
  onClose: () => void;
};

const fieldValue = (value: unknown) => {
  if (value === null || value === undefined || value === '') return 'Not provided';
  if (Array.isArray(value)) return value.length ? value.map((item) => item && typeof item === 'object' ? JSON.stringify(item) : String(item)).join(', ') : 'Not provided';
  if (typeof value === 'object') return JSON.stringify(value, null, 2);
  return String(value);
};

const Field: React.FC<{ label: string; value: unknown; wide?: boolean }> = ({ label, value, wide }) => (
  <div className={wide ? 'sm:col-span-2' : ''}>
    <dt className="text-xs font-semibold text-text-secondary">{label}</dt>
    <dd className="mt-1 break-words whitespace-pre-wrap text-sm text-navy-900">{fieldValue(value)}</dd>
  </div>
);

export const RegistrationDetailsModal: React.FC<Props> = ({ userId, role, onClose }) => {
  const [registration, setRegistration] = useState<HostRegistration | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    void getHostRegistration(userId)
      .then((details) => { if (active) setRegistration(details); })
      .catch((requestError: unknown) => { if (active) setError(requestError instanceof Error ? requestError.message : "Impossible de charger les détails de l’inscription."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId]);

  const profile = registration?.profile;
  const client = registration?.clientProfile;

  return (
    <Modal isOpen onClose={onClose} title={`${role === 'SELLER' ? 'Inscription du vendeur' : 'Inscription du client'}`} maxWidth="max-w-3xl">
      {loading ? <div className="flex items-center gap-2 py-8 text-sm text-text-secondary"><LoaderCircle className="animate-spin" size={18} /> {"Chargement de l’inscription…"}</div> : null}
      {!loading && !registration ? <p role="alert" className="text-sm text-danger">{error || "Détails de l’inscription introuvables."}</p> : null}
      {registration ? (
        <div className="max-h-[75vh] space-y-6 overflow-y-auto pr-1">
          {error ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}
          <section>
            <h4 className="mb-3 text-sm font-bold text-navy-900">{"Compte"}</h4>
            <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label={"E-mail"} value={registration.email} />
              <Field label={"Téléphone"} value={registration.phone} />
              <Field label={"Inscrit"} value={new Date(registration.createdAt).toLocaleString('fr-TN')} />
              <Field label={"Statut du compte"} value={registration.isActive ? 'Active' : 'Suspended'} />
            </dl>
          </section>

          {role === 'CLIENT' && client ? (
            <section className="border-t border-border pt-5">
              <h4 className="mb-3 text-sm font-bold text-navy-900">{"Détails de l’inscription du client"}</h4>
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label={"Nom complet"} value={client.name} />
                <Field label={"Téléphone"} value={client.phone} />
                <Field label={"Adresse"} value={client.address} wide />
                <Field label={"Ville"} value={client.city} />
                <Field label={"Véhicules enregistrés"} value={client.vehicles} wide />
              </dl>
            </section>
          ) : null}

          {role === 'SELLER' && profile ? (
            <section className="border-t border-border pt-5">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h4 className="text-sm font-bold text-navy-900">{"Inscription de l’entreprise vendeuse"}</h4>
                <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2.5 py-1 text-xs font-semibold text-green-700"><ShieldCheck size={14} /> {"Vérifié automatiquement"}</span>
              </div>
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label={"Nom du contact"} value={profile.name} />
                <Field label={"Raison sociale"} value={profile.legalName} />
                <Field label={"Nom commercial"} value={profile.commercialName} />
                <Field label={"Nom de la boutique"} value={profile.shopName} />
                <Field label={"Forme juridique"} value={profile.legalForm} />
                <Field label={"Numéro RNE"} value={profile.rneNumber} />
                <Field label={"Identifiant fiscal"} value={profile.taxIdentifier} />
                <Field label={"Adresse de l’entreprise"} value={profile.address} />
                <Field label={"Gouvernorat"} value={profile.governorate} />
                <Field label={"Ville"} value={profile.city} />
                <Field label={"Code postal"} value={profile.postalCode} />
                <Field label={"Téléphone professionnel"} value={profile.businessPhone} />
                <Field label={"E-mail professionnel"} value={profile.businessEmail} />
                <Field label={"Site web"} value={profile.website} />
                <Field label={"Catégories de pièces"} value={profile.categories} wide />
                <Field label={"Produits vendus"} value={profile.productsSold} />
                <Field label={"Type de vente"} value={profile.salesType} />
                <Field label={"Localisation de l’entreprise"} value={profile.locationType} />
                <Field label={"Années d’expérience"} value={profile.experienceYears} />
                <Field label={"Horaires d’ouverture"} value={profile.businessHours} />
                <Field label={"Marques automobiles prises en charge"} value={profile.supportedMakes} wide />
                <Field label={"Spécialités"} value={profile.specialties} wide />
                <Field label={"Conditions de paiement"} value={profile.paymentTerms} wide />
                <Field label={"Description de l’entreprise"} value={profile.description} wide />
              </dl>
            </section>
          ) : null}

          <div className="flex justify-end border-t border-border pt-4"><button className="btn-secondary" onClick={onClose}>{"Fermer"}</button></div>
        </div>
      ) : null}
    </Modal>
  );
};

export default RegistrationDetailsModal;
