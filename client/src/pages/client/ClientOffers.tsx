import { frenchLabel } from '../../../../shared/frenchLabels.ts';
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useClientWorkspace as useStore } from '../../data/useClientWorkspace';
import { StatusBadge, SearchInput, Avatar, Tabs, Modal } from '../../components/ui';
import { formatCurrency, formatDate } from '../../utils/helpers';
import type { Offer } from '../../types';
import { isClientResourcePending } from '../../utils/clientDataLoading';
import { retryClientResource } from '../../utils/clientDataRuntime';
import { clientOfferLabel } from '../../utils/clientOfferLabel';
import {
  Tag, Filter, ArrowUpDown, ArrowRight, ShieldCheck,
  Truck, CheckCircle, Scale, X, AlertCircle
} from 'lucide-react';

export const ClientOffers: React.FC = () => {
  const navigate = useNavigate();
  const { currentClient, requests, offers, clientDataLoadState, clientDataLoadErrors } = useStore();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'price_asc' | 'price_desc' | 'newest'>('newest');

  // Compare mode (up to 3 offers)
  const [comparingOffers, setComparingOffers] = useState<Offer[]>([]);
  const [isCompareModalOpen, setIsCompareModalOpen] = useState(false);

  // Offers for current client's requests
  const myRequests = requests.filter(r => r.clientId === currentClient.id);
  const myOffers = offers;
  const offerTotal = (offer: Offer) => offer.price * offer.quantity + offer.deliveryCost;

  const tabs = [
    { id: 'all', label: "Toutes les offres", count: myOffers.length },
    { id: 'pending', label: "En attente", count: myOffers.filter(o => o.status === 'pending').length },
    { id: 'accepted', label: "Accepté", count: myOffers.filter(o => o.status === 'accepted').length },
    { id: 'rejected', label: "Refusé", count: myOffers.filter(o => o.status === 'rejected').length },
    { id: 'withdrawn', label: "Retiré", count: myOffers.filter(o => o.status === 'withdrawn').length },
    { id: 'expired', label: "Expiré", count: myOffers.filter(o => o.status === 'expired').length },
  ];

  const filteredOffers = myOffers
    .filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (search) {
        const query = search.toLowerCase();
        const matchPart = o.partName.toLowerCase().includes(query);
        const matchBrand = o.partBrand.toLowerCase().includes(query);
        return matchPart || matchBrand;
      }
      return true;
    })
    .sort((a, b) => {
      if (sortBy === 'price_asc') return offerTotal(a) - offerTotal(b);
      if (sortBy === 'price_desc') return offerTotal(b) - offerTotal(a);
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

  const toggleCompare = (offer: Offer) => {
    if (comparingOffers.some(o => o.id === offer.id)) {
      setComparingOffers(comparingOffers.filter(o => o.id !== offer.id));
    } else {
      if (comparingOffers.length >= 3) {
        alert("Vous pouvez comparer jusqu’à 3 offres à la fois.");
        return;
      }
      setComparingOffers([...comparingOffers, offer]);
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-navy-900">{"Offres reçues des fournisseurs"}</h1>
          <p className="text-sm text-text-secondary">
            {"Consultez les devis des vendeurs vérifiés. Comparez les prix, les garanties et les modalités de livraison."}
          </p>
        </div>

        {comparingOffers.length > 0 && (
          <button
            onClick={() => setIsCompareModalOpen(true)}
            className="btn-accent flex items-center gap-2 self-start sm:self-auto shadow-md"
          >
            <Scale size={16} /> {"Comparer ("}{comparingOffers.length}{") Offres"}
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="card p-2">
        <Tabs tabs={tabs} activeTab={statusFilter} onChange={setStatusFilter} />
      </div>

      {/* Search & Sort */}
      <div className="flex flex-col sm:flex-row items-center gap-3 justify-between">
        <div className="w-full sm:w-80">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder={"Rechercher par pièce, marque ou vendeur…"}
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <span className="text-xs text-text-secondary flex items-center gap-1 font-medium">
            <ArrowUpDown size={14} /> {"Trier par :"}
          </span>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="select-field !py-2 !w-auto text-xs"
          >
            <option value="newest">{"Les plus récentes"}</option>
            <option value="price_asc">{"Prix croissant"}</option>
            <option value="price_desc">{"Prix décroissant"}</option>
          </select>
        </div>
      </div>

      {/* Offers Grid */}
      {isClientResourcePending(clientDataLoadState.offers) ? <div className="card py-16 text-center text-sm text-text-secondary">{"Chargement des offres…"}</div> : clientDataLoadState.offers === 'error' ? <div role="alert" className="card border border-red-200 bg-red-50 p-8 text-center text-sm text-red-800">{clientDataLoadErrors.offers || "Impossible de charger les offres."} <button onClick={() => void retryClientResource('offers')} className="ml-2 underline font-semibold">{"Réessayer les offres"}</button></div> : filteredOffers.length === 0 ? (
        <div className="card py-16 text-center">
          <div className="w-14 h-14 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-3 text-slate-400">
            <Tag size={24} />
          </div>
          <h3 className="text-sm font-bold text-navy-900">{"Aucune offre trouvée"}</h3>
          <p className="text-xs text-text-secondary mt-1">{"Modifiez vos filtres ou vos termes de recherche."}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredOffers.map((offer) => {
            const isComparing = comparingOffers.some(o => o.id === offer.id);
            const parentReq = myRequests.find(r => r.id === offer.requestId) ?? offer.request;

            return (
              <div
                key={offer.id}
                className={`card p-5 flex flex-col justify-between transition-all hover:shadow-md ${
                  isComparing ? 'ring-2 ring-accent' : ''
                }`}
              >
                <div>
                  {/* Target Request pill */}
                  {parentReq && (
                    <div className="mb-3 pb-2 border-b border-border flex items-center justify-between text-[11px] text-text-tertiary">
                      <span className="font-semibold text-text-secondary truncate">
                        {"Pour :"} {parentReq.vehicle?.brand ?? ''} {parentReq.vehicle?.model ?? ''}
                      </span>
                      <span className="font-mono">#{offer.requestId}</span>
                    </div>
                  )}

                  {/* Seller Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <Avatar name={clientOfferLabel(offer, myOffers)} size="sm" />
                      <div>
                        <p className="text-xs font-bold text-navy-900">{clientOfferLabel(offer, myOffers)}</p>
                      </div>
                    </div>
                    <StatusBadge status={offer.status} />
                  </div>
                  {/* Part & Price */}
                  <div className="mt-4">
                    <h3 className="text-base font-bold text-navy-900">{offer.partName}</h3>
                    <div className="mt-1 flex items-baseline gap-2">
                      <span className="text-xl font-extrabold text-navy-900">
                        {formatCurrency(offerTotal(offer))}
                      </span>
                      <span className="text-xs text-text-secondary">{"total pour"} {offer.quantity} {"élément"}{offer.quantity === 1 ? '' : 's'}</span>
                      {offer.deliveryCost > 0 ? (
                        <span className="text-xs text-text-secondary">
                          + {offer.deliveryCost} {"Livraison TND"}
                        </span>
                      ) : (
                        <span className="text-xs font-semibold text-primary">
                          {"Livraison gratuite"}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Badges specifications */}
                  <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                    <span className="px-2 py-0.5 rounded bg-surface-secondary text-text-secondary font-medium">
                      {"Marque :"} {offer.partBrand}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-surface-secondary text-text-secondary font-medium capitalize">
                      {frenchLabel(offer.condition)}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-green-50 text-green-700 font-semibold">
                      {frenchLabel(offer.warranty)}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-semibold">
                      {frenchLabel(offer.availability)}
                    </span>
                  </div>

                  <p className="text-xs text-text-secondary mt-3 line-clamp-2">
                    {offer.description}
                  </p>
                </div>

                {/* Bottom Actions */}
                <div className="mt-5 pt-3 border-t border-border flex items-center justify-between gap-2">
                  <button
                    onClick={() => toggleCompare(offer)}
                    className={`text-xs px-2.5 py-1.5 rounded-lg border font-medium flex items-center gap-1 transition-colors ${
                      isComparing
                        ? 'border-accent bg-accent text-white'
                        : 'border-border text-text-secondary hover:bg-surface-secondary'
                    }`}
                  >
                    <Scale size={13} /> {isComparing ? "Comparaison" : "Comparer"}
                  </button>

                  <button
                    onClick={() => navigate(`/client/offers/${offer.id}`)}
                    className="btn-accent text-xs py-1.5 px-3 flex items-center gap-1"
                  >
                    {"Voir les détails"} <ArrowRight size={13} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Compare Modal */}
      <Modal
        isOpen={isCompareModalOpen}
        onClose={() => setIsCompareModalOpen(false)}
        title={`Comparaison de ${comparingOffers.length} offres`}
        maxWidth="max-w-4xl"
      >
        <div className="overflow-x-auto pb-4">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-border">
                <th className="py-3 px-3 text-text-tertiary uppercase font-bold w-32">{"Indicateur"}</th>
                {comparingOffers.map((o) => (
                  <th key={o.id} className="py-3 px-3 min-w-[200px] text-navy-900 font-bold">
                    <div className="flex items-center justify-between">
                      <span>{clientOfferLabel(o, myOffers)}</span>
                      <button onClick={() => toggleCompare(o)} className="text-text-tertiary hover:text-red-500">
                        <X size={14} />
                      </button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              <tr>
                <td className="py-2.5 px-3 font-semibold text-text-secondary">{"Nom de la pièce"}</td>
                {comparingOffers.map((o) => (
                  <td key={o.id} className="py-2.5 px-3 font-bold text-navy-900">{o.partName}</td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 px-3 font-semibold text-text-secondary">{"Marque et réf."}</td>
                {comparingOffers.map((o) => (
                  <td key={o.id} className="py-2.5 px-3">{o.partBrand} ({o.referenceNumber || 'N/A'})</td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 px-3 font-semibold text-text-secondary">{"Prix unitaire"}</td>
                {comparingOffers.map((o) => (
                  <td key={o.id} className="py-2.5 px-3 font-extrabold text-navy-900 text-sm">
                    {formatCurrency(o.price)}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 px-3 font-semibold text-text-secondary">{"Quantité"}</td>
                {comparingOffers.map((o) => (
                  <td key={o.id} className="py-2.5 px-3">{o.quantity}</td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 px-3 font-semibold text-text-secondary">{"Frais de livraison"}</td>
                {comparingOffers.map((o) => (
                  <td key={o.id} className="py-2.5 px-3 font-semibold">
                    {o.deliveryCost === 0 ? "Livraison gratuite" : `${o.deliveryCost} TND (${frenchLabel(o.deliveryTime)})`}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 px-3 font-semibold text-text-secondary">{"Total du devis"}</td>
                {comparingOffers.map((o) => (
                  <td key={o.id} className="py-2.5 px-3 font-extrabold text-navy-900">{formatCurrency(offerTotal(o))}</td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 px-3 font-semibold text-text-secondary">{"État"}</td>
                {comparingOffers.map((o) => (
                  <td key={o.id} className="py-2.5 px-3 capitalize font-medium">{frenchLabel(o.condition)}</td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 px-3 font-semibold text-text-secondary">{"Garantie"}</td>
                {comparingOffers.map((o) => (
                  <td key={o.id} className="py-2.5 px-3 text-green-700 font-bold">{frenchLabel(o.warranty)}</td>
                ))}
              </tr>
              <tr>
                <td className="py-3 px-3 font-semibold text-text-secondary">Action</td>
                {comparingOffers.map((o) => (
                  <td key={o.id} className="py-3 px-3">
                    <button
                      onClick={() => {
                        setIsCompareModalOpen(false);
                        navigate(`/client/offers/${o.id}`);
                      }}
                      className="btn-accent text-xs py-1.5 px-3 w-full"
                    >
                      {"Voir et accepter"}
                    </button>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </Modal>
    </div>
  );
};

export default ClientOffers;

