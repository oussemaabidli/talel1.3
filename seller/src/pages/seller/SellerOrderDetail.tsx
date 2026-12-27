import { useSellerWorkspaceReads } from '../../data/useSellerWorkspaceReads';
import { frenchLabel } from '../../../../shared/frenchLabels.ts';
import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useStore } from '../../store/useStore';
import { api, ApiError } from '../../api/client';
import { formatCurrency, formatDate } from '../../utils/helpers';
import type { Order } from '../../types';
import { ChevronLeft, AlertCircle } from 'lucide-react';

export const SellerOrderDetail: React.FC = () => {
  const reads = useSellerWorkspaceReads();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const addToast = useStore((state) => state.addToast);
  const [order, setOrder] = useState<Order | null>(null);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    reads.get<{ data: Record<string, unknown> }>(`/seller/orders/${id}`)
      .then((orderResult) => {
        const raw = orderResult.data;
        const offer = raw.offer as Record<string, unknown>;
        const request = raw.request as Record<string, unknown>;
        const client = raw.client as { clientProfile?: { name?: string | null } | null } | undefined;
        const mapped: Order = { id: String(raw.id), requestId: String(raw.requestId), offerId: String(raw.offerId), clientId: '', clientName: client?.clientProfile?.name || 'Client Talel', sellerId: '', sellerName: '', sellerShop: '', partName: String(offer.partName), partBrand: String(offer.brand), referenceNumber: String(offer.referenceNumber), condition: String(offer.condition).toLowerCase() as Order['condition'], quantity: Number(offer.quantity), price: Number(offer.price), deliveryCost: Number(offer.deliveryFee), totalAmount: Number(raw.total ?? raw.totalAmount), deliveryMethod: String(request.deliveryMethod || 'unknown') as Order['deliveryMethod'], location: String(request.location || ''), deliveryPhone: String(request.deliveryPhone || ''), createdAt: String(raw.createdAt) };
        setOrder(mapped); if (!reads.isExample) useStore.setState((state) => ({ orders: [mapped, ...state.orders.filter((item) => item.id !== mapped.id)] })); setLoadError('');
      }).catch((error) => {
        setOrder(null);
        setLoadError(error instanceof ApiError ? error.message : 'Impossible de charger la commande. Vérifiez votre connexion et réessayez.');
      }).finally(() => setLoading(false));
  }, [id]);

  if (loading) return <div className="card p-10 text-center text-sm text-text-secondary">{"Chargement de la commande…"}</div>;
  if (!order) {
    return (
      <div className="card p-12 text-center max-w-lg mx-auto my-12">
        <AlertCircle size={36} className="text-danger mx-auto mb-3" />
        <h2 className="text-lg font-bold text-navy-900">{loadError || "Commande introuvable"}</h2>
        <button onClick={() => navigate('/seller/orders')} className="btn-secondary mt-4">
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
          onClick={() => navigate('/seller/orders')}
          className="tds-page-banner__back text-xs font-semibold text-text-secondary hover:text-navy-900 flex items-center gap-1 mb-2 transition-colors"
        >
          <ChevronLeft size={16} /> {"Retour aux commandes"}
        </button>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-extrabold text-navy-900">{"Commande n°"}{order.id}</h1>
          </div>

          <span className="text-xs text-text-secondary">
            {"Passée"} {formatDate(order.createdAt)}
          </span>
        </div>
      </div>

      {/* Order Details */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column (7 cols): Order details */}
        <div className="lg:col-span-12 space-y-6">
          <div className="card p-6 space-y-4">
            <h3 className="text-sm font-bold text-navy-900 pb-2 border-b border-border">
              {"Client et caractéristiques de la pièce"}
            </h3>

            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <span className="text-text-tertiary">{"Client"}</span>
                <p className="font-bold text-navy-900 mt-0.5">{order.clientName}</p>
              </div>
              <div>
                <span className="text-text-tertiary">{"Ville de destination"}</span>
                <p className="font-bold text-navy-900 mt-0.5">{order.location}</p>
              </div>
              <div>
                <span className="text-text-tertiary">{"Téléphone de livraison"}</span>
                <p className="font-bold text-navy-900 mt-0.5">{order.deliveryPhone || "Non renseigné"}</p>
              </div>
              <div>
                <span className="text-text-tertiary">{"Nom de la pièce"}</span>
                <p className="font-bold text-navy-900 mt-0.5">{order.partName}</p>
              </div>
              <div>
                <span className="text-text-tertiary">{"Marque et réf."}</span>
                <p className="font-bold text-navy-900 mt-0.5">{order.partBrand} ({order.referenceNumber || 'OEM'})</p>
              </div>
              <div>
                <span className="text-text-tertiary">{"État"}</span>
                <p className="font-bold text-navy-900 mt-0.5 capitalize">{frenchLabel(order.condition)}</p>
              </div>
              <div>
                <span className="text-text-tertiary">{"Quantité"}</span>
                <p className="font-bold text-navy-900 mt-0.5">{order.quantity} {"Unités"}</p>
              </div>
            </div>

            <div className="pt-3 border-t border-border flex items-baseline justify-between">
              <span className="text-xs font-semibold text-text-secondary">{"Total de la commande :"}</span>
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

export default SellerOrderDetail;

