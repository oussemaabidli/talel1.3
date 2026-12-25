import { frenchLabel } from '../../../../shared/frenchLabels.ts';
import React, { useState } from 'react';
import { useStore } from '../../store/useStore';
import { SearchInput, StatusBadge } from '../../components/ui';
import { formatCurrency, formatDate } from '../../utils/helpers';

export const HostOffers: React.FC = () => {
  const { offers } = useStore();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const filteredOffers = offers.filter(o => {
    if (statusFilter !== 'all' && o.status !== statusFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      return o.id.toLowerCase().includes(q) || o.sellerShop.toLowerCase().includes(q) || o.partName.toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
      <div>
        <h1 className="text-2xl font-extrabold text-navy-900">{"Talel Administration — Supervision des offres"}</h1>
        <p className="text-sm text-text-secondary">
          {"Consultez les devis des vendeurs, la cohérence des prix, les garanties et les acceptations des acheteurs."}
        </p>
      </div>

      <div className="card p-4 flex flex-col sm:flex-row items-center gap-3 justify-between">
        <div className="w-full sm:w-80">
          <h2 className="mb-2 text-sm font-bold text-navy-900">{"Filtres et recherche"}</h2>
          <SearchInput value={search} onChange={setSearch} placeholder={"Rechercher par identifiant d’offre, boutique ou pièce…"} />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="select-field !py-2 !w-auto text-xs"
        >
          <option value="all">{"Tous les statuts"}</option>
          <option value="pending">{"En attente"}</option>
          <option value="accepted">{"Accepté"}</option>
          <option value="rejected">{"Refusé"}</option>
        </select>
      </div>

      <div className="card overflow-hidden">
        <header className="flex items-end justify-between gap-4 border-b border-border p-5"><div><h2 className="text-base font-bold text-navy-900">{"Dossiers et activité"}</h2><p className="mt-1 text-xs text-text-secondary">{"Devis des vendeurs et références des demandes."}</p></div><span className="font-mono text-xs text-text-secondary">{filteredOffers.length} {"OFFRES"}</span></header>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-border text-[11px] font-semibold text-text-secondary uppercase bg-surface-secondary/50">
                <th className="py-3 px-4">{"Identifiant de l’offre et demande"}</th>
                <th className="py-3 px-4">{"Vendeur"}</th>
                <th className="py-3 px-4">{"Devis"}</th>
                <th className="py-3 px-4">{"Statut"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-sm">
              {filteredOffers.map((o) => (
                <tr key={o.id} className="hover:bg-surface-secondary/40 transition-colors">
                  <td className="py-3.5 px-4 text-xs">
                    <span className="block font-bold text-navy-900">#{o.id} · {o.partName}</span>
                    <span className="mt-1 block text-[11px] text-text-secondary">{"Demande n°"}{o.requestId} · {o.partBrand} · {frenchLabel(o.condition)}</span>
                  </td>
                  <td className="py-3.5 px-4 text-xs font-semibold text-navy-900">{o.sellerShop}</td>
                  <td className="py-3.5 px-4 text-xs font-bold text-navy-900">{formatCurrency(o.price)}<span className="mt-1 block text-[11px] font-normal text-text-secondary">{"Livraison"} {o.deliveryCost === 0 ? "inclus" : `+${formatCurrency(o.deliveryCost)}`} · {frenchLabel(o.warranty)}</span><span className="text-[10px] font-normal text-text-tertiary">{"Envoyé le"} {formatDate(o.createdAt)}</span></td>
                  <td className="py-3.5 px-4">
                    <StatusBadge status={o.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default HostOffers;

