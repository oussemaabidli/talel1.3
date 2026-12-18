import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../../store/useStore';
import { api, ApiError } from '../../api/client';
import { Pagination, StatusBadge, SearchInput, Tabs } from '../../components/ui';
import { formatCurrency, formatDate } from '../../utils/helpers';
import { normalizeTndAmount } from '../../../../shared/money.ts';
import { buildSellerListUrl, pageRange, type PageState } from '../../utils/seller-list';
import {
  Tag, Search, ArrowRight, Eye, Clock, CheckCircle2,
  XCircle, ArrowUpDown
} from 'lucide-react';
import type { Offer, SparePartRequest } from '../../types';

export const SellerOffers: React.FC = () => {
  const navigate = useNavigate();
  const [offers, setOffers] = useState<Offer[]>([]);
  const [requests, setRequests] = useState<SparePartRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editingOfferId, setEditingOfferId] = useState<string | null>(null);
  const [editPrice, setEditPrice] = useState('');
  const [actionError, setActionError] = useState('');
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState('all');
  const [sortBy, setSortBy] = useState<'newest' | 'price'>('newest');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState<PageState>({ page: 1, limit: 20, total: 0, totalPages: 0 });
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});

  const loadOffers = useCallback(async () => {
    setLoading(true);
    try {
      const status = activeTab === 'all' ? undefined : activeTab.toUpperCase();
      const url = buildSellerListUrl('/seller/offers', page, 20, { search, status, sort: sortBy });
      const result = await api.get<{ data: Array<Record<string, unknown>>; pagination: PageState; statusCounts: Record<string, number> }>(url);
      if (page > Math.max(1, result.pagination.totalPages)) { setPage(Math.max(1, result.pagination.totalPages)); return; }
      const requestMap = new Map<string, SparePartRequest>();
      const mapped = result.data.map((raw) => {
        const req = raw.request as Record<string, unknown>;
        if (req) requestMap.set(String(req.id), { id: String(req.id), clientId: '', clientName: 'Marketplace request', vehicle: { id: '', brand: String(req.vehicleMake || ''), model: String(req.vehicleModel || ''), year: Number(req.vehicleYear || 0), engine: '' }, category: String(req.category || ''), partName: String(req.partName || ''), referenceNumber: req.oemReference ? String(req.oemReference) : undefined, quantity: Number(req.quantity || 0), condition: String(req.condition || 'EITHER').toLowerCase() as SparePartRequest['condition'], description: String(req.description || ''), images: [], minBudget: normalizeTndAmount(req.minBudget), maxBudget: normalizeTndAmount(req.maxBudget), deliveryMethod: String(req.deliveryMethod || 'unknown').toLowerCase() as SparePartRequest['deliveryMethod'], location: String(req.location || ''), status: String(req.status || 'PUBLISHED').toLowerCase() as SparePartRequest['status'], offersCount: Number((req._count as { offers?: number } | undefined)?.offers || 0), createdAt: String(req.createdAt || ''), updatedAt: String(req.updatedAt || '') });
        return { id: String(raw.id), requestId: String(raw.requestId), sellerId: '', sellerName: '', sellerShop: '', sellerRating: 0, sellerReviews: 0, sellerVerified: true, sellerAvatar: '', partName: String(raw.partName), partBrand: String(raw.brand), referenceNumber: String(raw.referenceNumber), condition: String(raw.condition).toLowerCase() as Offer['condition'], price: Number(raw.price), quantity: Number(raw.quantity), availability: '', warranty: String(raw.warranty), deliveryMethod: 'unknown' as Offer['deliveryMethod'], deliveryCost: Number(raw.deliveryFee), deliveryTime: String(raw.estimatedDelivery), description: String(raw.description), images: [], status: String(raw.status).toLowerCase() as Offer['status'], createdAt: String(raw.createdAt), expiresAt: '' };
      });
      setOffers(mapped); setRequests([...requestMap.values()]); setPagination(result.pagination); setStatusCounts(result.statusCounts); useStore.setState({ offers: mapped, requests: [...requestMap.values()] }); setError('');
    } catch (cause) { setError(cause instanceof ApiError ? cause.message : 'Unable to load offers.'); }
    finally { setLoading(false); }
  }, [activeTab, page, search, sortBy]);
  useEffect(() => { void loadOffers(); }, [loadOffers]);

  const savePrice = async (offerId: string) => {
    const price = Number(editPrice);
    if (!Number.isFinite(price) || price <= 0) {
      setActionError('Enter a valid price greater than zero.');
      return;
    }
    try {
      await api.put(`/seller/offers/${encodeURIComponent(offerId)}`, { price });
      setEditingOfferId(null);
      setActionError('');
      await loadOffers();
    } catch (cause) {
      setActionError(cause instanceof ApiError ? cause.message : 'Unable to update this offer.');
    }
  };

  const withdrawOffer = async (offerId: string) => {
    try {
      await api.patch(`/seller/offers/${encodeURIComponent(offerId)}`, { status: 'WITHDRAWN' });
      setActionError('');
      await loadOffers();
    } catch (cause) {
      setActionError(cause instanceof ApiError ? cause.message : 'Unable to withdraw this offer.');
    }
  };

  const statusCount = (key: string) => statusCounts[key] ?? 0;
  const tabs = [
    { id: 'all', label: 'All My Offers', count: Object.values(statusCounts).reduce((sum, count) => sum + count, 0) },
    { id: 'pending', label: 'Pending', count: statusCount('PENDING') },
    { id: 'accepted', label: 'Accepted', count: statusCount('ACCEPTED') },
    { id: 'rejected', label: 'Rejected', count: statusCount('REJECTED') },
    { id: 'withdrawn', label: 'Withdrawn', count: statusCount('WITHDRAWN') },
    { id: 'expired', label: 'Expired', count: statusCount('EXPIRED') },
  ];
  const range = pageRange(pagination);

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-navy-900">My Sent Offers</h1>
          <p className="text-sm text-text-secondary">
            Track quotes submitted to buyers and their acceptance status.
          </p>
        </div>
        <button
          onClick={() => navigate('/seller/requests')}
          className="btn-primary flex items-center gap-2 self-start sm:self-auto"
        >
          <Tag size={16} /> Browse New Requests
        </button>
      </div>

      {/* Tabs */}
      <div className="card p-2">
        <Tabs tabs={tabs} activeTab={activeTab} onChange={(tab) => { setActiveTab(tab); setPage(1); }} />
      </div>

      {/* Search & Sort */}
      <div className="card flex flex-col gap-3 p-4">
        <h2 className="text-sm font-bold text-navy-900">Filter &amp; Search</h2>
        <div className="flex flex-col sm:flex-row items-center gap-3 justify-between">
        <div className="w-full sm:w-80">
          <SearchInput
            value={search}
            onChange={(value) => { setSearch(value); setPage(1); }}
            placeholder="Search offer ID, part, or brand..."
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <span className="text-xs text-text-secondary flex items-center gap-1 font-medium">
            <ArrowUpDown size={14} /> Sort by:
          </span>
          <select
            value={sortBy}
            onChange={(e) => { setSortBy(e.target.value as 'newest' | 'price'); setPage(1); }}
            className="select-field !py-2 !w-auto text-xs"
          >
            <option value="newest">Most Recent</option>
            <option value="price">Highest Price</option>
          </select>
        </div>
        </div>
      </div>

      {/* Offers Table */}
      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}<button className="ml-3 font-semibold underline" onClick={() => void loadOffers()}>Retry</button></div>}
      {actionError && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{actionError}<button className="ml-3 font-semibold underline" onClick={() => setActionError('')}>Dismiss</button></div>}
      <div className="flex items-center justify-between text-xs text-text-secondary"><span>Showing <strong className="font-bold text-navy-900">{range.first}–{range.last}</strong> of <strong className="font-bold text-navy-900">{pagination.total}</strong> offers</span><span>Page {pagination.page} of {pagination.totalPages || 1}</span></div>
      <section className="card overflow-hidden" aria-labelledby="seller-offers-records">
        <header className="flex items-end justify-between gap-4 border-b border-border p-5"><div><h2 id="seller-offers-records" className="text-base font-bold text-navy-900">Records &amp; Activity</h2><p className="mt-1 text-xs text-text-secondary">Quotes submitted to buyers and their acceptance status.</p></div><span className="font-mono text-xs text-text-secondary">{pagination.total} OFFERS</span></header>
        {loading ? <div className="p-12 text-center text-sm text-text-secondary">Loading offers…</div> : offers.length === 0 ? (
          <div className="py-16 text-center">
            <Tag size={36} className="text-slate-300 mx-auto mb-2" />
            <h3 className="text-sm font-bold text-navy-900">No offers found</h3>
            <p className="text-xs text-text-secondary mt-0.5">You have no offers matching this filter.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-border text-[11px] font-semibold text-text-secondary uppercase bg-surface-secondary/50">
                  <th className="py-3 px-4">Request &amp; Part</th>
                  <th className="py-3 px-4">Condition</th>
                  <th className="py-3 px-4">Quoted Price</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Sent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-sm">
                {offers.map((o) => {
                  const req = requests.find(r => r.id === o.requestId);

                  return (
                    <tr key={o.id} className="hover:bg-surface-secondary/40 transition-colors">
                      <td className="py-3.5 px-4">
                        <span className="font-semibold text-navy-900 text-xs">{o.partName}</span>
                        {req && (
                          <p className="font-mono text-[10px] text-text-secondary">REQ-{o.requestId} · OFR-{o.id} · {req.vehicle.brand} {req.vehicle.model}</p>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs"><span className="block font-medium text-navy-900">{o.condition}</span><span className="text-[10px] text-text-secondary">{o.partBrand}</span>
                      </td>
                      <td className="py-3.5 px-4 font-bold text-xs text-navy-900">
                        {formatCurrency(o.price)}
                        {o.deliveryCost > 0 && (
                          <span className="text-[10px] text-text-secondary block font-normal">
                            + {formatCurrency(o.deliveryCost)} delivery
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusBadge status={o.status} />
                      </td>
                      <td className="py-3.5 px-4 text-xs text-text-secondary">
                        <time>{formatDate(o.createdAt)}</time>
                        <div className="mt-1 flex flex-wrap justify-end gap-1.5">
                          <button
                            onClick={() => navigate(`/seller/requests/${o.requestId}`)}
                            className="font-mono text-[9px] uppercase text-accent hover:underline"
                          >
                            Inspect
                          </button>
                          {o.status === 'pending' && (editingOfferId === o.id ? (
                            <span className="inline-flex items-center gap-1">
                              <input aria-label="Updated offer price" type="number" min="0.01" step="0.01" value={editPrice} onChange={(event) => setEditPrice(event.target.value)} className="w-24 border border-border px-2 py-1 text-xs" />
                              <button onClick={() => void savePrice(o.id)} className="bg-accent px-2 py-1 text-xs font-semibold text-white">Save</button>
                              <button onClick={() => setEditingOfferId(null)} className="border border-border px-2 py-1 text-xs">Cancel</button>
                            </span>
                          ) : (
                            <>
                              <button onClick={() => { setEditingOfferId(o.id); setEditPrice(String(o.price)); setActionError(''); }} className="border border-border px-2 py-1 text-[9px] font-semibold text-navy-800 hover:bg-surface-secondary">Edit</button>
                              <button onClick={() => void withdrawOffer(o.id)} className="border border-red-200 px-2 py-1 text-[9px] font-semibold text-red-700 hover:bg-red-50">Withdraw</button>
                            </>
                          ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {error === '' && <Pagination currentPage={pagination.page} totalPages={pagination.totalPages} onPageChange={setPage} />}
    </div>
  );
};

export default SellerOffers;

