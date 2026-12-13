import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../../store/useStore';
import { StatusBadge, SearchInput, Tabs } from '../../components/ui';
import { formatCurrency, formatDate } from '../../utils/helpers';
import { isClientResourcePending } from '../../utils/clientDataLoading';
import { retryClientResource } from '../../utils/clientDataRuntime';
import {
  Package, Search, ArrowRight, Truck, Clock, CheckCircle2,
  AlertCircle, ArrowUpDown
} from 'lucide-react';

export const ClientOrders: React.FC = () => {
  const navigate = useNavigate();
  const { currentClient, orders, offers, clientDataLoadState, clientDataLoadErrors } = useStore();

  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState('all');
  const [sortBy, setSortBy] = useState<'newest' | 'amount'>('newest');

  const myOrders = orders.filter(o => o.clientId === currentClient.id);

  const tabs = [
    { id: 'all', label: 'All', count: myOrders.length },
    {
      id: 'active',
      label: 'Active',
      count: myOrders.filter(o => !['completed', 'cancelled'].includes(o.status)).length
    },
    { id: 'preparing', label: 'Preparing', count: myOrders.filter(o => o.status === 'preparing').length },
    { id: 'ready', label: 'Ready', count: myOrders.filter(o => o.status === 'ready').length },
    { id: 'delivery', label: 'In Transit', count: myOrders.filter(o => o.status === 'delivery').length },
    { id: 'completed', label: 'Delivered', count: myOrders.filter(o => o.status === 'completed').length },
    { id: 'cancelled', label: 'Cancelled', count: myOrders.filter(o => o.status === 'cancelled').length },
  ];

  const filteredOrders = myOrders
    .filter((order) => {
      if (activeTab === 'active' && ['completed', 'cancelled'].includes(order.status)) return false;
      if (activeTab !== 'all' && activeTab !== 'active' && order.status !== activeTab) return false;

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
          <h1 className="text-2xl font-extrabold text-navy-900">My Orders</h1>
          <p className="text-sm text-text-secondary">
            Track active deliveries, courier status, and completed spare-parts purchases.
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="card p-2">
        <Tabs tabs={tabs} activeTab={activeTab} onChange={setActiveTab} />
      </div>

      {/* Filter and Search */}
      <div className="card flex flex-col gap-3 p-4">
        <h2 className="text-sm font-bold text-navy-900">Filter &amp; Search</h2>
        <div className="flex flex-col sm:flex-row items-center gap-3 justify-between">
        <div className="w-full sm:w-80">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search by Order ID, part, or seller..."
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <span className="text-xs text-text-secondary flex items-center gap-1 font-medium">
            <ArrowUpDown size={14} /> Sort by:
          </span>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="select-field !py-2 !w-auto text-xs"
          >
            <option value="newest">Most Recent</option>
            <option value="amount">Highest Amount</option>
          </select>
        </div>
        </div>
      </div>

      {/* Orders List / Cards */}
      {isClientResourcePending(clientDataLoadState.orders) ? <div className="card py-16 text-center text-sm text-text-secondary">Loading orders…</div> : clientDataLoadState.orders === 'error' ? <div role="alert" className="card border border-red-200 bg-red-50 p-8 text-center text-sm text-red-800">{clientDataLoadErrors.orders || 'Orders could not be loaded.'} <button onClick={() => void retryClientResource('orders')} className="ml-2 underline font-semibold">Retry orders</button></div> : filteredOrders.length === 0 ? (
        <div className="card py-16 text-center">
          <div className="w-14 h-14 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-3 text-slate-400">
            <Package size={24} />
          </div>
          <h3 className="text-sm font-bold text-navy-900">No orders found</h3>
          <p className="text-xs text-text-secondary mt-1">
            There are currently no orders in this status category.
          </p>
        </div>
      ) : (
        <section aria-labelledby="orders-records-heading" className="card overflow-hidden">
          <header className="flex items-end justify-between gap-4 border-b border-border p-5">
            <div><h2 id="orders-records-heading" className="text-base font-bold text-navy-900">Records &amp; Activity</h2><p className="mt-1 text-xs text-text-secondary">Delivery progress and completed purchases.</p></div>
            <span className="font-mono text-xs text-text-secondary">{filteredOrders.length} ORDERS</span>
          </header>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left">
              <thead><tr className="text-[11px] uppercase"><th className="px-4 py-3">Order &amp; Part</th><th className="px-4 py-3">Supplier</th><th className="px-4 py-3">Delivery ETA</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Total</th></tr></thead>
              <tbody>{filteredOrders.map((order) => {
                const offer = offers.find((item) => item.id === order.offerId);
                return <tr key={order.id} className="hover:bg-surface-secondary">
                  <td className="px-4 py-4"><button onClick={() => navigate(`/client/orders/${order.id}`)} className="text-left"><span className="block text-xs font-semibold text-navy-900">{order.partName}</span><span className="mt-1 block font-mono text-[10px] text-text-secondary">#{order.id} · {order.sellerShop}</span></button></td>
                  <td className="px-4 py-4 text-xs text-text-secondary">{order.sellerShop}</td>
                  <td className="px-4 py-4 text-xs text-text-secondary">{offer?.deliveryTime || 'See order tracking'}<span className="mt-1 block text-[10px]">Placed {formatDate(order.createdAt)}</span></td>
                  <td className="px-4 py-4"><StatusBadge status={order.status} label={order.status === 'completed' ? 'Delivered' : undefined} /></td>
                  <td className="px-4 py-4 text-right font-mono text-sm font-bold text-navy-900">{formatCurrency(order.totalAmount)}<button onClick={() => navigate(`/client/orders/${order.id}`)} className="ml-3 inline-flex items-center gap-1 text-[10px] font-semibold text-accent">Track <ArrowRight size={12} /></button></td>
                </tr>;
              })}</tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};

export default ClientOrders;

