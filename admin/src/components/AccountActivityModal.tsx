import { frenchLabel } from '../../../shared/frenchLabels.ts';
import { frenchCatalogText } from '../../../shared/frenchLabels.ts';
import React, { useEffect, useMemo, useState } from 'react';
import { PackageCheck, Search, X } from 'lucide-react';
import { Modal, StatusBadge } from './ui';
import { getHostAccountActivity, type HostAccountActivity, type HostActivityOrder, type HostActivityRequest } from '../api/host';
import { formatCurrency, formatDateTime, getStatusLabel } from '../utils/helpers';

type AccountRole = 'CLIENT' | 'SELLER';
type ActivityTab = 'requests' | 'orders';
type Selection = { kind: 'request'; item: HostActivityRequest } | { kind: 'order'; item: HostActivityOrder };

interface AccountActivityModalProps {
  userId: string;
  role: AccountRole;
  accountName: string;
  onClose: () => void;
}

const detailRow = (label: string, value: React.ReactNode) => (
  <div className="flex flex-col gap-1 border-b border-border/70 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
    <dt className="text-xs font-semibold text-text-secondary">{label}</dt>
    <dd className="max-w-2xl break-words text-sm text-navy-900 sm:text-right">{value === null || value === undefined || value === '' ? '—' : value}</dd>
  </div>
);

const formatActivityCurrency = (amount: string) => formatCurrency(Number(amount));

const RequestDetails: React.FC<{ request: HostActivityRequest }> = ({ request }) => (
  <section className="rounded-xl border border-border bg-surface-secondary/35 p-4 sm:p-5" aria-label={`Détails de la demande ${request.id}`}>
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
      <div>
        <p className="text-[11px] font-bold uppercase tracking-wide text-text-secondary">{"Détails de la demande"}</p>
        <h3 className="mt-1 text-lg font-bold text-navy-900">{request.partName}</h3>
        <p className="mt-1 font-mono text-xs text-text-secondary">{request.id}</p>
      </div>
      <StatusBadge status={request.status} />
    </div>
    <dl className="mt-1">
      {detailRow("Catégorie", frenchCatalogText(request.category))}
      {detailRow("Véhicule", [request.vehicleYear, request.vehicleMake, request.vehicleModel, request.vehicleEngine].filter(Boolean).join(' ') || 'Non précisé')}
      {detailRow("Référence", request.referenceNumber)}
      {detailRow("État / quantité", `${getStatusLabel(request.condition)} · ${request.quantity}`)}
      {detailRow('Budget', request.minBudget !== null || request.maxBudget !== null
        ? `${request.minBudget === null ? 'Sans minimum' : formatActivityCurrency(request.minBudget)} – ${request.maxBudget === null ? 'Sans maximum' : formatActivityCurrency(request.maxBudget)}`
        : 'Non précisé')}
      {detailRow("Livraison", [frenchLabel(request.deliveryMethod ?? 'unknown'), request.location].filter(Boolean).join(' · '))}
      {detailRow("offres reçues", request.offersCount)}
      {detailRow("Créé le", formatDateTime(request.createdAt))}
      {detailRow("Dernière mise à jour", formatDateTime(request.updatedAt))}
      {detailRow('Description', request.description)}
      {request.cancellationReason ? detailRow("Motif d’annulation", request.cancellationReason) : null}
    </dl>
    {request.sellerOffer ? (
      <div className="mt-5 rounded-lg border border-accent/20 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><p className="text-[11px] font-bold uppercase tracking-wide text-text-secondary">{"Offre du vendeur"}</p><p className="mt-1 text-sm font-bold text-navy-900">{"Offre"} {request.sellerOffer.id}</p></div>
          <StatusBadge status={request.sellerOffer.status} />
        </div>
        <dl className="mt-2">
          {detailRow("Pièce proposée", `${request.sellerOffer.partName}${request.sellerOffer.brand ? ` · ${request.sellerOffer.brand}` : ''}`)}
          {detailRow("Référence de l’offre", request.sellerOffer.referenceNumber)}
          {detailRow("Prix / quantité", `${formatActivityCurrency(request.sellerOffer.price)} · ${request.sellerOffer.quantity}`)}
          {detailRow("Frais de livraison", formatActivityCurrency(request.sellerOffer.deliveryCost))}
          {detailRow("Garantie", request.sellerOffer.warranty)}
          {detailRow("Livraison estimée", request.sellerOffer.estimatedDelivery)}
          {detailRow("Envoyé le", formatDateTime(request.sellerOffer.createdAt))}
          {detailRow("Description de l’offre", request.sellerOffer.description)}
        </dl>
      </div>
    ) : null}
  </section>
);

