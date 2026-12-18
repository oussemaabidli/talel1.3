import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../../store/useStore';
import { api, ApiError } from '../../api/client';
import type { Order } from '../../types';
import { Pagination, SearchInput } from '../../components/ui';
import { formatCurrency, formatDate } from '../../utils/helpers';
import { buildSellerListUrl, pageRange, type PageState } from '../../utils/seller-list';
import { Package, ArrowRight, ArrowUpDown } from 'lucide-react';

export const SellerOrders: React.FC = () => {
  const navigate = useNavigate();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'amount'>('newest');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState<PageState>({ page: 1, limit: 20, total: 0, totalPages: 0 });

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const url = buildSellerListUrl('/seller/orders', page, 20, { search, sort: sortBy });
      const result = await api.get<{ data: { items: Array<Record<string, unknown>>; pagination: PageState } }>(url);
      if (page > Math.max(1, result.data.pagination.totalPages)) { setPage(Math.max(1, result.data.pagination.totalPages)); return; }
      const mapped = result.data.items.map((raw) => {
        const offer = raw.offer as Record<string, unknown>;
        const request = raw.request as Record<string, unknown>;
        const client = raw.client as { clientProfile?: { name?: string | null } | null } | undefined;
        return { id: String(raw.id), requestId: String(raw.requestId), offerId: String(raw.offerId), clientId: '', clientName: client?.clientProfile?.name || 'Marketplace customer', sellerId: '', sellerName: '', sellerShop: '', partName: String(offer.partName), partBrand: String(offer.brand), referenceNumber: String(offer.referenceNumber), condition: String(offer.condition).toLowerCase() as Order['condition'], quantity: Number(offer.quantity), price: Number(offer.price), deliveryCost: Number(offer.deliveryFee), totalAmount: Number(raw.total ?? raw.totalAmount), deliveryMethod: 'unknown' as Order['deliveryMethod'], location: String(request.location || ''), createdAt: String(raw.createdAt) };
      });
      setOrders(mapped); setPagination(result.data.pagination); useStore.setState({ orders: mapped }); setError('');
    } catch (cause) { setError(cause instanceof ApiError ? cause.message : 'Unable to load orders.'); }
    finally { setLoading(false); }
  }, [page, search, sortBy]);
  useEffect(() => { void loadOrders(); }, [loadOrders]);

  const range = pageRange(pagination);

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-navy-900">Orders</h1>
          <p className="text-sm text-text-secondary">
            Review the orders created from your accepted offers.
          </p>
        </div>
      </div>

      {/* Search & Sort */}
      <div className="card flex flex-col gap-3 p-4">
        <h2 className="text-sm font-bold text-navy-900">Filter &amp; Search</h2>
        <div className="flex flex-col sm:flex-row items-center gap-3 justify-between">
        <div className="w-full sm:w-80">
          <SearchInput
            value={search}
            onChange={(value) => { setSearch(value); setPage(1); }}
            placeholder="Search order ID, part, or brand..."
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <span className="text-xs text-text-secondary flex items-center gap-1 font-medium">
            <ArrowUpDown size={14} /> Sort by:
          </span>
          <select
            value={sortBy}
            onChange={(e) => { setSortBy(e.target.value as 'newest' | 'amount'); setPage(1); }}
            className="select-field !py-2 !w-auto text-xs"
          >
            <option value="newest">Most Recent</option>
            <option value="amount">Highest Value</option>
          </select>
        </div>
        </div>
      </div>

      {/* Orders List */}
      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}<button className="ml-3 font-semibold underline" onClick={() => void loadOrders()}>Retry</button></div>}
      <div className="flex items-center justify-between text-xs text-text-secondary"><span>Showing <strong className="font-bold text-navy-900">{range.first}–{range.last}</strong> of <strong className="font-bold text-navy-900">{pagination.total}</strong> orders</span><span>Page {pagination.page} of {pagination.totalPages || 1}</span></div>
      {loading ? <div className="card p-12 text-center text-sm text-text-secondary">Loading orders…</div> : orders.length === 0 ? (
        <div className="card py-16 text-center">
          <Package size={36} className="text-slate-300 mx-auto mb-2" />
          <h3 className="text-sm font-bold text-navy-900">No orders found</h3>
          <p className="text-xs text-text-secondary mt-0.5">There are no orders matching this view.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => (
            <div
              key={order.id}
              onClick={() => navigate(`/seller/orders/${order.id}`)}
              className="card p-5 hover:shadow-md transition-all cursor-pointer border-slate-200 hover:border-accent/40 flex flex-col md:flex-row md:items-center justify-between gap-4 group"
            >
              <div className="flex items-start sm:items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-surface-tertiary flex items-center justify-center font-bold text-lg shrink-0">
                  📦
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-extrabold text-navy-900">#{order.id}</span>
                    <span className="text-xs text-text-tertiary">Placed {formatDate(order.createdAt)}</span>
                  </div>

                  <p className="text-sm font-bold text-navy-900 mt-1">
                    {order.partName} <span className="text-xs font-normal text-text-secondary">({order.partBrand})</span>
                  </p>

                  <p className="text-xs text-text-secondary mt-0.5">
                    Customer: <span className="font-semibold text-navy-900">{order.clientName}</span> • Destination: {order.location || 'not specified'} • Qty: {order.quantity}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between md:justify-end gap-6 pt-3 md:pt-0 border-t md:border-t-0 border-border">
                <div className="text-left md:text-right">
                  <p className="text-[11px] text-text-tertiary uppercase font-semibold">Order Total</p>
                  <p className="text-base font-extrabold text-navy-900">
                    {formatCurrency(order.totalAmount)}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 text-accent text-xs font-bold group-hover:translate-x-1 transition-transform">
                  <span>View Order Details</span>
                  <ArrowRight size={15} />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {error === '' && <Pagination currentPage={pagination.page} totalPages={pagination.totalPages} onPageChange={setPage} />}
    </div>
  );
};

export default SellerOrders;

