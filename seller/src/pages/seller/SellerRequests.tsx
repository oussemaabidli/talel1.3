import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../../store/useStore';
import { api, ApiError } from '../../api/client';
import { Pagination, SearchInput, StatusBadge } from '../../components/ui';
import { formatDate } from '../../utils/helpers';
import { formatTndBudgetRange, normalizeTndAmount } from '../../../../shared/money.ts';
import { vehicleMakes } from '../../../../shared/vehicleMakes.ts';
import { buildSellerListUrl, firstPageAfterFilterChange, pageRange, type PageState } from '../../utils/seller-list';
import type { SparePartRequest } from '../../types';
import { MapPin, Clock, Send } from 'lucide-react';

type RequestFilters = { search: string; category: string; vehicleMake: string; condition: 'all' | 'NEW' | 'USED' };
type RequestListRow = { id: string; partName: string; category: string | { id: string; name: string }; oemReference: string | null; referenceUnavailable: boolean; vehicleMake: string | null; vehicleModel: string | null; vehicleYear: number | null; condition: string; quantity: number; minBudget: string | null; maxBudget: string | null; governorate?: { name: string } | null; deliveryMethod: string | null; description: string; status: string; createdAt: string; updatedAt: string; _count: { offers: number } };

export const SellerRequests: React.FC = () => {
  const navigate = useNavigate();
  const isSellerVerified = useStore((state) => state.isSellerVerified);
  const [requests, setRequests] = useState<SparePartRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filterError, setFilterError] = useState('');
  const [categories, setCategories] = useState<string[]>([]);
  const [filters, setFilters] = useState<RequestFilters>({ search: '', category: 'all', vehicleMake: 'all', condition: 'all' });
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState<PageState>({ page: 1, limit: 20, total: 0, totalPages: 0 });

  const loadFilterOptions = useCallback(async () => {
    try {
      const result = await api.get<{ data: { categories: string[] } }>('/seller/request-filter-options');
      setCategories(result.data.categories);
      setFilterError('');
    } catch (cause) {
      setFilterError(cause instanceof ApiError ? cause.message : 'Request filter options could not be loaded.');
    }
  }, []);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    try {
      const url = buildSellerListUrl('/seller/requests', page, 20, {
        search: filters.search,
        category: filters.category === 'all' ? undefined : filters.category,
        vehicleMake: filters.vehicleMake === 'all' ? undefined : filters.vehicleMake,
        condition: filters.condition === 'all' ? undefined : filters.condition,
      });
      const result = await api.get<{ data: { items: RequestListRow[]; pagination: PageState } }>(url);
      if (page > Math.max(1, result.data.pagination.totalPages)) { setPage(Math.max(1, result.data.pagination.totalPages)); return; }
      const mapped = result.data.items.map((req) => ({ id: req.id, clientId: '', clientName: 'Marketplace request', vehicle: { id: '', brand: req.vehicleMake || '', model: req.vehicleModel || '', year: req.vehicleYear || 0, engine: '' }, category: typeof req.category === 'string' ? req.category : req.category.name, partName: req.partName, referenceNumber: req.oemReference || undefined, referenceUnavailable: req.referenceUnavailable, quantity: req.quantity, condition: req.condition.toLowerCase() as SparePartRequest['condition'], description: req.description, images: [], minBudget: normalizeTndAmount(req.minBudget), maxBudget: normalizeTndAmount(req.maxBudget), deliveryMethod: (req.deliveryMethod?.toLowerCase() || 'unknown') as SparePartRequest['deliveryMethod'], location: req.governorate?.name || '', status: req.status.toLowerCase() as SparePartRequest['status'], offersCount: req._count.offers, createdAt: req.createdAt, updatedAt: req.updatedAt }));
      setRequests(mapped);
      setPagination(result.data.pagination);
      useStore.setState({ requests: mapped });
      setError('');
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Unable to load marketplace requests.');
    } finally {
      setLoading(false);
    }
  }, [filters, page]);

  useEffect(() => { void loadFilterOptions(); }, [loadFilterOptions]);
  useEffect(() => { void loadRequests(); }, [loadRequests]);

  const changeFilter = <K extends keyof RequestFilters>(key: K, value: RequestFilters[K]) => {
    const nextFilters = { ...filters, [key]: value };
    const reset = firstPageAfterFilterChange(nextFilters);
    setFilters(reset.filters);
    setPage(reset.page);
  };
  const range = pageRange(pagination);

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-16">
      <header>
        <h1 className="text-2xl font-extrabold text-navy-900">Buyer Request Marketplace</h1>
        <p className="text-sm text-text-secondary">Browse open part requests and submit quotes that match your shop’s availability.</p>
      </header>

      <section className="card space-y-3 p-4" aria-labelledby="request-filter-heading">
        <h2 id="request-filter-heading" className="text-sm font-bold text-navy-900">Filter &amp; Search</h2>
        {filterError && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">{filterError}<button type="button" className="ml-2 font-semibold underline" onClick={() => void loadFilterOptions()}>Retry</button></div>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
          <SearchInput value={filters.search} onChange={(value) => changeFilter('search', value)} placeholder="Search part, vehicle, governorate…" />
          <select aria-label="Filter by category" value={filters.category} onChange={(event) => changeFilter('category', event.target.value)} className="select-field text-xs">
            <option value="all">All Categories</option>
            {categories.map((category) => <option key={category} value={category}>{category}</option>)}
          </select>
          <select aria-label="Filter by vehicle make" value={filters.vehicleMake} onChange={(event) => changeFilter('vehicleMake', event.target.value)} className="select-field text-xs">
            <option value="all">All Vehicle Makes</option>
            {vehicleMakes.map((make) => <option key={make} value={make}>{make}</option>)}
          </select>
          <select aria-label="Filter by condition" value={filters.condition} onChange={(event) => changeFilter('condition', event.target.value as RequestFilters['condition'])} className="select-field text-xs">
            <option value="all">Any Condition</option>
            <option value="NEW">New Only</option>
            <option value="USED">Used / Secondhand</option>
          </select>
        </div>
      </section>

      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}<button type="button" className="ml-3 font-semibold underline" onClick={() => void loadRequests()}>Retry</button></div>}
      <div className="flex items-center justify-between text-xs text-text-secondary"><span>Showing <strong className="font-bold text-navy-900">{range.first}–{range.last}</strong> of <strong className="font-bold text-navy-900">{pagination.total}</strong> available requests</span><span>Page {pagination.page} of {pagination.totalPages || 1}</span></div>

      {loading ? <div className="card p-10 text-center text-sm text-text-secondary">Loading requests…</div> : requests.length === 0 ? <div className="card p-12 text-center text-sm text-text-secondary">No marketplace requests match these filters.</div> : <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
        {requests.map((req) => <article key={req.id} className="card flex flex-col justify-between border-slate-200 p-5 transition-all hover:shadow-md">
          <div>
            <div className="flex items-start justify-between gap-2 border-b border-border pb-3"><span className="text-xs font-bold text-navy-900">#{req.id}</span><span className="flex items-center gap-1 text-[11px] text-text-tertiary"><Clock size={12} />{formatDate(req.createdAt)}</span></div>
            <div className="mt-3"><div className="text-xs font-bold text-navy-900">{req.vehicle.brand} {req.vehicle.model} {req.vehicle.year ? `(${req.vehicle.year})` : ''}</div></div>
            <div className="mt-3 space-y-1.5 rounded-xl border border-border bg-surface-secondary/70 p-3"><div className="flex items-baseline justify-between"><span className="text-sm font-extrabold text-navy-900">{req.partName}</span><span className="text-xs font-bold text-accent">Qty: {req.quantity}</span></div><div className="flex flex-wrap gap-1.5 text-[10px]"><span className="rounded border border-border bg-white px-2 py-0.5 font-medium text-text-secondary">{req.category}</span><StatusBadge status={req.condition} />{req.referenceNumber && <span className="rounded border border-border bg-white px-2 py-0.5 text-text-secondary">Ref: {req.referenceNumber}</span>}</div></div>
            <div className="mt-3 space-y-1 text-xs"><div className="flex justify-between text-text-secondary"><span>Buyer Budget:</span><span className="font-bold text-navy-900">{formatTndBudgetRange(req.minBudget, req.maxBudget)}</span></div><div className="flex justify-between text-text-secondary"><span>Service area:</span><span className="flex items-center gap-1 font-medium text-navy-900"><MapPin size={12} className="text-accent" />{req.location || 'Not specified'}</span></div><p className="text-right text-[11px] text-text-secondary">{req.deliveryMethod === 'unknown' ? 'Delivery details not specified' : req.deliveryMethod}</p></div>
          </div>
          <div className="mt-5 flex items-center justify-between gap-2 border-t border-border pt-3"><span className="text-[11px] font-medium text-text-secondary">{req.offersCount} quotes sent</span><div className="flex items-center gap-2"><button type="button" onClick={() => navigate(`/seller/requests/${req.id}`)} className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-text-secondary hover:bg-surface-secondary">Details</button>{isSellerVerified ? <button type="button" onClick={() => navigate(`/seller/requests/${req.id}/offer`)} className="btn-primary flex items-center gap-1 px-3 py-1.5 text-xs"><Send size={13} />Make Offer</button> : <span className="rounded-lg bg-amber-50 px-3 py-1.5 text-[11px] font-semibold text-amber-800">Verification required</span>}</div></div>
        </article>)}
      </div>}
      {error === '' && <Pagination currentPage={pagination.page} totalPages={pagination.totalPages} onPageChange={setPage} />}
    </div>
  );
};

export default SellerRequests;