const OrderDetails: React.FC<{ order: HostActivityOrder }> = ({ order }) => (
  <section className="rounded-xl border border-border bg-surface-secondary/35 p-4 sm:p-5" aria-label={`Détails de la commande ${order.id}`}>
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
      <div>
        <p className="text-[11px] font-bold uppercase tracking-wide text-text-secondary">{"Détails de la commande"}</p>
        <h3 className="mt-1 text-lg font-bold text-navy-900">{order.partName}</h3>
        <p className="mt-1 font-mono text-xs text-text-secondary">{order.id}</p>
      </div>
      <StatusBadge status={order.status} />
    </div>
    <dl className="mt-1">
      {detailRow("Demande associée", <span className="font-mono">{order.requestId}</span>)}
      {detailRow("État de la demande", <StatusBadge status={order.requestStatus} />)}
      {detailRow("Pièce / marque", [order.partName, order.partBrand].filter(Boolean).join(' · '))}
      {detailRow("Référence", order.referenceNumber)}
      {detailRow("État / quantité", `${getStatusLabel(order.condition)} · ${order.quantity}`)}
      {detailRow("Prix de l’article", formatActivityCurrency(order.price))}
      {detailRow("Frais de livraison", formatActivityCurrency(order.deliveryCost))}
      {detailRow("Total de la commande", <strong className="font-bold">{formatActivityCurrency(order.totalAmount)}</strong>)}
      {detailRow("Livraison", [order.deliveryMethod, order.location].filter(Boolean).join(' · '))}
      {detailRow('Client', order.clientName)}
      {detailRow("Vendeur", `${order.sellerShop} · ${order.sellerName}`)}
      {detailRow("Créé le", formatDateTime(order.createdAt))}
      {detailRow("Dernière mise à jour", formatDateTime(order.updatedAt))}
    </dl>
  </section>
);

