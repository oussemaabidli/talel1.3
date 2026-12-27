import { frenchLabel } from '../../../../shared/frenchLabels.ts';
import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useClientWorkspace as useStore } from '../../data/useClientWorkspace';
import { useStore as authenticatedStore } from '../../store/useStore';
import { clientApiRoutes } from '../../api/client';
import { getClientSessionSnapshot, invalidateClientResource, isClientSessionCurrent, markClientResourceChanged } from '../../utils/clientDataRuntime';
import { StatusBadge, Avatar, ConfirmModal } from '../../components/ui';
import { formatCurrency, formatDate } from '../../utils/helpers';
import { isClientResourcePending } from '../../utils/clientDataLoading';
import { retryClientResource } from '../../utils/clientDataRuntime';
import { clientOfferLabel } from '../../utils/clientOfferLabel';
import {
  ChevronLeft, CheckCircle2, XCircle, ShieldCheck,
  Truck, Clock, Tag, Box, Car, AlertCircle, HelpCircle
} from 'lucide-react';

export const ClientOfferDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { offers, requests, clientDataLoadState, clientDataLoadErrors, addToast } = useStore();

  const [isAcceptModalOpen, setIsAcceptModalOpen] = useState(false);
  const [isRejectModalOpen, setIsRejectModalOpen] = useState(false);

  const offer = offers.find((o) => o.id === id);
  const parentRequest = requests.find((r) => r.id === offer?.requestId);
  const requestStatus = parentRequest?.status ?? offer?.request?.status;
  const vehicle = parentRequest?.vehicle ?? offer?.request?.vehicle;

  if (!offer) {
    if (isClientResourcePending(clientDataLoadState.offers)) return <div role="status" className="card mx-auto my-12 max-w-lg p-12 text-center text-sm text-text-secondary">{"Chargement de l’offre…"}</div>;
    if (clientDataLoadState.offers === 'error') return <div role="alert" className="card mx-auto my-12 max-w-lg p-8 text-center text-sm text-red-800">{clientDataLoadErrors.offers || "Impossible de charger les offres."}<button onClick={() => void retryClientResource('offers')} className="ml-2 font-semibold underline">{"Réessayer les offres"}</button></div>;
    return (
      <div className="card p-12 text-center max-w-lg mx-auto my-12">
        <AlertCircle size={36} className="text-danger mx-auto mb-3" />
        <h2 className="text-lg font-bold text-navy-900">{"Offre introuvable"}</h2>
        <p className="text-xs text-text-secondary mt-1">{"Cette offre n’existe pas ou a expiré."}</p>
        <button onClick={() => navigate('/client/offers')} className="btn-secondary mt-4">
          {"Retour aux offres"}
        </button>
      </div>
    );
  }

  const handleConfirmAccept = async () => {
    const session = getClientSessionSnapshot();
    try { const createdOrder = await clientApiRoutes.acceptOffer(offer.id); if (!isClientSessionCurrent(session)) return; invalidateClientResource('offers'); invalidateClientResource('orders'); invalidateClientResource('requests'); addToast('success', `Offre acceptée. La commande ${createdOrder.id} a été créée.`); window.location.assign('/client/orders'); }
    catch (e) { addToast('error', e instanceof Error ? e.message : "Impossible d’accepter cette offre."); setIsAcceptModalOpen(false); }
  };

  const handleConfirmReject = async () => {
    const session = getClientSessionSnapshot();
    try { const rejected = await clientApiRoutes.rejectOffer(offer.id); if (!isClientSessionCurrent(session)) return; authenticatedStore.getState().updateOfferStatus(rejected.id, String(rejected.status).toLowerCase() as any); markClientResourceChanged('offers'); addToast('info', "Offre refusée."); setIsRejectModalOpen(false); }
    catch (e) { addToast('error', e instanceof Error ? e.message : "Impossible de refuser cette offre."); setIsRejectModalOpen(false); }
  };

  const totalAmount = offer.price * offer.quantity + offer.deliveryCost;
  const offerLabel = clientOfferLabel(offer, offers);
  const offerExpired = offer.expiresAt ? new Date(offer.expiresAt).getTime() <= Date.now() : false;
  const requestCanSelectOffer = ['published', 'offers_received'].includes(requestStatus ?? '');
  const canSelectOffer = offer.status === 'pending' && !offerExpired && requestCanSelectOffer;

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-16">
      {/* Header */}
      <div className="tds-page-banner">
        <button
          onClick={() => navigate('/client/offers')}
          className="tds-page-banner__back text-xs font-semibold flex items-center gap-1 mb-2 transition-colors"
        >
          <ChevronLeft size={16} /> {"Retour aux offres"}
        </button>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-extrabold text-navy-900">
              {offer.partName}
            </h1>
            <StatusBadge status={offer.status} />
          </div>
          <span className="text-xs text-text-secondary">
            {"Reçu"} {formatDate(offer.createdAt)}
          </span>
        </div>
        {offer.expiresAt && <p className="mt-1 text-xs text-text-secondary">{offerExpired ? "Expiré" : "Valable jusqu’au"} {formatDate(offer.expiresAt)}</p>}
        {offer.status === 'pending' && requestStatus === 'offer_accepted' && <p className="mt-2 rounded-lg bg-blue-50 p-3 text-xs text-blue-900">{"Une offre a déjà été acceptée pour cette demande. Vous pouvez consulter cette offre, mais pas la sélectionner."}</p>}
      </div>

      {/* Main Grid: Offer Details & Price Checkout Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column (8 cols): Offer details & Seller info */}
        <div className="lg:col-span-8 space-y-6">
          {/* Supplier Card */}
          <div className="card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <Avatar name={offerLabel} size="lg" />
              <div>
                <h2 className="text-base font-bold text-navy-900">{offerLabel}</h2>
              </div>
            </div>

          </div>

          {/* Part Specifications */}
          <div className="card p-6 space-y-4">
            <h3 className="text-sm font-bold text-navy-900 uppercase tracking-wider pb-2 border-b border-border">
              {"Caractéristiques de la pièce"}
            </h3>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <span className="text-text-tertiary">{"Nom de la pièce"}</span>
                <p className="font-bold text-navy-900 mt-0.5">{offer.partName}</p>
              </div>
              <div>
                <span className="text-text-tertiary">{"Marque"}</span>
                <p className="font-bold text-navy-900 mt-0.5">{offer.partBrand}</p>
              </div>
              <div>
                <span className="text-text-tertiary">{"Numéro de référence"}</span>
                <p className="font-bold text-navy-900 mt-0.5">{offer.referenceNumber || "Norme OEM"}</p>
              </div>
              <div>
                <span className="text-text-tertiary">{"État"}</span>
                <p className="font-bold text-navy-900 mt-0.5 capitalize">{frenchLabel(offer.condition)}</p>
              </div>
              <div>
                <span className="text-text-tertiary">{"Garantie"}</span>
                <p className="font-bold text-green-700 mt-0.5">{frenchLabel(offer.warranty)}</p>
              </div>
              <div>
                <span className="text-text-tertiary">{"État du stock"}</span>
                <p className="font-bold text-accent mt-0.5">{frenchLabel(offer.availability)}</p>
              </div>
            </div>

            <div className="pt-3 border-t border-border">
              <span className="text-xs font-semibold text-text-tertiary">{"Description du vendeur et notes sur la garantie"}</span>
              <p className="text-xs text-text-primary mt-1.5 leading-relaxed bg-surface-secondary p-3.5 rounded-xl border border-border">
                {offer.description}
              </p>
            </div>
          </div>

          {/* Target Vehicle Reference */}
          {vehicle && (
            <div className="card p-5 bg-slate-50 border-slate-200">
              <div className="flex items-center gap-2 text-xs font-bold text-navy-900 mb-2">
                <Car size={16} className="text-accent" />
                {"Informations sur le véhicule concerné"}
              </div>
              <p className="text-xs text-text-secondary">
                {"Ce devis répond à votre demande pour"}{' '}
                <span className="font-semibold text-navy-900">
                  {[vehicle.brand, vehicle.model].filter(Boolean).join(' ')}{vehicle.year ? ` (${vehicle.year})` : ''}{vehicle.engine ? ` - ${vehicle.engine}` : ''}
                </span>.
              </p>
            </div>
          )}
        </div>

        {/* Right Column (4 cols): Pricing Breakdown & Action Buttons */}
        <div className="lg:col-span-4 space-y-6">
          <div className="card p-6 border-slate-300 shadow-sm space-y-4">
            <h3 className="text-sm font-bold text-navy-900">{"Détail des prix"}</h3>

            <div className="space-y-2.5 text-xs pb-4 border-b border-border">
              <div className="flex justify-between text-text-secondary">
                <span>{"Prix de la pièce ("}{formatCurrency(offer.price)} × {offer.quantity}):</span>
                <span className="font-bold text-navy-900">{formatCurrency(offer.price * offer.quantity)}</span>
              </div>
              <div className="flex justify-between text-text-secondary">
                <span>{"Livraison ("}{frenchLabel(offer.deliveryTime)}):</span>
                <span className="font-bold text-navy-900">
                  {offer.deliveryCost === 0 ? "Gratuit" : formatCurrency(offer.deliveryCost)}
                </span>
              </div>
              <div className="flex justify-between text-text-secondary">
                <span>{"Protection des paiements sur la plateforme :"}</span>
                <span className="font-semibold text-slate-600">{"Non activé"}</span>
              </div>
            </div>

            <div className="flex justify-between items-baseline pt-1">
              <span className="text-sm font-bold text-navy-900">{"Montant total :"}</span>
              <span className="text-2xl font-extrabold text-navy-900">
                {formatCurrency(totalAmount)}
              </span>
            </div>

            {/* Actions */}
            {canSelectOffer || (offer.status === 'pending' && !offerExpired && !requestCanSelectOffer && requestStatus === 'offer_accepted') ? (
              <div className="space-y-2.5 pt-2">
                {canSelectOffer && <button
                  data-guest-action="general"
                  onClick={() => setIsAcceptModalOpen(true)}
                  className="w-full btn-primary py-3 rounded-xl font-bold flex items-center justify-center gap-2 shadow"
                >
                  <CheckCircle2 size={18} /> {"Accepter l’offre"}
                </button>}

                {requestCanSelectOffer && <button
                  data-guest-action="general"
                  onClick={() => setIsRejectModalOpen(true)}
                  className="w-full btn-secondary text-xs py-2.5 text-danger hover:bg-red-50 flex items-center justify-center gap-1.5"
                >
                  <XCircle size={15} /> {"Refuser l’offre"}
                </button>}
                {!requestCanSelectOffer && <p className="rounded-lg bg-blue-50 p-3 text-xs text-blue-900">{"Une offre a déjà été acceptée pour cette demande. Une autre ne peut pas être sélectionnée."}</p>}
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-surface-secondary text-center">
                <p className="text-xs font-bold capitalize text-navy-900">
                  {offerExpired ? "Cette offre a expiré." : `Statut de l’offre : ${frenchLabel(offer.status)}.`}
                </p>
              </div>
            )}

            {/* Protection Notice */}
            <div className="p-3 bg-blue-50/60 rounded-xl border border-blue-100 text-[11px] text-blue-900 flex items-start gap-2">
              <ShieldCheck size={16} className="text-accent shrink-0 mt-0.5" />
                <span>{"Les détails sont disponibles dans Mes commandes. Le traitement et la protection des paiements ne sont pas activés."}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Accept Confirmation Modal */}
      <ConfirmModal
        isOpen={isAcceptModalOpen}
        onClose={() => setIsAcceptModalOpen(false)}
        onConfirm={handleConfirmAccept}
        title={"Confirmer l’acceptation de l’offre"}
        message={`Sélectionner ${offerLabel} pour ${formatCurrency(totalAmount)} et créer une commande ? Aucun paiement ne sera traité. Les autres offres de cette demande seront clôturées.`}
        confirmText={"Sélectionner l’offre"}
        variant="primary"
      />

      {/* Reject Confirmation Modal */}
      <ConfirmModal
        isOpen={isRejectModalOpen}
        onClose={() => setIsRejectModalOpen(false)}
        onConfirm={handleConfirmReject}
        title={"Refuser l’offre du fournisseur"}
        message={"Voulez-vous refuser ce devis ? Le vendeur en sera informé."}
        confirmText={"Refuser l’offre"}
        variant="danger"
      />

    </div>
  );
};

export default ClientOfferDetail;

