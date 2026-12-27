import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useClientWorkspace as useStore } from '../../data/useClientWorkspace';
import { SearchInput } from '../../components/ui';
import { formatCurrency, formatDate } from '../../utils/helpers';
import { isClientResourcePending } from '../../utils/clientDataLoading';
import { retryClientResource } from '../../utils/clientDataRuntime';
import { Package, ArrowRight, AlertCircle, ArrowUpDown } from 'lucide-react';

export const ClientOrders: React.FC = () => {
  const navigate = useNavigate();
  const { currentClient, orders, clientDataLoadState, clientDataLoadErrors } = useStore();

  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'amount'>('newest');

  const myOrders = orders.filter(o => o.clientId === currentClient.id);

  const filteredOrders = myOrders
    .filter((order) => {
      if (search) {
        const query = search.toLowerCase();
        const matchId = order.id.toLowerCase().includes(query);
        const matchPart = order.partName.toLowerCase().includes(query);
        const matchSeller = order.sellerShop.toLowerCase().includes(query);
        return matchId || matchPart || matchSeller;
      }
      return true;
    })
    .sort((a, b) => {
      if (sortBy === 'amount') return b.totalAmount - a.totalAmount;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-navy-900">{"Mes commandes"}</h1>
          <p className="text-sm text-text-secondary">
            {"Consultez les pièces et les détails des commandes correspondant aux offres acceptées."}
          </p>
        </div>
      </div>

      {/* Filter and Search */}
      <div className="card flex flex-col gap-3 p-4">
        <h2 className="text-sm font-bold text-navy-900">{"Filtres et recherche"}</h2>
        <div className="flex flex-col sm:flex-row items-center gap-3 justify-between">
        <div className="w-full sm:w-80">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder={"Rechercher par n° de commande, pièce ou vendeur…"}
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
            <option value="amount">{"Montant le plus élevé"}</option>
          </select>
        </div>
        </div>
      </div>

      {/* Orders List / Cards */}
      {isClientResourcePending(clientDataLoadState.orders) ? <div className="card py-16 text-center text-sm text-text-secondary">{"Chargement des commandes…"}</div> : clientDataLoadState.orders === 'error' ? <div role="alert" className="card border border-red-200 bg-red-50 p-8 text-center text-sm text-red-800">{clientDataLoadErrors.orders || "Impossible de charger les commandes."} <button onClick={() => void retryClientResource('orders')} className="ml-2 underline font-semibold">{"Réessayer les commandes"}</button></div> : filteredOrders.length === 0 ? (
        <div className="card py-16 text-center">
          <div className="w-14 h-14 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-3 text-slate-400">
            <Package size={24} />
          </div>
          <h3 className="text-sm font-bold text-navy-900">{"Aucune commande trouvée"}</h3>
            <p className="text-xs text-text-secondary mt-1">{"Les offres acceptées apparaîtront ici."}</p>
        </div>
      ) : (
        <section aria-labelledby="orders-records-heading" className="card overflow-hidden">
          <header className="flex items-end justify-between gap-4 border-b border-border p-5">
            <div><h2 id="orders-records-heading" className="text-base font-bold text-navy-900">{"Liste des commandes"}</h2><p className="mt-1 text-xs text-text-secondary">{"Détails de la pièce et de l’achat."}</p></div>
            <span className="font-mono text-xs text-text-secondary">{filteredOrders.length} {"COMMANDES"}</span>
          </header>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left">
              <thead><tr className="text-[11px] uppercase"><th className="px-4 py-3">{"Commande et pièce"}</th><th className="px-4 py-3">{"Fournisseur"}</th><th className="px-4 py-3">{"Passée"}</th><th className="px-4 py-3 text-right">Total</th><th className="px-4 py-3 text-right">{"Détails"}</th></tr></thead>
              <tbody>{filteredOrders.map((order) => <tr key={order.id} className="hover:bg-surface-secondary">
                  <td className="px-4 py-4"><button onClick={() => navigate(`/client/orders/${order.id}`)} className="text-left"><span className="block text-xs font-semibold text-navy-900">{order.partName}</span><span className="mt-1 block font-mono text-[10px] text-text-secondary">#{order.id} · {order.sellerShop}</span></button></td>
                  <td className="px-4 py-4 text-xs text-text-secondary">{order.sellerShop}</td>
                  <td className="px-4 py-4 text-xs text-text-secondary">{formatDate(order.createdAt)}</td>
                  <td className="px-4 py-4 text-right font-mono text-sm font-bold text-navy-900">{formatCurrency(order.totalAmount)}</td>
                  <td className="px-4 py-4 text-right"><button onClick={() => navigate(`/client/orders/${order.id}`)} className="inline-flex items-center gap-1 text-xs font-semibold text-accent">{"Voir"} <ArrowRight size={12} /></button></td>
                </tr>)}</tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};

export default ClientOrders;

