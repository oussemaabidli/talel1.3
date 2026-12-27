import { useSellerWorkspaceReads } from '../../data/useSellerWorkspaceReads';
import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useStore } from '../../store/useStore';
import type { PartCondition, DeliveryMethod, SparePartRequest } from '../../types';
import { api, ApiError } from '../../api/client';
import { formatCurrency } from '../../utils/helpers';
import { formatTndBudgetRange, normalizeTndAmount } from '../../../../shared/money.ts';
import { compatibleOfferConditions, offerCompatibilityErrors } from '../../utils/offer-validation';
import {
  ChevronLeft, Send, DollarSign, ShieldCheck, Truck,
  Tag, Box, CheckCircle2, AlertCircle, Wrench
} from 'lucide-react';

export const SellerCreateOffer: React.FC = () => {
  const reads = useSellerWorkspaceReads();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const addToast = useStore((state) => state.addToast);
  const [request, setRequest] = useState<SparePartRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [partName, setPartName] = useState('');
  const [partBrand, setPartBrand] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [condition, setCondition] = useState<PartCondition | ''>('');
  const [price, setPrice] = useState<number>(0);
  const [quantity, setQuantity] = useState<number>(1);
  const [availability, setAvailability] = useState('');
  const [warranty, setWarranty] = useState('');
  const [deliveryCost, setDeliveryCost] = useState<number>(0);
  const [deliveryTime, setDeliveryTime] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);

  useEffect(() => {
    if (!id) return;
    reads.get<{ data: { id: string; partName: string; category: string | { id: string; name: string }; oemReference: string | null; referenceUnavailable: boolean; vehicleMake: string | null; vehicleModel: string | null; vehicleYear: number | null; condition: string; quantity: number; minBudget: string | null; maxBudget: string | null; governorate?: { name: string } | null; deliveryMethod: string | null; description: string; status: string; createdAt: string; updatedAt: string; _count: { offers: number } } }>(`/seller/requests/${id}`)
      .then(({ data }) => {
        const mapped: SparePartRequest = { id: data.id, clientId: '', clientName: 'Demande de la plateforme', vehicle: { id: '', brand: data.vehicleMake || '', model: data.vehicleModel || '', year: data.vehicleYear || 0, engine: '' }, category: typeof data.category === 'string' ? data.category : data.category.name, partName: data.partName, referenceNumber: data.oemReference || undefined, referenceUnavailable: data.referenceUnavailable, quantity: data.quantity, condition: data.condition.toLowerCase() as SparePartRequest['condition'], description: data.description, images: [], minBudget: normalizeTndAmount(data.minBudget), maxBudget: normalizeTndAmount(data.maxBudget), deliveryMethod: (data.deliveryMethod?.toLowerCase() || 'unknown') as DeliveryMethod, location: data.governorate?.name || '', status: data.status.toLowerCase() as SparePartRequest['status'], offersCount: data._count?.offers ?? 0, createdAt: data.createdAt, updatedAt: data.updatedAt };
        setRequest(mapped); setPartName(mapped.partName); setReferenceNumber(mapped.referenceNumber || ''); setQuantity(mapped.quantity);
        setCondition(mapped.condition === 'either' ? '' : mapped.condition);
      }).catch((error) => setLoadError(error instanceof ApiError ? error.message : "Impossible de charger la demande de la plateforme.")).finally(() => setLoading(false));
  }, [id]);

  if (loading) return <div className="card p-10 text-center text-sm text-text-secondary">{"Chargement de la demande…"}</div>;
  if (!request) {
    return (
      <div className="card p-12 text-center max-w-lg mx-auto my-12">
        <AlertCircle size={36} className="text-danger mx-auto mb-3" />
        <h2 className="text-lg font-bold text-navy-900">{loadError || "Demande introuvable"}</h2>
        <button onClick={() => navigate('/seller/requests')} className="btn-secondary mt-4">
          {"Retour à l’accueil"}
        </button>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const compatibilityErrors = offerCompatibilityErrors({ requestedQuantity: request.quantity, requestedCondition: request.condition, offeredQuantity: quantity, offeredCondition: condition });
    if (compatibilityErrors.length) {
      setValidationErrors(compatibilityErrors);
      return;
    }
    if (!partName.trim() || price <= 0) {
      setValidationErrors(['Saisissez un nom de pièce et un prix d’offre valide.']);
      return;
    }

    setValidationErrors([]);
    setBusy(true);
    try {
      await api.post('/seller/offers', { requestId: request.id, partName: partName.trim(), brand: partBrand.trim(), referenceNumber: referenceNumber.trim(), condition: condition.toUpperCase(), price, quantity, warranty, deliveryFee: deliveryCost, estimatedDelivery: [availability, deliveryTime].filter(Boolean).join(' · '), description: description.trim() });
      addToast('success', "Offre envoyée.");
      navigate('/seller/offers');
    } catch (error) { addToast('error', error instanceof ApiError ? error.message : "Impossible d’envoyer l’offre."); }
    finally { setBusy(false); }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-16">
      {/* Header */}
      <div className="tds-page-banner">
        <button
          onClick={() => navigate(`/seller/requests/${request.id}`)}
          className="tds-page-banner__back text-xs font-semibold text-text-secondary hover:text-navy-900 flex items-center gap-1 mb-2 transition-colors"
        >
          <ChevronLeft size={16} /> {"Retour à la demande n°"}{request.id}
        </button>
        <h1 className="text-2xl font-extrabold text-navy-900">
          {request.partName} · {request.vehicle.brand} {request.vehicle.model}
        </h1>
        <p className="text-sm text-text-secondary">
          {"Pour"} {request.vehicle.brand} {request.vehicle.model} {request.vehicle.year ? `(${request.vehicle.year})` : ''} {"• Budget de l’acheteur"} {formatTndBudgetRange(request.minBudget, request.maxBudget)}
        </p>
      </div>

      {/* Offer Form */}
      <form data-guest-action="offer" onSubmit={handleSubmit} className="card p-6 sm:p-8 space-y-6">
        <h2 className="text-sm font-bold text-navy-900 uppercase tracking-wider pb-2 border-b border-border">
          {"Caractéristiques de la pièce"}
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="label">{"Nom de la pièce *"}</label>
            <input
              type="text"
              value={partName}
              onChange={(e) => setPartName(e.target.value)}
              className="input-field"
              required
            />
          </div>

          <div>
            <label className="label">{"Marque / fabricant de la pièce *"}</label>
            <input
              type="text"
              placeholder={"p. ex. Bosch, Brembo, Valeo, OEM"}
              value={partBrand}
              onChange={(e) => setPartBrand(e.target.value)}
              className="input-field"
              required
            />
          </div>

          <div>
            <label className="label">{"Référence / numéro de pièce"}</label>
            <input
              type="text"
              placeholder={"p. ex. BP-3211-F"}
              value={referenceNumber}
              onChange={(e) => setReferenceNumber(e.target.value)}
              className="input-field"
            />
          </div>

          <div>
            <label className="label">{"État"}</label>
            <select
              value={condition}
              onChange={(e) => { setCondition(e.target.value as PartCondition | ''); setValidationErrors([]); }}
              className="select-field"
              required
            >
              <option value="" disabled>{"Choisir un état compatible"}</option>
              {compatibleOfferConditions(request.condition).map((compatibleCondition) => <option key={compatibleCondition} value={compatibleCondition}>{compatibleCondition === 'new' ? "Neuf" : compatibleCondition === 'used' ? "Occasion / testé et fonctionnel" : "Indifférent (neuf ou occasion)"}</option>)}
            </select>
          </div>
        </div>

        <h2 className="text-sm font-bold text-navy-900 uppercase tracking-wider pt-4 pb-2 border-b border-border">
          {"Prix et conditions commerciales"}
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="label">{"Prix unitaire (TND) *"}</label>
            <input
              type="number"
              min="0"
              step="0.001"
              value={price}
              onChange={(e) => setPrice(parseFloat(e.target.value) || 0)}
              className="input-field font-bold text-navy-900"
              required
            />
          </div>

          <div>
            <label className="label">{"Quantité proposée"}</label>
            <input type="number" value={quantity} readOnly aria-describedby="offer-quantity-rule" className="input-field bg-slate-50" />
            <p id="offer-quantity-rule" className="mt-1 text-xs text-text-secondary">{"La quantité demandée doit être proposée en totalité."}</p>
          </div>

          <div>
            <label className="label">{"Disponibilité du stock"}</label>
            <select
              value={availability}
              onChange={(e) => setAvailability(e.target.value)}
              className="select-field"
              required
            >
              <option value="" disabled>{"Choisir la disponibilité"}</option>
              <option value="In Stock">{"En stock (immédiat)"}</option>
              <option value="1-2 Days">{"1 à 2 jours"}</option>
              <option value="3-5 Days">{"3 à 5 jours (sur commande)"}</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="label">{"Durée de garantie"}</label>
            <select
              value={warranty}
              onChange={(e) => setWarranty(e.target.value)}
              className="select-field"
              required
            >
              <option value="" disabled>{"Choisir la garantie"}</option>
              <option value="3 months">{"3 mois"}</option>
              <option value="6 months">{"6 mois"}</option>
              <option value="12 months">{"12 mois (1 an)"}</option>
              <option value="24 months">{"24 mois (2 ans)"}</option>
              <option value="36 months">{"36 mois"}</option>
              <option value="None">{"Sans garantie"}</option>
            </select>
          </div>

          <div>
            <label className="label">{"Frais de livraison (TND)"}</label>
            <input
              type="number"
              min="0"
              step="0.001"
              value={deliveryCost}
              onChange={(e) => setDeliveryCost(parseFloat(e.target.value) || 0)}
              className="input-field"
            />
          </div>

          <div>
            <label className="label">{"Délai de livraison"}</label>
            <input
              type="text"
              placeholder={"p. ex. 1 à 2 jours ouvrés"}
              value={deliveryTime}
              onChange={(e) => setDeliveryTime(e.target.value)}
              className="input-field"
            />
          </div>
        </div>

        <div>
          <label className="label">{"Description et compatibilité"}</label>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="input-field resize-none text-xs"
          />
        </div>

        {/* Total calculation preview */}
        <div className="p-4 rounded-xl bg-surface-secondary border border-border flex items-center justify-between">
          <div>
            <span className="text-xs text-text-secondary">{"Total du devis pour l’acheteur :"}</span>
            <p className="text-xl font-extrabold text-navy-900">
              {formatCurrency(price * quantity + deliveryCost)}
            </p>
          </div>

          <button
            type="submit"
            data-guest-action="offer"
            disabled={busy}
            className="btn-primary py-3 px-6 rounded-xl font-bold flex items-center gap-2 shadow disabled:opacity-60"
          >
            <Send size={16} /> {busy ? "Envoi en cours…" : "Envoyer l’offre maintenant"}
          </button>
        </div>
        {validationErrors.length > 0 && <ul className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">{validationErrors.map((message) => <li key={message}>{message}</li>)}</ul>}
      </form>
    </div>
  );
};

export default SellerCreateOffer;