export const AccountActivityModal: React.FC<AccountActivityModalProps> = ({ userId, role, accountName, onClose }) => {
  const [activity, setActivity] = useState<HostAccountActivity | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<ActivityTab>('requests');
  const [selection, setSelection] = useState<Selection | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void getHostAccountActivity(userId, role).then((result) => {
      if (active) setActivity(result);
    }).catch((caught: unknown) => {
      if (active) setError(caught instanceof Error ? caught.message : "Impossible de charger l’activité du compte.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [role, userId]);

  const requests = useMemo(() => {
    const unique = new Map<string, HostActivityRequest>();
    for (const request of activity?.requests ?? []) if (!unique.has(request.id)) unique.set(request.id, request);
    return [...unique.values()];
  }, [activity]);
  const orders = activity?.orders ?? [];
  const displayName = activity?.user.name || accountName;

  return (
    <Modal isOpen onClose={onClose} title={`${role === 'CLIENT' ? 'Activité du client' : 'Activité du vendeur'} · ${displayName}`} maxWidth="max-w-6xl">
      <div className="max-h-[78vh] space-y-5 overflow-y-auto pr-1">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-border bg-surface-secondary/40 p-4">
            <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-lg bg-accent/10 text-accent"><Search size={18} /></span><div><p className="text-xs font-semibold text-text-secondary">{role === 'CLIENT' ? "Demandes créées" : "Demandes ayant reçu une réponse"}</p><p className="mt-0.5 text-2xl font-extrabold text-navy-900">{loading ? '—' : requests.length}</p></div></div>
          </div>
          <div className="rounded-xl border border-border bg-surface-secondary/40 p-4">
            <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-lg bg-green-50 text-green-700"><PackageCheck size={18} /></span><div><p className="text-xs font-semibold text-text-secondary">{"commandes"}</p><p className="mt-0.5 text-2xl font-extrabold text-navy-900">{loading ? '—' : orders.length}</p></div></div>
          </div>
        </div>

        {error ? <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div> : null}
        {loading ? <div className="rounded-xl border border-border p-10 text-center text-sm text-text-secondary">{"Chargement de l’activité…"}</div> : null}
        {!loading && !error ? (
          <>
            <div className="flex gap-2 border-b border-border">
              {(['requests', 'orders'] as const).map((nextTab) => <button key={nextTab} type="button" onClick={() => { setTab(nextTab); setSelection(null); }} className={`border-b-2 px-4 py-2.5 text-sm font-semibold capitalize transition-colors ${tab === nextTab ? 'border-accent text-accent' : 'border-transparent text-text-secondary hover:text-navy-900'}`}>
                {nextTab} <span className="ml-1 rounded-full bg-surface-tertiary px-2 py-0.5 text-[11px]">{nextTab === 'requests' ? requests.length : orders.length}</span>
              </button>)}
            </div>

            {tab === 'requests' ? (
              <div className="overflow-hidden rounded-xl border border-border">
                {requests.length ? requests.map((request) => <button key={`${request.id}-${request.sellerOffer?.id ?? 'request'}`} type="button" onClick={() => setSelection({ kind: 'request', item: request })} className={`flex w-full flex-col gap-2 border-b border-border p-4 text-left last:border-b-0 hover:bg-surface-secondary/40 sm:flex-row sm:items-center sm:justify-between ${selection?.kind === 'request' && selection.item.id === request.id ? 'bg-accent/5' : ''}`}>
                  <div className="min-w-0"><p className="truncate text-sm font-bold text-navy-900">{request.partName}</p><p className="mt-1 text-xs text-text-secondary">{frenchCatalogText(request.category)} · {request.vehicleMake || "Véhicule non précisé"} {request.vehicleModel || ''} · {formatDateTime(request.createdAt)}</p>{request.sellerOffer ? <p className="mt-1 text-[11px] text-text-secondary">{"Offre du vendeur :"} {getStatusLabel(request.sellerOffer.status)}</p> : null}</div>
                  <span className="flex shrink-0 items-center gap-3"><StatusBadge status={request.status} /><span className="text-xs font-semibold text-accent">{"Consulter les détails"}</span></span>
                </button>) : <div className="p-8 text-center text-sm text-text-secondary">{"Aucune activité de demande trouvée."}</div>}
              </div>
            ) : (
              <div className="overflow-hidden rounded-xl border border-border">
                {orders.length ? orders.map((order) => <button key={order.id} type="button" onClick={() => setSelection({ kind: 'order', item: order })} className={`flex w-full flex-col gap-2 border-b border-border p-4 text-left last:border-b-0 hover:bg-surface-secondary/40 sm:flex-row sm:items-center sm:justify-between ${selection?.kind === 'order' && selection.item.id === order.id ? 'bg-accent/5' : ''}`}>
                  <div className="min-w-0"><p className="truncate text-sm font-bold text-navy-900">{order.partName}</p><p className="mt-1 text-xs text-text-secondary">{order.id} · {formatDateTime(order.createdAt)} · {formatActivityCurrency(order.totalAmount)}</p></div>
                  <span className="flex shrink-0 items-center gap-3"><StatusBadge status={order.status} /><span className="text-xs font-semibold text-accent">{"Consulter les détails"}</span></span>
                </button>) : <div className="p-8 text-center text-sm text-text-secondary">{"Aucune activité de commande trouvée."}</div>}
              </div>
            )}

            {selection ? selection.kind === 'request' ? <RequestDetails request={selection.item} /> : <OrderDetails order={selection.item} /> : null}
          </>
        ) : null}

        <div className="flex justify-end border-t border-border pt-4">
          <button type="button" className="btn-secondary" onClick={onClose}><X size={15} /> {"Fermer"}</button>
        </div>
      </div>
    </Modal>
  );
};

export default AccountActivityModal;
