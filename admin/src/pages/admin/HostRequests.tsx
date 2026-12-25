import { frenchCatalogText } from '../../../../shared/frenchLabels.ts';
import React, { useState } from 'react';
import { useStore } from '../../store/useStore';
import { SearchInput, StatusBadge } from '../../components/ui';

export const HostRequests: React.FC = () => {
  const { requests, categories } = useStore();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');

  const filteredRequests = requests.filter(r => {
    if (statusFilter !== 'all' && r.status !== statusFilter) return false;
    if (categoryFilter !== 'all' && r.category !== categoryFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      return r.id.toLowerCase().includes(q) || r.partName.toLowerCase().includes(q) || r.clientName.toLowerCase().includes(q) || r.vehicle.brand.toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
      <div className="tds-page-banner">
        <h1 className="text-2xl font-extrabold text-navy-900">{"Talel Administration — Suivi des demandes"}</h1>
        <p className="text-sm text-text-secondary">
          {"Suivez les demandes des acheteurs, la rapidité de mise en relation et la création de devis."}
        </p>
      </div>

      <div className="card p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <SearchInput value={search} onChange={setSearch} placeholder={"Rechercher par n° de demande, acheteur ou pièce…"} />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="select-field text-xs"
        >
          <option value="all">{"Tous les statuts"}</option>
          <option value="published">{"Publié"}</option>
          <option value="offers_received">{"Offres reçues"}</option>
          <option value="offer_accepted">{"Offre acceptée"}</option>
        </select>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="select-field text-xs"
        >
          <option value="all">{"Toutes les catégories"}</option>
          {categories.map(c => (
            <option key={c.id} value={c.name}>{frenchCatalogText(c.name)}</option>
          ))}
        </select>
      </div>

      <div className="card overflow-hidden">
        <div className="border-b border-border p-5"><h2 className="text-base font-bold text-navy-900">{"Dossiers et activité"}</h2><p className="mt-1 text-xs text-text-secondary">{"Cycle des demandes sur la plateforme."}</p></div>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-border text-[11px] font-semibold text-text-secondary uppercase bg-surface-secondary/50">
                <th className="py-3 px-4">{"Identifiant de la demande et pièce"}</th>
                <th className="py-3 px-4">{"Acheteur"}</th>
                <th className="py-3 px-4 text-center">{"Offres"}</th>
                <th className="py-3 px-4">{"Étape"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-sm">
              {filteredRequests.map((r) => (
                <tr key={r.id} className="hover:bg-surface-secondary/40 transition-colors">
                  <td className="py-3.5 px-4"><p className="text-xs font-semibold text-navy-900">{r.partName}</p><p className="font-mono text-[10px] text-text-secondary">REQ-{r.id} · {r.vehicle.brand} {r.vehicle.model} · OEM {r.referenceNumber || 'N/A'}</p></td>
                  <td className="py-3.5 px-4 text-xs font-semibold text-navy-900">{r.clientName}</td>
                  <td className="py-3.5 px-4 text-center">
                    <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-purple-50 text-purple-700">
                      {r.offersCount}
                    </span>
                  </td>
                  <td className="py-3.5 px-4">
                    <StatusBadge status={r.status} />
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

export default HostRequests;

