import { useSellerWorkspaceReads } from '../../data/useSellerWorkspaceReads';
import { frenchLabel } from '../../../../shared/frenchLabels.ts';
import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../../api/client';
import type { SparePartRequest } from '../../types';
import { StatusBadge } from '../../components/ui';
import { formatDate } from '../../utils/helpers';
import { formatTndBudgetRange, normalizeTndAmount } from '../../../../shared/money.ts';
import {
  ChevronLeft, Car, Box, MapPin, DollarSign, Send,
  Calendar, AlertCircle, FileText, ShieldAlert
} from 'lucide-react';

type RequestAttachment = { id: string; kind: 'PART_PHOTO' | 'REGISTRATION_PHOTO'; originalName: string; url: string };

export const SellerRequestDetail: React.FC = () => {
  const reads = useSellerWorkspaceReads();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [request, setRequest] = useState<SparePartRequest | null>(null);
  const [myExistingOffer, setMyExistingOffer] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attachments, setAttachments] = useState<RequestAttachment[]>([]);
  const [attachmentError, setAttachmentError] = useState('');

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    let objectUrls: string[] = [];
    setAttachments([]);
    setAttachmentError('');
    Promise.all([reads.get<{ data: { id: string; partName: string; category: string | { id: string; name: string }; oemReference: string | null; referenceUnavailable: boolean; vehicleMake: string | null; vehicleModel: string | null; vehicleYear: number | null; vehicleEngine: string | null; condition: string; quantity: number; minBudget: string | null; maxBudget: string | null; governorate?: { name: string } | null; deliveryMethod: string | null; description: string; status: string; createdAt: string; updatedAt: string; images?: Array<{ id: string; kind: 'PART_PHOTO' | 'REGISTRATION_PHOTO'; originalName: string }>; _count: { offers: number } } }>(`/seller/requests/${id}`), reads.get<{ data: unknown[] }>(`/seller/offers?requestId=${encodeURIComponent(id)}&status=PENDING&limit=1`)])
      .then(([result, offers]) => {
        const data = result.data;
        const mapped: SparePartRequest = { id: data.id, clientId: '', clientName: 'Demande de la plateforme', vehicle: { id: '', brand: data.vehicleMake || '', model: data.vehicleModel || '', year: data.vehicleYear || 0, engine: data.vehicleEngine || '' }, category: typeof data.category === 'string' ? data.category : data.category.name, partName: data.partName, referenceNumber: data.oemReference || undefined, referenceUnavailable: data.referenceUnavailable, quantity: data.quantity, condition: data.condition.toLowerCase() as SparePartRequest['condition'], description: data.description, images: (data.images ?? []).map((image) => image.id), minBudget: normalizeTndAmount(data.minBudget), maxBudget: normalizeTndAmount(data.maxBudget), deliveryMethod: (data.deliveryMethod?.toLowerCase() || 'unknown') as SparePartRequest['deliveryMethod'], location: data.governorate?.name || '', status: data.status.toLowerCase() as SparePartRequest['status'], offersCount: data._count?.offers ?? 0, createdAt: data.createdAt, updatedAt: data.updatedAt };
        setRequest(mapped); setMyExistingOffer(offers.data.some((offer) => (offer as { status: string }).status === 'PENDING')); setError('');
        const imageLoads = (data.images ?? []).map(async (image) => ({ ...image, url: URL.createObjectURL(await api.getBlob(`/seller/requests/${encodeURIComponent(data.id)}/images/${encodeURIComponent(image.id)}`)) }));
        void Promise.allSettled(imageLoads).then((loaded) => {
          const ready = loaded.flatMap((item) => item.status === 'fulfilled' ? [item.value] : []);
          if (cancelled) ready.forEach((image) => URL.revokeObjectURL(image.url));
          else {
            objectUrls = ready.map((image) => image.url);
            setAttachments(ready);
            if (ready.length !== (data.images ?? []).length) setAttachmentError("Certaines photos de la demande n’ont pas pu être chargées.");
          }
        });
      }).catch((cause) => setError(cause instanceof ApiError ? cause.message : "Impossible de charger la demande de la plateforme.")).finally(() => setLoading(false));
    return () => { cancelled = true; objectUrls.forEach(URL.revokeObjectURL); };
  }, [id]);

  if (loading) return <div className="card p-10 text-center text-sm text-text-secondary">{"Chargement de la demande…"}</div>;

  if (!request) {
    return (
      <div className="card p-12 text-center max-w-lg mx-auto my-12">
        <AlertCircle size={36} className="text-danger mx-auto mb-3" />
        <h2 className="text-lg font-bold text-navy-900">{error || "Demande introuvable"}</h2>
        <p className="text-xs text-text-secondary mt-1">{"Cette demande est peut-être indisponible ou n’accepte plus d’offres."}</p>
        <button onClick={() => navigate('/seller/requests')} className="btn-secondary mt-4">
          {"Retour à l’accueil"}
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-16">
      {/* Header */}
      <div className="tds-page-banner">
        <button
          onClick={() => navigate('/seller/requests')}
          className="tds-page-banner__back text-xs font-semibold text-text-secondary hover:text-navy-900 flex items-center gap-1 mb-2 transition-colors"
        >
          <ChevronLeft size={16} /> {"Retour à l’accueil"}
        </button>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-extrabold text-navy-900">
              {request.partName}
            </h1>
            <StatusBadge status={request.status} />
          </div>

          <button
            onClick={() => navigate(`/seller/requests/${request.id}/offer`)}
            disabled={myExistingOffer || !['published', 'offers_received'].includes(request.status)}
            className="btn-primary self-start sm:self-auto flex items-center gap-2 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send size={16} /> {myExistingOffer ? "Offre déjà envoyée" : "Soumettre le devis"}
          </button>
        </div>
      </div>

      {/* Details Card */}
      <div className="card p-6 sm:p-8 space-y-6">
        <div><p className="tds-eyebrow">{"Demande sur la plateforme"}</p><h2 className="mt-1 text-xl font-bold text-navy-900">{"Indicateurs clés"}</h2></div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pb-6 border-b border-border">
          {/* Vehicle */}
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-accent flex items-center justify-center shrink-0">
              <Car size={20} />
            </div>
            <div>
              <p className="text-[11px] font-bold text-text-tertiary uppercase">{"Modèle du véhicule"}</p>
              <p className="text-sm font-bold text-navy-900">
                {request.vehicle.brand} {request.vehicle.model} {request.vehicle.year ? `(${request.vehicle.year})` : ''}
              </p>
              <p className="text-xs text-text-secondary">{request.vehicle.engine}</p>
            </div>
          </div>

          {/* Part */}
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
              <Box size={20} />
            </div>
            <div>
              <p className="text-[11px] font-bold text-text-tertiary uppercase">{"Pièce recherchée"}</p>
              <p className="text-sm font-bold text-navy-900">{request.partName}</p>
              <p className="text-xs text-text-secondary">
                {"Qté :"} {request.quantity} {"• État"} <span className="capitalize font-semibold">{frenchLabel(request.condition)}</span>
              </p>
            </div>
          </div>

          {/* Budget */}
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-green-50 text-primary flex items-center justify-center shrink-0">
              <DollarSign size={20} />
            </div>
            <div>
              <p className="text-[11px] font-bold text-text-tertiary uppercase">{"Budget de l’acheteur"}</p>
              <p className="text-sm font-bold text-navy-900">
                {formatTndBudgetRange(request.minBudget, request.maxBudget)}
              </p>
              <p className="text-xs text-text-secondary">{request.location ? `Zone de service : ${request.location}` : "Zone de service non précisée"} ({request.deliveryMethod === 'unknown' ? "modalités de livraison non précisées" : request.deliveryMethod})</p>
            </div>
          </div>
        </div>

        {attachments.length > 0 && <section aria-label={"Pièces jointes à la demande du client"}>
          <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-navy-900">{"Photos de référence du client"}</h3>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {attachments.map((image) => <a key={image.id} href={image.url} target="_blank" rel="noreferrer" className="overflow-hidden rounded-xl border border-border bg-surface-secondary">
              <img src={image.url} alt={image.kind === 'REGISTRATION_PHOTO' ? "Photo de carte grise partagée" : "Photo de référence de la pièce"} loading="lazy" className="h-36 w-full object-cover" />
              <p className="px-2 py-1.5 text-[11px] font-semibold text-text-secondary">{image.kind === 'REGISTRATION_PHOTO' ? "Carte grise · partagée avec votre accord" : "Photo de la pièce"}</p>
            </a>)}
          </div>
        </section>}
        {attachmentError && <p role="status" className="text-xs text-amber-800">{attachmentError}</p>}

        {/* Description */}
        <div>
          <h3 className="text-xs font-bold text-navy-900 uppercase tracking-wider mb-2">
            {"Description et symptômes indiqués par l’acheteur"}
          </h3>
          <p className="text-sm text-text-primary leading-relaxed bg-surface-secondary p-4 rounded-xl border border-border">
            {request.description}
          </p>
          {request.referenceNumber ? (
            <p className="text-xs text-text-secondary mt-2">
              <strong className="text-navy-900">{"Référence / étiquette OEM de l’acheteur :"}</strong> {request.referenceNumber}
            </p>
          ) : request.referenceUnavailable ? <p className="text-xs text-text-secondary mt-2"><strong className="text-navy-900">{"Référence / étiquette OEM de l’acheteur :"}</strong> {"Le client n’en a pas"}</p> : null}
        </div>

        {/* Compliance notice */}
        <div className="p-4 rounded-xl bg-amber-50/60 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
          <ShieldAlert size={18} className="text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">{"Politique de la plateforme de pièces automobiles"}</p>
            <p className="text-amber-800 mt-0.5">
              {"Précisez la durée de garantie et la marque d’origine ou adaptable. Le traitement et la protection des paiements des vendeurs ne sont pas disponibles."}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SellerRequestDetail;

