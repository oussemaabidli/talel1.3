import { frenchLabel } from '../../../../shared/frenchLabels.ts';
import React, { useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useClientWorkspace as useStore } from '../../data/useClientWorkspace';
import { useStore as authenticatedStore } from '../../store/useStore';
import { useWorkspaceGuest } from '../../../../packages/guest-exploration/src/WorkspaceGuest';
import { clientApiRoutes } from '../../api/client';
import { Avatar } from '../../components/ui';
import { formatCurrency, formatDate } from '../../utils/helpers';
import { isClientResourcePending } from '../../utils/clientDataLoading';
import { getClientResourceRevision, isClientResourceRevisionCurrent, retryClientResource } from '../../utils/clientDataRuntime';
import { ChevronLeft, Package, ShieldCheck, MapPin, AlertCircle, Download } from 'lucide-react';

export const ClientOrderDetail: React.FC = () => {
  const guest = useWorkspaceGuest();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { orders, currentClient, clientSessionGeneration, clientDataLoadState, clientDataLoadErrors, updateOrder, addToast } = useStore();

  const order = orders.find((o) => o.id === id);

  useEffect(() => {
    if (!id || guest) return;
    let current = true;
    const sessionId = currentClient.id;
    const sessionGeneration = clientSessionGeneration;
    const revision = getClientResourceRevision('orders');
    clientApiRoutes.order(id).then((raw: any) => {
      const session = authenticatedStore.getState();
      if (!current || session.currentClient.id !== sessionId || session.clientSessionGeneration !== sessionGeneration || !isClientResourceRevisionCurrent('orders', revision)) return;
      updateOrder(id, {
        totalAmount: Number(raw.total ?? raw.totalAmount),
        deliveryPhone: raw.request?.deliveryPhone ?? '',
      });
    }).catch((error) => {
      if (current) addToast('error', error instanceof Error ? error.message : "Impossible de charger les derniers détails de la commande.");
    });
    return () => { current = false; };
  }, [id, updateOrder, addToast, currentClient.id, clientSessionGeneration, guest]);

  if (!order) {
    if (isClientResourcePending(clientDataLoadState.orders)) return <div role="status" className="card mx-auto my-12 max-w-lg p-12 text-center text-sm text-text-secondary">{"Chargement de la commande…"}</div>;
    if (clientDataLoadState.orders === 'error') return <div role="alert" className="card mx-auto my-12 max-w-lg p-8 text-center text-sm text-red-800">{clientDataLoadErrors.orders || "Impossible de charger les commandes."}<button onClick={() => void retryClientResource('orders')} className="ml-2 font-semibold underline">{"Réessayer les commandes"}</button></div>;
    return (
      <div className="card p-12 text-center max-w-lg mx-auto my-12">
        <AlertCircle size={36} className="text-danger mx-auto mb-3" />
        <h2 className="text-lg font-bold text-navy-900">{"Commande introuvable"}</h2>
        <p className="text-xs text-text-secondary mt-1">{"Cette commande n’existe pas ou a été supprimée."}</p>
        <button onClick={() => navigate('/client/orders')} className="btn-secondary mt-4">
          {"Retour aux commandes"}
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-16">
      {/* Header */}
      <div className="tds-page-banner">
        <button
          onClick={() => navigate('/client/orders')}
          className="tds-page-banner__back text-xs font-semibold flex items-center gap-1 mb-2 transition-colors"
        >
          <ChevronLeft size={16} /> {"Retour aux commandes"}
        </button>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div><h1 className="text-2xl font-extrabold text-navy-900">{order.partName}</h1><p className="mt-1 text-xs text-text-secondary">{"Commande n°"}{order.id} {"· Passée le"} {formatDate(order.createdAt)}</p></div>
          <span className="text-xs text-text-secondary">{"Les paiements et factures ne sont pas activés."}</span>
        </div>
      </div>

      {/* Order Information */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column (7 cols): Order Details & Seller Info */}
        <div className="lg:col-span-12 space-y-6">
          {/* Part and Seller Card */}
          <div className="card p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h3 className="text-sm font-bold text-navy-900">{"Article acheté"}</h3>
              <span className="text-xs text-text-tertiary">{"Demande n°"}{order.requestId}</span>
            </div>

            <div className="flex items-start gap-4">
              <div className="w-14 h-14 rounded-xl bg-surface-tertiary flex items-center justify-center text-2xl shrink-0">
                ⚙️
              </div>
              <div className="space-y-1">
                <p className="text-base font-bold text-navy-900">{order.partName}</p>
                <p className="text-xs text-text-secondary">
                  {"Marque :"} <span className="font-semibold text-navy-900">{order.partBrand}</span> {"• Réf."} {order.referenceNumber || "Norme OEM"}
                </p>
                <div className="flex gap-2 text-xs pt-1">
                  <span className="px-2 py-0.5 rounded bg-slate-100 font-medium capitalize">
                    {"État :"} {frenchLabel(order.condition)}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-100 font-medium">
                    {"Quantité :"} {order.quantity}
                  </span>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-border flex items-center justify-between text-xs">
              <span className="text-text-secondary">{"Vendeur :"}</span>
              <span className="font-bold text-navy-900">{order.sellerShop}</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-text-secondary">{"Destination de livraison :"}</span>
              <span className="font-semibold text-navy-900">{order.location} ({frenchLabel(order.deliveryMethod)})</span>
            </div>
            {order.deliveryPhone && <div className="flex items-center justify-between text-xs"><span className="text-text-secondary">{"Téléphone de livraison :"}</span><a className="font-semibold text-navy-900" href={`tel:${order.deliveryPhone}`}>{order.deliveryPhone}</a></div>}
          </div>

          {/* Pricing Summary */}
          <div className="card p-6 space-y-3">
            <h3 className="text-sm font-bold text-navy-900 pb-2 border-b border-border">
              {"Synthèse financière"}
            </h3>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between text-text-secondary">
                <span>{"Prix de la pièce ("}{formatCurrency(order.price)} × {order.quantity}):</span>
                <span className="font-semibold text-navy-900">{formatCurrency(order.price * order.quantity)}</span>
              </div>
              <div className="flex justify-between text-text-secondary">
                <span>{"Expédition / transporteur :"}</span>
                <span className="font-semibold text-navy-900">
                  {order.deliveryCost === 0 ? "Gratuit" : formatCurrency(order.deliveryCost)}
                </span>
              </div>
              <div className="flex justify-between text-text-secondary">
                <span>{"Protection des paiements sur la plateforme :"}</span>
                <span className="font-semibold text-slate-600">{"Non activé"}</span>
              </div>
            </div>

            <div className="pt-3 border-t border-border flex justify-between items-baseline">
              <span className="text-sm font-bold text-navy-900">{"Total de la commande (non payé via Talel) :"}</span>
              <span className="text-xl font-extrabold text-navy-900">
                {formatCurrency(order.totalAmount)}
              </span>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
};

export default ClientOrderDetail;

