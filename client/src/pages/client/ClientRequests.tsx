import { frenchCatalogText } from '../../../../shared/frenchLabels.ts';
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useClientWorkspace as useStore } from '../../data/useClientWorkspace';
import { clientApiRoutes } from '../../api/client';
import { getClientSessionSnapshot, invalidateClientResource, isClientSessionCurrent, markClientResourceChanged } from '../../utils/clientDataRuntime';
import { StatusBadge, SearchInput, Tabs, Modal } from '../../components/ui';
import type { RequestStatus } from '../../types';
import { isClientResourcePending } from '../../utils/clientDataLoading';
import { retryClientResource } from '../../utils/clientDataRuntime';
import { compareTndAmountsDescending, formatTndBudgetRange } from '../../../../shared/money.ts';
import {
  PlusCircle, Filter, ArrowUpDown, ChevronRight,
  Eye, XCircle, FileEdit, AlertTriangle
} from 'lucide-react';

const categoryName = (value: unknown): string => {
  if (typeof value === 'string') return frenchCatalogText(value);
  if (value && typeof value === 'object' && 'name' in value && typeof value.name === 'string') return value.name;
  return '';
};

export const ClientRequests: React.FC = () => {
  const navigate = useNavigate();
  const { currentClient, requests, updateRequest, clientDataLoadState, clientDataLoadErrors, addToast } = useStore();

  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState('all');
  const [sortBy, setSortBy] = useState<'newest' | 'offers' | 'budget'>('newest');
  const [cancelModalId, setCancelModalId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelReasonDetails, setCancelReasonDetails] = useState('');
  const [cancelling, setCancelling] = useState(false);

  const myRequests = requests.filter(r => r.clientId === currentClient.id);

  const tabs = [
    { id: 'all', label: "Toutes les demandes", count: myRequests.length },
    { id: 'published', label: "Publié", count: myRequests.filter(r => r.status === 'published').length },
    { id: 'offers_received', label: "Offres reçues", count: myRequests.filter(r => r.status === 'offers_received').length },
    { id: 'offer_accepted', label: "Offre acceptée", count: myRequests.filter(r => r.status === 'offer_accepted').length },
  ];

  const filteredRequests = myRequests
    .filter((req) => {
      if (activeTab !== 'all' && req.status !== activeTab) return false;
      if (search) {
        const query = search.toLowerCase();
        const matchPart = req.partName.toLowerCase().includes(query);
        const matchVehicle = `${req.vehicle.brand} ${req.vehicle.model}`.toLowerCase().includes(query);
        const matchCategory = categoryName(req.category).toLowerCase().includes(query);
        const matchLocation = `${req.governorate ?? ''} ${req.location}`.toLowerCase().includes(query);
        const matchId = req.id.toLowerCase().includes(query);
        return matchPart || matchVehicle || matchCategory || matchLocation || matchId;
      }
      return true;
    })
    .sort((a, b) => {
      if (sortBy === 'newest') return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      if (sortBy === 'offers') return b.offersCount - a.offersCount;
      if (sortBy === 'budget') return compareTndAmountsDescending(a.maxBudget, b.maxBudget);
      return 0;
    });

  const selectedRequest = myRequests.find((request) => request.id === cancelModalId);
  const needsCancelReason = selectedRequest?.status === 'offers_received';
  const handleCancelRequest = async () => {
    if (!cancelModalId || cancelling) return;
    const reason = cancelReason === 'Other' ? `Other: ${cancelReasonDetails.trim()}` : cancelReason;
    if (needsCancelReason && (!cancelReason || (cancelReason === 'Other' && !cancelReasonDetails.trim()))) return;
    setCancelling(true);
    const session = getClientSessionSnapshot();
    try { const updated = await clientApiRoutes.cancelRequest(cancelModalId, reason || undefined); if (!isClientSessionCurrent(session)) return; updateRequest(updated.id, { status: String(updated.status).toLowerCase() as any, cancellationReason: updated.cancellationReason ?? reason }); markClientResourceChanged('requests'); invalidateClientResource('offers'); addToast('info', `La demande n°${cancelModalId} a été annulée`); setCancelModalId(null); }
    catch (e) { addToast('error', e instanceof Error ? e.message : "Impossible d’annuler la demande."); }
    finally { setCancelling(false); }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-navy-900">{"Mes demandes de pièces"}</h1>
          <p className="text-sm text-text-secondary">
            {"Gérez vos demandes de pièces, consultez les offres reçues et suivez leur statut."}
          </p>
        </div>
        <button
          onClick={() => navigate('/client/requests/new')}
          className="btn-primary shrink-0 flex items-center gap-2"
        >
          <PlusCircle size={18} /> {"Nouvelle demande de pièce"}
        </button>
      </div>

      {/* Tabs */}
      <div className="card p-2">
        <Tabs tabs={tabs} activeTab={activeTab} onChange={setActiveTab} />
      </div>

      {/* Search & Sort Controls */}
      <section aria-labelledby="requests-filter-heading" className="card p-5">
        <h2 id="requests-filter-heading" className="mb-4 text-base font-bold text-navy-900">{"Filtres et recherche"}</h2>
        <div className="flex flex-col sm:flex-row items-center gap-3 justify-between">
          <div className="w-full sm:w-80">
            <SearchInput value={search} onChange={setSearch} placeholder={"Rechercher par pièce, véhicule ou identifiant…"} />
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <span className="text-xs text-text-secondary flex items-center gap-1 font-medium"><ArrowUpDown size={14} /> {"Trier par :"}</span>
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value as any)} className="select-field !py-2 !w-auto text-xs">
              <option value="newest">{"Les plus récentes"}</option><option value="offers">{"Le plus d’offres"}</option><option value="budget">{"Budget le plus élevé"}</option>
            </select>
          </div>
        </div>
      </section>

      {/* Requests Table / Cards */}
      <section aria-labelledby="requests-records-heading" className="card overflow-hidden">
        <header className="flex items-end justify-between gap-4 border-b border-border p-5">
          <div><h2 id="requests-records-heading" className="text-base font-bold text-navy-900">{"Dossiers et activité"}</h2><p className="mt-1 text-xs text-text-secondary">{"Vos demandes et les devis des fournisseurs."}</p></div>
          <span className="font-mono text-xs text-text-secondary">{filteredRequests.length} {"ENREGISTREMENTS"}</span>
        </header>
        {isClientResourcePending(clientDataLoadState.requests) ? <div className="py-16 text-center text-sm text-text-secondary">{"Chargement des demandes…"}</div> : clientDataLoadState.requests === 'error' ? <div role="alert" className="py-16 text-center text-sm text-red-700">{clientDataLoadErrors.requests || "Impossible de charger les demandes."} <button onClick={() => void retryClientResource('requests')} className="ml-2 underline font-semibold">{"Réessayer les demandes"}</button></div> : filteredRequests.length === 0 ? (
          <div className="py-16 text-center">
            <div className="w-14 h-14 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-3 text-slate-400">
              <AlertTriangle size={24} />
            </div>
            <h3 className="text-sm font-bold text-navy-900">{"Aucune demande trouvée"}</h3>
            <p className="text-xs text-text-secondary mt-1 max-w-xs mx-auto">
              {"Aucune demande de pièce ne correspond à cet onglet ou à vos critères de recherche."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-border text-[11px] font-semibold text-text-secondary uppercase bg-surface-secondary/50">
                  <th className="py-3 px-4">{"Identifiant de la demande et pièce"}</th>
                  <th className="py-3 px-4">{"Véhicule"}</th>
                  <th className="py-3 px-4">Budget</th>
                  <th className="py-3 px-4 text-center">{"Offres"}</th>
                  <th className="py-3 px-4">{"Statut"}</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-sm">
                {filteredRequests.map((req) => (
                  <tr key={req.id} className="hover:bg-surface-secondary/50 transition-colors">
                    <td className="py-3.5 px-4"><p className="font-semibold text-navy-900 text-xs">{req.partName}</p><p className="mt-1 font-mono text-[10px] text-text-secondary">REQ-{req.id} · {req.referenceNumber || "SANS RÉF. OEM"}</p></td>
                    <td className="py-3.5 px-4">
                      <div>
                        <p className="font-semibold text-navy-900 text-xs">
                          {req.vehicle.brand} {req.vehicle.model}
                        </p>
                        <p className="text-[11px] text-text-secondary">
                          {req.vehicle.year} • {req.vehicle.engine}
                        </p>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs font-semibold text-text-primary">
                      {formatTndBudgetRange(req.minBudget, req.maxBudget)}
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <button
                        onClick={() => navigate(`/client/requests/${req.id}`)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold transition-transform hover:scale-105 ${
                          req.offersCount > 0
                            ? 'bg-purple-100 text-purple-700'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {req.offersCount} {req.offersCount === 1 ? "Offre" : "Offres"}
                      </button>
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusBadge status={req.status} />
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => navigate(`/client/requests/${req.id}`)}
                          title={"Consulter la demande"}
                          className="inline-flex items-center gap-1.5 border border-border px-3 py-1.5 font-mono text-[10px] uppercase text-accent transition-colors hover:border-accent"
                        >
                          {"Consulter"} <Eye size={13} />
                        </button>
                        {['published', 'offers_received'].includes(req.status) && (
                          <button
                    data-guest-action="request"
                    onClick={() => { setCancelReason(''); setCancelReasonDetails(''); setCancelModalId(req.id); }}
                            title={"Annuler la demande"}
                            className="p-1.5 rounded-lg border border-border hover:bg-red-50 text-danger transition-colors"
                          >
                            <XCircle size={15} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Cancel Confirmation Modal */}
      <Modal
        isOpen={!!cancelModalId}
        onClose={() => { if (!cancelling) setCancelModalId(null); }}
        title={"Annuler la demande de pièce"}
      >
        <p className="text-sm text-text-secondary">{"Les vendeurs ne pourront plus envoyer d’offres pour cette demande."}</p>
        {needsCancelReason && <div className="mt-4 space-y-2"><label className="label" htmlFor="cancel-request-reason">{"Pourquoi annulez-vous ?"} <span aria-hidden="true">*</span></label><select id="cancel-request-reason" value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} className="input-field" required><option value="">{"Sélectionnez un motif"}</option><option value="No longer needed">{"Besoin résolu ailleurs"}</option><option value="Found the part elsewhere">{"Pièce trouvée ailleurs"}</option><option value="Request details were incorrect">{"Les détails de la demande sont incorrects"}</option><option value="Other">{"Autre"}</option></select>{cancelReason === 'Other' && <textarea aria-label={"Décrire un autre motif"} value={cancelReasonDetails} onChange={(event) => setCancelReasonDetails(event.target.value)} maxLength={500} className="input-field min-h-20" placeholder={"Expliquez brièvement"} required />}</div>}
        <div className="mt-6 flex justify-end gap-3"><button onClick={() => setCancelModalId(null)} disabled={cancelling} className="btn-secondary">{"Conserver la demande"}</button><button onClick={() => void handleCancelRequest()} disabled={cancelling || (needsCancelReason && (!cancelReason || (cancelReason === 'Other' && !cancelReasonDetails.trim())))} className="btn-danger">{cancelling ? "Annulation…" : "Annuler la demande"}</button></div>
      </Modal>
    </div>
  );
};

export default ClientRequests;

