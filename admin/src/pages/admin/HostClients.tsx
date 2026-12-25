import React, { useState } from 'react';
import { useStore } from '../../store/useStore';
import { SearchInput, Avatar, ConfirmModal } from '../../components/ui';
import { Car } from 'lucide-react';
import { hostApi } from '../../api/host';
import RegistrationDetailsModal from '../../components/RegistrationDetailsModal';
import AccountActivityModal from '../../components/AccountActivityModal';

export const HostClients: React.FC = () => {
  const { clients, toggleUserStatus, addToast } = useStore();
  const [search, setSearch] = useState('');
  const [toggleId, setToggleId] = useState<string | null>(null);
  const [registrationId, setRegistrationId] = useState<string | null>(null);
  const [activityClient, setActivityClient] = useState<{ id: string; name: string } | null>(null);

  const filteredClients = clients.filter(c => {
    if (search) {
      const q = search.toLowerCase();
      return c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q) || c.city.toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
      <div>
        <h1 className="text-2xl font-extrabold text-navy-900">{"Talel Administration — Annuaire des clients"}</h1>
        <p className="text-sm text-text-secondary">
          {"Suivez les propriétaires de véhicules inscrits, la taille de leurs garages et les transactions."}
        </p>
      </div>

      <div className="card p-4 flex flex-col sm:flex-row items-center gap-3 justify-between">
        <div className="w-full sm:w-80">
          <h2 className="mb-2 text-sm font-bold text-navy-900">{"Filtres et recherche"}</h2>
          <SearchInput value={search} onChange={setSearch} placeholder={"Rechercher par nom ou e-mail du client…"} />
        </div>
        <span className="text-xs text-text-secondary font-medium">
          {"Total des acheteurs :"} <strong className="text-navy-900 font-bold">{clients.length}</strong>
        </span>
      </div>

      <div className="card overflow-hidden">
        <header className="flex items-end justify-between gap-4 border-b border-border p-5"><div><h2 className="text-base font-bold text-navy-900">{"Dossiers et activité"}</h2><p className="mt-1 text-xs text-text-secondary">{"Comptes clients inscrits et activité sur la plateforme."}</p></div><span className="font-mono text-xs text-text-secondary">{filteredClients.length} CLIENTS</span></header>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-border text-[11px] font-semibold text-text-secondary uppercase bg-surface-secondary/50">
                <th className="py-3 px-4">Client</th>
                <th className="py-3 px-4">{"Ville"}</th>
                <th className="py-3 px-4">{"Véhicules"}</th>
                <th className="py-3 px-4">{"Demandes"}</th>
                <th className="py-3 px-4">{"commandes"}</th>
                <th className="py-3 px-4">{"Statut"}</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-sm">
              {filteredClients.map((client) => (
                <tr key={client.id} className="hover:bg-surface-secondary/40 transition-colors">
                  <td className="py-3.5 px-4">
                    <div className="flex items-center gap-3">
                      <Avatar name={client.name} size="sm" />
                      <div>
                        <p className="font-bold text-navy-900 text-xs">{client.name}</p>
                        <p className="text-[11px] text-text-secondary">{client.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-xs font-medium text-navy-900">{client.city}</td>
                  <td className="py-3.5 px-4 text-xs"><span className="inline-flex items-center gap-1 font-semibold text-accent"><Car size={13} />{client.savedVehicles.length}</span></td>
                  <td className="py-3.5 px-4 text-xs font-bold text-navy-900">{client.totalRequests}</td>
                  <td className="py-3.5 px-4 text-xs font-bold text-navy-900">{client.totalOrders}</td>
                  <td className="py-3.5 px-4 text-xs">
                    <span className={`px-2 py-0.5 rounded-full font-semibold text-[11px] ${
                      client.isActive ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'
                    }`}>
                      {client.isActive ? "Actif" : "Suspendu"}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <button onClick={() => setActivityClient({ id: client.id, name: client.name })} className="mr-2 whitespace-nowrap text-xs font-semibold text-accent hover:underline">{"Consulter l’activité"}</button>
                    <button onClick={() => setRegistrationId(client.id)} className="mr-2 text-xs font-semibold text-accent hover:underline">{"Voir l’inscription"}</button>
                    <button
                      onClick={() => setToggleId(client.id)}
                      className={`text-xs px-2.5 py-1 rounded-lg border font-semibold ${
                        client.isActive ? 'border-border text-danger hover:bg-red-50' : 'border-green-200 text-green-700 bg-green-50'
                      }`}
                    >
                      {client.isActive ? "Suspendre" : "Activer"}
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
            const client = clients.find((entry) => entry.id === toggleId);
            try {
              await hostApi(`/host/users/${encodeURIComponent(toggleId)}/status`, { method: 'PATCH', body: JSON.stringify({ isActive: !client?.isActive }) });
              toggleUserStatus(toggleId); addToast('success', "Statut du client mis à jour"); setToggleId(null);
            } catch (error) { addToast('error', error instanceof Error ? error.message : "Impossible de mettre à jour le compte."); }
          }
        }}
        title={"Modifier le statut du client"}
        message={"Voulez-vous modifier l’accès de ce client à la plateforme ?"}
        confirmText={"Confirmer"}
      />
      {registrationId ? <RegistrationDetailsModal userId={registrationId} role="CLIENT" onClose={() => setRegistrationId(null)} /> : null}
      {activityClient ? <AccountActivityModal userId={activityClient.id} accountName={activityClient.name} role="CLIENT" onClose={() => setActivityClient(null)} /> : null}
    </div>
  );
};

export default HostClients;

