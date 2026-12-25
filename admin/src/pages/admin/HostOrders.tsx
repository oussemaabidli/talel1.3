import React, { useState } from 'react';
import { useStore } from '../../store/useStore';
import { SearchInput } from '../../components/ui';
import { formatCurrency, formatDate } from '../../utils/helpers';

export const HostOrders: React.FC = () => {
  const orders = useStore((state) => state.orders);
  const [search, setSearch] = useState('');

  const filteredOrders = orders.filter((order) => {
    if (!search) return true;
    const query = search.toLowerCase();
    return order.id.toLowerCase().includes(query)
      || order.clientName.toLowerCase().includes(query)
      || order.sellerShop.toLowerCase().includes(query)
      || order.partName.toLowerCase().includes(query);
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
      <div>
        <h1 className="text-2xl font-extrabold text-navy-900">{"commandes de la plateforme"}</h1>
        <p className="text-sm text-text-secondary">{"Consultez les commandes, leurs participants et les montants enregistrés."}</p>
      </div>

      <div className="card p-4">
        <h2 className="mb-2 text-sm font-bold text-navy-900">{"Rechercher des commandes"}</h2>
        <div className="max-w-md">
          <SearchInput value={search} onChange={setSearch} placeholder={"Rechercher par n° de commande, acheteur, vendeur ou pièce…"} />
        </div>
      </div>

      <div className="card overflow-hidden">
        <header className="flex items-end justify-between gap-4 border-b border-border p-5">
          <div>
            <h2 className="text-base font-bold text-navy-900">{"Liste des commandes"}</h2>
            <p className="mt-1 text-xs text-text-secondary">{"Offres acceptées sur la plateforme."}</p>
          </div>
          <span className="font-mono text-xs text-text-secondary">{filteredOrders.length} {"COMMANDES"}</span>
        </header>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-border text-[11px] font-semibold text-text-secondary uppercase bg-surface-secondary/50">
                <th className="py-3 px-4">{"Commande"}</th>
                <th className="py-3 px-4">{"Acheteur / vendeur"}</th>
                <th className="py-3 px-4">{"Passée"}</th>
                <th className="py-3 px-4 text-right">{"Valeur enregistrée"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-sm">
              {filteredOrders.map((order) => (
                <tr key={order.id} className="hover:bg-surface-secondary/40 transition-colors">
                  <td className="py-3.5 px-4 text-xs">
                    <span className="block font-bold text-navy-900">#{order.id} · {order.partName}</span>
                    <span className="mt-1 block text-[11px] text-text-secondary">{order.partBrand} {"· Qté"} {order.quantity}</span>
                  </td>
                  <td className="py-3.5 px-4 text-xs">
                    <span className="block font-semibold text-navy-900">{order.clientName}</span>
                    <span className="mt-1 block text-[11px] text-text-secondary">{order.sellerShop}</span>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-text-secondary">{formatDate(order.createdAt)}</td>
                  <td className="py-3.5 px-4 text-right text-xs font-bold text-navy-900">{formatCurrency(order.totalAmount)}</td>
                </tr>
              ))}
              {filteredOrders.length === 0 && (
                <tr><td colSpan={4} className="p-8 text-center text-sm text-text-secondary">{"Aucune commande ne correspond à cette recherche."}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default HostOrders;
