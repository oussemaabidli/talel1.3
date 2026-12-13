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
        <h1 className="text-2xl font-extrabold text-navy-900">Talel Admin — Offer Supervision</h1>
        <p className="text-sm text-text-secondary">
          Audit quotes submitted by sellers, pricing consistency, warranty terms, and buyer acceptances.
        </p>
      </div>

      <div className="card p-4 flex flex-col sm:flex-row items-center gap-3 justify-between">
        <div className="w-full sm:w-80">
          <h2 className="mb-2 text-sm font-bold text-navy-900">Filter &amp; Search</h2>
          <SearchInput value={search} onChange={setSearch} placeholder="Search offer ID, shop, part..." />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="select-field !py-2 !w-auto text-xs"
        >
          <option value="all">All Statuses</option>
          <option value="pending">Pending</option>
          <option value="accepted">Accepted</option>
          <option value="rejected">Rejected</option>
        </select>
      </div>

      <div className="card overflow-hidden">
        <header className="flex items-end justify-between gap-4 border-b border-border p-5"><div><h2 className="text-base font-bold text-navy-900">Records &amp; Activity</h2><p className="mt-1 text-xs text-text-secondary">Seller quotes and request references.</p></div><span className="font-mono text-xs text-text-secondary">{filteredOffers.length} OFFERS</span></header>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-border text-[11px] font-semibold text-text-secondary uppercase bg-surface-secondary/50">
                <th className="py-3 px-4">Offer ID &amp; Request</th>
                <th className="py-3 px-4">Seller</th>
                <th className="py-3 px-4">Quote</th>
                <th className="py-3 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-sm">
              {filteredOffers.map((o) => (
                <tr key={o.id} className="hover:bg-surface-secondary/40 transition-colors">
                  <td className="py-3.5 px-4 text-xs">
                    <span className="block font-bold text-navy-900">#{o.id} · {o.partName}</span>
                    <span className="mt-1 block text-[11px] text-text-secondary">Request #{o.requestId} · {o.partBrand} · {o.condition}</span>
                  </td>
                  <td className="py-3.5 px-4 text-xs font-semibold text-navy-900">{o.sellerShop}</td>
                  <td className="py-3.5 px-4 text-xs font-bold text-navy-900">{formatCurrency(o.price)}<span className="mt-1 block text-[11px] font-normal text-text-secondary">Delivery {o.deliveryCost === 0 ? 'included' : `+${formatCurrency(o.deliveryCost)}`} · {o.warranty}</span><span className="text-[10px] font-normal text-text-tertiary">Sent {formatDate(o.createdAt)}</span></td>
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

