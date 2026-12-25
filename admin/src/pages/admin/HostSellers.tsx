import React, { useState } from 'react';
import { useStore } from '../../store/useStore';
import { SearchInput, Avatar, VerifiedBadge, ConfirmModal } from '../../components/ui';
import { hostApi } from '../../api/host';
import RegistrationDetailsModal from '../../components/RegistrationDetailsModal';
import AccountActivityModal from '../../components/AccountActivityModal';

export const HostSellers: React.FC = () => {
  const { sellers, toggleUserStatus, addToast } = useStore();
  const [search, setSearch] = useState('');
  const [toggleId, setToggleId] = useState<string | null>(null);
  const [registrationId, setRegistrationId] = useState<string | null>(null);
  const [activitySeller, setActivitySeller] = useState<{ id: string; name: string } | null>(null);

  const filteredSellers = sellers.filter(s => {
    if (search) {
      const q = search.toLowerCase();
      return s.shopName.toLowerCase().includes(q) || s.name.toLowerCase().includes(q) || s.city.toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
      <div>
        <h1 className="text-2xl font-extrabold text-navy-900">{"Talel Administration — Annuaire des vendeurs et fournisseurs"}</h1>
        <p className="text-sm text-text-secondary">
          {"Suivez les comptes vendeurs, l’activité de la plateforme et l’accès aux boutiques."}
        </p>
      </div>

      <div className="card p-4 flex flex-col sm:flex-row items-center gap-3 justify-between">
        <div className="w-full sm:w-80">
          <h2 className="mb-2 text-sm font-bold text-navy-900">{"Filtres et recherche"}</h2>
          <SearchInput value={search} onChange={setSearch} placeholder={"Rechercher par nom de boutique ou ville…"} />
        </div>
        <span className="text-xs text-text-secondary font-medium">
          {"Vendeurs approuvés :"} <strong className="text-navy-900 font-bold">{sellers.filter((seller) => seller.isVerified).length}</strong>
        </span>
      </div>

      <div className="card overflow-hidden">
        <header className="flex items-end justify-between gap-4 border-b border-border p-5"><div><h2 className="text-base font-bold text-navy-900">{"Dossiers et activité"}</h2><p className="mt-1 text-xs text-text-secondary">{"Inscription vendeur et accès à la boutique."}</p></div><span className="font-mono text-xs text-text-secondary">{filteredSellers.length} {"FOURNISSEURS"}</span></header>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-border text-[11px] font-semibold text-text-secondary uppercase bg-surface-secondary/50">
                <th className="py-3 px-4">{"Fournisseur et inscription"}</th>
                <th className="py-3 px-4">{"Ville"}</th>
                <th className="py-3 px-4">{"commandes"}</th>
                <th className="py-3 px-4">{"Approbation"}</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-sm">
              {filteredSellers.map((seller) => (
                <tr key={seller.id} className="hover:bg-surface-secondary/40 transition-colors">
                  <td className="py-3.5 px-4">
                    <div className="flex items-center gap-3">
                      <Avatar name={seller.shopName} size="sm" />
                      <div>
                        <div className="flex items-center gap-1">
                          <p className="font-bold text-navy-900 text-xs">{seller.shopName}</p>
                          {seller.isVerified && <VerifiedBadge />}
                        </div>
                        <p className="text-[11px] text-text-secondary">{seller.name} • {seller.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-xs font-medium text-navy-900">{seller.city}</td>
                  <td className="py-3.5 px-4 text-xs font-bold text-navy-900">{seller.totalSales}</td>
                  <td className="py-3.5 px-4 text-xs">
                    <span className="rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-bold text-green-800">
                      {"Approuvé automatiquement"}
                    </span>
                    <span className={`ml-2 px-2 py-0.5 rounded-full font-semibold text-[11px] ${
                      seller.isActive ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'
                    }`}>
                      {seller.isActive ? "Actif" : "Suspendu"}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <button onClick={() => setActivitySeller({ id: seller.id, name: seller.shopName })} className="mr-2 whitespace-nowrap text-xs font-semibold text-accent hover:underline">{"Consulter l’activité"}</button>
                    <button onClick={() => setRegistrationId(seller.id)} className="mr-2 text-xs font-semibold text-accent hover:underline">{"Voir l’inscription"}</button>
                    <button
                      onClick={() => setToggleId(seller.id)}
                      className={`text-xs px-2.5 py-1 rounded-lg border font-semibold ${
                        seller.isActive ? 'border-border text-danger hover:bg-red-50' : 'border-green-200 text-green-700 bg-green-50'
                      }`}
                    >
                      {seller.isActive ? "Suspendre" : "Activer"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmModal
        isOpen={!!toggleId}
        onClose={() => setToggleId(null)}
        onConfirm={async () => {
          if (toggleId) {
            const seller = sellers.find((entry) => entry.id === toggleId);
            try {
              await hostApi(`/host/users/${encodeURIComponent(toggleId)}/status`, { method: 'PATCH', body: JSON.stringify({ isActive: !seller?.isActive }) });
              toggleUserStatus(toggleId); addToast('success', "Statut du compte vendeur mis à jour"); setToggleId(null);
            } catch (error) { addToast('error', error instanceof Error ? error.message : "Impossible de mettre à jour le compte."); }
          }
        }}
        title={"Modifier le statut du vendeur"}
        message={"Voulez-vous modifier l’accès de ce vendeur à sa boutique ?"}
        confirmText={"Confirmer"}
      />
      {registrationId ? <RegistrationDetailsModal userId={registrationId} role="SELLER" onClose={() => setRegistrationId(null)} /> : null}
      {activitySeller ? <AccountActivityModal userId={activitySeller.id} accountName={activitySeller.name} role="SELLER" onClose={() => setActivitySeller(null)} /> : null}
    </div>
  );
};

export default HostSellers;

