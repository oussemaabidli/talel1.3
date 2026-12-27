import { catalogValue } from '../../../../shared/frenchLabels.ts';
import { frenchCatalogText } from '../../../../shared/frenchLabels.ts';
import { frenchLabel } from '../../../../shared/frenchLabels.ts';
import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useClientWorkspace as useStore } from '../../data/useClientWorkspace';
import { clientApiRoutes } from '../../api/client';
import { getClientSessionSnapshot, invalidateClientResource, isClientSessionCurrent, markClientResourceChanged, retryClientResource } from '../../utils/clientDataRuntime';
import { formatTndBudgetRange, normalizeTndAmount, validateRequestBudgetRange } from '../../../../shared/money.ts';
import { StatusBadge, Avatar, EmptyState } from '../../components/ui';
import { clientOfferLabel } from '../../utils/clientOfferLabel';
import { formatDate, formatCurrency } from '../../utils/helpers';
import { isClientResourcePending } from '../../utils/clientDataLoading';
import { parseRequiredVin } from '../../utils/vehicleVin';
import {
  ChevronLeft, Car, Calendar, MapPin, Pencil, X,
  Truck, ArrowRight, Clock, AlertCircle, Box
} from 'lucide-react';
import './ClientRequestDetail.css';

export const ClientRequestDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { requests, offers, clientDataLoadState, clientDataLoadErrors, updateRequest, addToast } = useStore();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [photoUrls, setPhotoUrls] = useState<Array<{ id: string; url: string; kind: 'PART_PHOTO' | 'REGISTRATION_PHOTO'; originalName: string }>>([]);
  const [referenceUnavailable, setReferenceUnavailable] = useState(false);

  const request = requests.find((r) => r.id === id);
  const requestOffers = offers.filter((o) => o.requestId === id);
  const canEdit = request?.status === 'published' && request.offersCount === 0;
  const requestProgress = request ? [
    { label: "Demande publiée", date: request.createdAt, detail: 'Votre demande de pièce a été publiée sur la plateforme.' },
    ...(requestOffers.length > 0 ? [{
      label: `${requestOffers.length} ${requestOffers.length === 1 ? 'offre reçue' : 'offres reçues'}`,
      date: requestOffers.reduce((latest, offer) => offer.createdAt > latest ? offer.createdAt : latest, requestOffers[0].createdAt),
      detail: 'Les offres des vendeurs sont disponibles pour examen.',
    }] : []),
    ...(request.updatedAt !== request.createdAt ? [{ label: "Dernière mise à jour de la demande", date: request.updatedAt, detail: `Statut actuel : ${frenchLabel(request.status)}.` }] : []),
  ] : [];
  useEffect(() => {
    let cancelled = false;
    let urls: string[] = [];
    if (!request || !request.images.length) { setPhotoUrls([]); return; }
    const imageReferences = request.requestImages?.length
      ? request.requestImages
      : request.images.map((imageId) => ({ id: imageId, kind: 'PART_PHOTO' as const, originalName: 'Request photo' }));
    setPhotoUrls([]);
    Promise.allSettled(imageReferences.map(async (image) => {
      const blob = await clientApiRoutes.requestPhoto(request.id, image.id);
      return { ...image, url: URL.createObjectURL(blob) };
    })).then((loaded) => {
      const ready = loaded.flatMap((result) => result.status === 'fulfilled' ? [result.value] : []);
      if (cancelled) ready.forEach((image) => URL.revokeObjectURL(image.url));
      else { urls = ready.map((image) => image.url); setPhotoUrls(ready); }
    });
    return () => { cancelled = true; urls.forEach(URL.revokeObjectURL); };
  }, [request?.id, request?.images.join(','), request?.requestImages?.map((image) => `${image.id}:${image.kind}`).join(',')]);
  const handleEdit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!request) return;
    const form = new FormData(event.currentTarget);
    setSaving(true);
    try {
      const hasNoReference = form.get('referenceUnavailable') === 'on';
      const referenceValue = String(form.get('referenceNumber') ?? '').trim();
      const parsedVin = parseRequiredVin(String(form.get('vin') ?? ''));
      if (!referenceValue && !hasNoReference) { addToast('error', "Saisissez une référence ou cochez « Je ne l’ai pas »."); return; }
      if (!parsedVin.valid) { addToast('error', "Saisissez le VIN de 17 caractères. Les lettres I, O et Q ne sont pas utilisées."); return; }
      const deliveryPhone = String(form.get('deliveryPhone') ?? '').trim();
      const deliveryPhoneDigits = deliveryPhone.replace(/\D/g, '').length;
      if (!/^\+?[0-9()\s.-]+$/.test(deliveryPhone) || deliveryPhoneDigits < 8 || deliveryPhoneDigits > 15) { addToast('error', "Saisissez un numéro de livraison valide de 8 à 15 chiffres."); return; }
      const budgetValidation = validateRequestBudgetRange(String(form.get('minBudget') ?? ''), String(form.get('maxBudget') ?? ''));
      if (!budgetValidation.valid) { addToast('error', budgetValidation.message); return; }
      const session = getClientSessionSnapshot();
      const saved = await clientApiRoutes.editRequest(request.id, { partName: String(form.get('partName')), category: catalogValue(String(form.get('category')).trim()), oemReference: hasNoReference ? null : referenceValue, referenceUnavailable: hasNoReference, vehicleMake: request.vehicle.brand || undefined, vehicleModel: request.vehicle.model || undefined, vehicleYear: request.vehicle.year || undefined, vin: parsedVin.value, deliveryPhone, description: String(form.get('description')), minBudget: budgetValidation.minBudget, maxBudget: budgetValidation.maxBudget });
      if (!isClientSessionCurrent(session)) return;
      updateRequest(request.id, { partName: saved.partName, category: saved.category, vin: saved.vin, deliveryPhone: saved.deliveryPhone, vehicle: { ...request.vehicle, vin: saved.vin }, referenceNumber: saved.oemReference ?? '', referenceUnavailable: saved.referenceUnavailable, description: saved.description, minBudget: normalizeTndAmount(saved.minBudget), maxBudget: normalizeTndAmount(saved.maxBudget), updatedAt: saved.updatedAt });
      markClientResourceChanged('requests');
      invalidateClientResource('offers');
      addToast('success', "Demande mise à jour."); setEditing(false);
    } catch (e) { addToast('error', e instanceof Error ? e.message : "Impossible de mettre à jour la demande."); }
    finally { setSaving(false); }
  };

  if (!request) {
    if (isClientResourcePending(clientDataLoadState.requests)) return <div role="status" className="card mx-auto my-12 max-w-lg p-12 text-center text-sm text-text-secondary">{"Chargement de la demande…"}</div>;
    if (clientDataLoadState.requests === 'error') return <div role="alert" className="card mx-auto my-12 max-w-lg p-8 text-center text-sm text-red-800">{clientDataLoadErrors.requests || "Impossible de charger les demandes."}<button onClick={() => void retryClientResource('requests')} className="ml-2 font-semibold underline">{"Réessayer les demandes"}</button></div>;
    return (
      <div className="card p-12 text-center max-w-lg mx-auto my-12">
        <AlertCircle size={36} className="text-danger mx-auto mb-3" />
        <h2 className="text-lg font-bold text-navy-900">{"Demande introuvable"}</h2>
        <p className="text-xs text-text-secondary mt-1">{"Cette demande de pièce n’existe pas ou a été supprimée."}</p>
        <button onClick={() => navigate('/client/requests')} className="btn-secondary mt-4">
          {"Retour aux demandes"}
        </button>
      </div>
    );
  }

  return (
    <div className="tds-request-detail space-y-8 pb-16">
      <header className="tds-page-banner tds-request-detail__hero">
        <div className="tds-request-detail__hero-inner">
          <button
            type="button"
            onClick={() => navigate('/client/requests')}
            className="tds-request-detail__back tds-page-banner__back"
          >
            <ChevronLeft size={16} aria-hidden="true" /> {"Retour aux demandes"}
          </button>
          <div className="tds-request-detail__hero-content">
            <div className="tds-request-detail__heading">
              <div className="tds-request-detail__eyebrow-row">
                <p className="tds-request-detail__eyebrow">{"Dossier de la demande"}</p>
                <StatusBadge status={request.status} className="tds-request-detail__status" />
              </div>
              <h1>{request.partName}</h1>
              <p className="tds-request-detail__subtitle">{"Consultez les détails du véhicule et de la pièce, les photos et l’activité des fournisseurs."}</p>
            </div>
            <div className="tds-request-detail__actions">
              <span className="tds-request-detail__created"><Calendar size={14} aria-hidden="true" /> {"Créé le"} {formatDate(request.createdAt)}</span>
              {canEdit && <button
                data-guest-action="request"
                type="button"
                aria-expanded={editing}
                aria-controls={editing ? 'request-edit-form' : undefined}
                onClick={() => { setReferenceUnavailable(request.referenceUnavailable === true); setEditing(v => !v); }}
                className={`btn-secondary tds-request-detail__edit-button${editing ? ' is-open' : ''}`}
              >
                {editing ? <X size={14} aria-hidden="true" /> : <Pencil size={14} aria-hidden="true" />}
                {editing ? "Fermer l’éditeur" : "Modifier la demande"}
              </button>}
            </div>
          </div>
        </div>
      </header>

      {editing && canEdit && <form id="request-edit-form" onSubmit={handleEdit} className="card p-5 grid grid-cols-1 sm:grid-cols-2 gap-4"><label className="label">{"Nom de la pièce"}<input name="partName" required defaultValue={request.partName} className="input-field mt-1" /></label><label className="label">{"Catégorie"}<input name="category" required defaultValue={frenchCatalogText(request.category)} className="input-field mt-1" /></label><label className="label">{"VIN du véhicule"}<input name="vin" required defaultValue={request.vin || request.vehicle.vin || ''} className="input-field mt-1 font-mono uppercase" maxLength={17} autoComplete="off" /></label><label className="label">{"Numéro de téléphone de livraison"}<input name="deliveryPhone" required type="tel" autoComplete="tel" maxLength={20} defaultValue={request.deliveryPhone ?? ''} className="input-field mt-1" /></label><div><label className="label">{"OEM / numéro de référence"}<input name="referenceNumber" defaultValue={request.referenceNumber ?? ''} className="input-field mt-1" maxLength={100} required={!referenceUnavailable} disabled={referenceUnavailable} /></label><label className="mt-2 inline-flex items-center gap-2 text-xs text-text-secondary"><input name="referenceUnavailable" type="checkbox" checked={referenceUnavailable} onChange={(event) => setReferenceUnavailable(event.target.checked)} />{"Je n’ai pas le numéro de référence"}</label></div><label className="label">Description<textarea name="description" defaultValue={request.description} className="input-field mt-1" /></label><label className="label">{"Budget minimal"}<input name="minBudget" type="text" inputMode="decimal" maxLength={22} defaultValue={request.minBudget ?? ''} className="input-field mt-1" /></label><label className="label">{"Budget maximal"}<input name="maxBudget" type="text" inputMode="decimal" maxLength={22} defaultValue={request.maxBudget ?? ''} className="input-field mt-1" /></label><div className="sm:col-span-2 flex justify-end"><button disabled={saving} className="btn-primary">{saving?"Enregistrement…":"Enregistrer les modifications"}</button></div></form>}

      <div className="tds-request-detail__overview grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Part dossier */}
      <div className="card p-6 sm:p-8 space-y-6 lg:col-span-8">
        <div>
          <p className="tds-eyebrow">{"Dossier de la demande"}</p>
          <h2 className="mt-1 text-xl font-bold text-navy-900">{"Dossier de la pièce et photos"}</h2>
        </div>
        {/* Top Info Banner */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pb-6 border-b border-border">
          {/* Vehicle info */}
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-accent flex items-center justify-center shrink-0">
              <Car size={20} />
            </div>
            <div>
              <p className="text-[11px] font-bold text-text-tertiary uppercase">{"Véhicule concerné"}</p>
              <p className="text-sm font-bold text-navy-900">
                {request.vehicle.brand} {request.vehicle.model}{request.vehicle.year ? ` (${request.vehicle.year})` : ''}
              </p>
              <p className="text-xs text-text-secondary">{request.vehicle.engine}</p>
              {(request.vin || request.vehicle.vin) && <p className="mt-1 break-all font-mono text-[11px] text-text-secondary">VIN: {request.vin || request.vehicle.vin}</p>}
            </div>
          </div>

          {/* Part info */}
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
              <Box size={20} />
            </div>
            <div>
              <p className="text-[11px] font-bold text-text-tertiary uppercase">{"Pièce demandée"}</p>
              <p className="text-sm font-bold text-navy-900">{request.partName}</p>
              <p className="text-xs text-text-secondary">
                {frenchCatalogText(request.category)} {"• État"} <span className="capitalize font-semibold">{frenchLabel(request.condition)}</span>
              </p>
            </div>
          </div>

          {/* Budget & Location */}
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-green-50 text-primary flex items-center justify-center shrink-0">
              <MapPin size={20} />
            </div>
            <div>
              <p className="text-[11px] font-bold text-text-tertiary uppercase">{"Budget et région"}</p>
              <p className="text-sm font-bold text-navy-900">{formatTndBudgetRange(request.minBudget, request.maxBudget)}</p>
              <p className="text-xs text-text-secondary">
                {[request.governorate, request.location].filter(Boolean).join(' • ')} {"• Qté"} {request.quantity} ({frenchLabel(request.deliveryMethod)})
              </p>
              {request.deliveryPhone && <p className="mt-1 text-xs text-text-secondary">{"Téléphone de livraison :"} <span className="font-semibold text-text-primary">{request.deliveryPhone}</span></p>}
            </div>
          </div>
        </div>

        {photoUrls.length > 0 && <section aria-label={"Photos de la demande"}>
          <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-navy-900">{"Photos de la demande"}</h3>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
            {photoUrls.map((image, index) => <a key={image.id} href={image.url} target="_blank" rel="noreferrer" className="overflow-hidden rounded-xl border border-border bg-surface-secondary">
              <img src={image.url} alt={`${image.kind === 'REGISTRATION_PHOTO' ? 'Carte Grise' : 'Part'} photo ${index + 1}`} loading="lazy" className="h-36 w-full object-cover" />
              <p className="px-2 py-1.5 text-[11px] font-semibold text-text-secondary">{image.kind === 'REGISTRATION_PHOTO' ? 'Carte Grise' : "Photo de la pièce"}</p>
            </a>)}
          </div>
        </section>}

        {/* Description & Reference */}
        <div>
          <h3 className="text-xs font-bold text-navy-900 uppercase tracking-wider mb-2">
            {"Description et notes"}
          </h3>
          <p className="text-sm text-text-primary leading-relaxed bg-surface-secondary p-4 rounded-xl border border-border">
            {request.description}
          </p>
          {request.referenceNumber ? (
            <p className="text-xs text-text-secondary mt-2">
              <span className="font-semibold text-navy-900">{"Référence / OEM :"}</span> {request.referenceNumber}
            </p>
          ) : request.referenceUnavailable ? <p className="text-xs text-text-secondary mt-2"><span className="font-semibold text-navy-900">{"Référence / OEM :"}</span> {"Le client n’en a pas"}</p> : null}
          {request.additionalRequirements && (
            <p className="text-xs text-text-secondary mt-1">
              <span className="font-semibold text-navy-900">{"Notes particulières :"}</span> {request.additionalRequirements}
            </p>
          )}
        </div>
      </div>

      <aside className="tds-request-timeline card p-6 space-y-5 lg:col-span-4" aria-labelledby="request-progress-heading">
        <div>
          <p className="tds-eyebrow">{"Activité de la plateforme"}</p>
          <h2 id="request-progress-heading" className="mt-1 text-xl font-bold text-navy-900">{"Suivi des étapes"}</h2>
        </div>
        <ol className="tds-request-timeline__list">
          {requestProgress.map((event, index) => <li key={`${event.label}-${event.date}`} className="tds-request-timeline__event">
            <span className={`tds-request-timeline__marker${index === requestProgress.length - 1 ? ' is-current' : ''}`} aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-navy-900">{event.label}</p>
              <time className="tds-request-timeline__date" dateTime={event.date}>{formatDate(event.date)}</time>
              <p className="mt-1 text-xs leading-relaxed text-text-secondary">{event.detail}</p>
            </div>
          </li>)}
        </ol>
      </aside>
      </div>

      {/* Received Offers Section */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-navy-900">
              {"Offres du vendeur ("}{requestOffers.length})
            </h2>
            <p className="text-xs text-text-secondary">
              {"Consultez les offres des fournisseurs de pièces automobiles vérifiés. La protection des paiements n’est pas activée sur la plateforme."}
            </p>
          </div>
        </div>

        {isClientResourcePending(clientDataLoadState.offers) ? <div role="status" className="card p-10 text-center text-sm text-text-secondary">{"Chargement des offres…"}</div> : clientDataLoadState.offers === 'error' ? <div role="alert" className="card border border-red-200 bg-red-50 p-6 text-sm text-red-800">{clientDataLoadErrors.offers || "Impossible de charger les offres."}<button onClick={() => void retryClientResource('offers')} className="ml-2 underline">{"Réessayer les offres"}</button></div> : requestOffers.length === 0 ? (
          <div className="card p-12 text-center">
            <Clock size={36} className="text-slate-300 mx-auto mb-3" />
            <h3 className="text-sm font-bold text-navy-900">{"En attente des offres des fournisseurs"}</h3>
            <p className="text-xs text-text-secondary max-w-sm mx-auto mt-1">
              {"Les fournisseurs de notre réseau ont été informés de votre demande. Vous pourrez consulter leurs devis dès réception."}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {requestOffers.map((offer) => (
              <div
                key={offer.id}
                className="card p-5 hover:shadow-md transition-all flex flex-col justify-between border-slate-200 group"
              >
                <div>
                  {/* Seller Header */}
                  <div className="flex items-start justify-between gap-3 pb-3 border-b border-border">
                    <div className="flex items-center gap-2.5">
                      <Avatar name={clientOfferLabel(offer, offers)} size="sm" />
                      <div>
                        <p className="text-xs font-bold text-navy-900">{clientOfferLabel(offer, offers)}</p>
                      </div>
                    </div>
                    <StatusBadge status={offer.status} />
                  </div>

                  {/* Part Details */}
                  <div className="mt-3 space-y-1.5">
                    <div className="flex items-baseline justify-between">
                      <h4 className="text-sm font-bold text-navy-900">{offer.partName}</h4>
                      <span className="text-base font-extrabold text-navy-900">
                        {formatCurrency(offer.price)}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2 text-[11px] text-text-secondary pt-1">
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 font-medium">
                        {"Marque :"} {offer.partBrand}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 font-medium capitalize">
                        {frenchLabel(offer.condition)}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-green-50 text-green-700 font-medium">
                        {"Garantie :"} {frenchLabel(offer.warranty)}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 font-medium">
                        {frenchLabel(offer.availability)}
                      </span>
                    </div>

                    <p className="text-xs text-text-secondary line-clamp-2 mt-2">
                      {offer.description}
                    </p>
                  </div>
                </div>

                {/* Footer Actions */}
                <div className="mt-5 pt-3 border-t border-border flex items-center justify-between">
                  <div className="text-[11px] text-text-tertiary flex items-center gap-1">
                    <Truck size={13} />
                    <span>{"Livraison :"} {offer.deliveryCost === 0 ? "Gratuit" : `${offer.deliveryCost} TND`} ({frenchLabel(offer.deliveryTime)})</span>
                  </div>

                  <button
                    onClick={() => navigate(`/client/offers/${offer.id}`)}
                    className="btn-accent text-xs py-2 px-3.5"
                  >
                    {"Voir l’offre"} <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default ClientRequestDetail;

