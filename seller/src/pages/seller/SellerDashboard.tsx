import { useSellerWorkspaceReads } from '../../data/useSellerWorkspaceReads';
import { frenchApiMessage } from '../../../../shared/frenchMessages.ts';
import { frenchCatalogText } from '../../../../shared/frenchLabels.ts';
import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatCurrency, formatDate } from '../../utils/helpers';
import { formatTndBudgetRange } from '../../../../shared/money.ts';
import { api, ApiError } from '../../api/client';
import { loadSection } from '../../utils/seller-list';
import { FileText, Tag, Package, DollarSign, ArrowRight } from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';

type RequestRow = { id: string; partName: string; category: string; vehicleMake: string | null; vehicleModel: string | null; vehicleYear: number | null; minBudget: string | null; maxBudget: string | null; createdAt: string };
type DashboardError = { code: string; message: string };
type DashboardData = {
  activeRequests: number | null;
  pendingOffers: number | null;
  orderCount: number | null;
  orderValueTnd: string | null;
  averageResponseTimeHours: number | null;
  profile: { shopName: string } | null;
  recentRequests: RequestRow[] | null;
  recentOrders: Array<{ id: string; totalAmount: string; createdAt: string; offer: { partName: string } } > | null;
  sectionErrors: Record<string, DashboardError>;
};
type SalesData = { history: Array<{ id: string; totalAmount: string; createdAt: string }> };

const apiErrorMessage = (error: unknown, fallback: string) => error instanceof ApiError ? error.message : fallback;

export const SellerDashboard: React.FC = () => {
  const reads = useSellerWorkspaceReads();
  const navigate = useNavigate();
  const [data, setData] = useState<DashboardData | null>(null);
  const [chart, setChart] = useState<Array<{ name: string; value: number }>>([]);
  const [dashboardError, setDashboardError] = useState('');
  const [salesError, setSalesError] = useState('');
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [salesLoading, setSalesLoading] = useState(true);

  const loadDashboard = useCallback(async () => {
    setDashboardLoading(true);
    const result = await loadSection(() => reads.get<{ data: DashboardData }>('/seller/dashboard'));
    if (result.status === 'success') {
      setData(result.data.data);
      setDashboardError('');
    } else {
      setDashboardError(apiErrorMessage(result.error, 'Impossible de charger le tableau de bord.'));
    }
    setDashboardLoading(false);
  }, []);

  const loadSales = useCallback(async () => {
    setSalesLoading(true);
    const result = await loadSection(() => reads.get<{ data: SalesData }>('/seller/sales'));
    if (result.status === 'success') {
      const months = new Map<string, number>();
      for (const row of result.data.data.history) {
        const date = new Date(row.createdAt);
        const key = date.toLocaleDateString('fr-TN', { month: 'short', year: '2-digit' });
        months.set(key, (months.get(key) ?? 0) + Number(row.totalAmount));
      }
      setChart([...months].slice(-6).map(([name, value]) => ({ name, value })));
      setSalesError('');
    } else {
      setSalesError(apiErrorMessage(result.error, 'Impossible de charger les données de vente.'));
    }
    setSalesLoading(false);
  }, []);

  useEffect(() => { void loadDashboard(); }, [loadDashboard]);
  useEffect(() => { void loadSales(); }, [loadSales]);

  const metrics = [
    { title: "Demandes actives", value: data?.activeRequests, icon: FileText, color: 'text-accent', operation: 'activeRequests' },
    { title: "Offres en attente", value: data?.pendingOffers, icon: Tag, color: 'text-purple-600', operation: 'pendingOffers' },
    { title: "Commandes passées", value: data?.orderCount, icon: Package, color: 'text-primary', operation: 'orderCount' },
  ];

  const sectionError = (operation: string) => data?.sectionErrors?.[operation]?.message ? frenchApiMessage(data.sectionErrors[operation].message) : undefined;
  const retryCard = (label: string, retry: () => void) => <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"><p role="alert">{label}</p><button type="button" onClick={retry} className="mt-2 font-semibold underline">{"Réessayer"}</button></div>;

  return <div className="tds-dashboard mx-auto max-w-[1600px] space-y-8 pb-16">
    <div className="tds-page-banner flex flex-col justify-between gap-6 rounded-2xl bg-gradient-to-r from-navy-900 via-navy-800 to-navy-900 p-6 text-white shadow-md sm:p-8 md:flex-row md:items-center"><div><span className="mb-2 inline-block rounded-full bg-primary/20 px-3 py-1 text-xs font-bold text-primary">{"Espace vendeur"}</span><h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{data?.profile?.shopName || "Vendeur"}</h1><p className="mt-1 max-w-xl text-sm text-slate-300">{"Demandes, offres et commandes de votre entreprise en temps réel."}</p>{sectionError('profile') && <p role="alert" className="mt-2 text-xs text-amber-200">{"Nom de la boutique indisponible."} <button type="button" onClick={() => void loadDashboard()} className="font-semibold underline">{"Réessayer"}</button></p>}</div><button onClick={() => navigate('/seller/requests')} className="btn-primary flex shrink-0 items-center gap-2 self-start rounded-xl px-6 py-3 font-bold md:self-auto"><FileText size={18} />{"Parcourir les demandes"}</button></div>

    <section aria-labelledby="seller-dashboard-metrics"><h2 id="seller-dashboard-metrics" className="mb-3 text-xl font-bold text-navy-900">{"Indicateurs clés"}</h2>
      {dashboardError ? retryCard(dashboardError, () => void loadDashboard()) : dashboardLoading ? <div className="card p-6 text-sm text-text-secondary">{"Chargement des indicateurs du vendeur…"}</div> : <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">{metrics.map(({ title, value, icon: Icon, color, operation }) => <div key={title} className="stat-card"><div className="flex items-center gap-2 text-xs font-semibold text-text-secondary"><Icon size={16} className={color} />{title}</div>{sectionError(operation) ? <div className="mt-3"><p role="alert" className="text-xs text-danger">{"Indisponible"}</p><button type="button" onClick={() => void loadDashboard()} className="mt-1 text-xs font-semibold text-accent underline">{"Réessayer"}</button></div> : <p className="mt-3 text-2xl font-extrabold text-navy-900">{value ?? 0}</p>}</div>)}<div className="stat-card"><div className="flex items-center gap-2 text-xs font-semibold text-text-secondary"><DollarSign size={16} className="text-green-600" />{"Valeur des commandes enregistrées"}</div>{sectionError('orderValue') ? <div className="mt-3"><p role="alert" className="text-xs text-danger">{"Indisponible"}</p><button type="button" onClick={() => void loadDashboard()} className="mt-1 text-xs font-semibold text-accent underline">{"Réessayer"}</button></div> : <p className="mt-3 text-xl font-extrabold text-navy-900">{formatCurrency(Number(data?.orderValueTnd ?? '0'))}</p>}<span className="text-[11px] text-text-secondary">{"TND · paiements non connectés"}</span></div></div>}
    </section>

    <div className="grid grid-cols-1 gap-6">
      <section className="card p-6"><div className="mb-6 flex items-center justify-between"><div><h2 className="text-base font-bold text-navy-900">{"Valeur des commandes enregistrées"}</h2><p className="text-xs text-text-secondary">{"Valeur mensuelle des commandes passées (TND)"}</p></div><button onClick={() => navigate('/seller/sales')} className="flex items-center gap-1 text-xs font-semibold text-accent hover:underline">{"Détails de la commande"} <ArrowRight size={14} /></button></div>{salesLoading ? <p className="grid h-64 place-items-center text-sm text-text-secondary">{"Chargement du graphique des ventes…"}</p> : salesError ? <div className="grid h-64 place-items-center">{retryCard(salesError, () => void loadSales())}</div> : chart.length ? <div className="h-64"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chart} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#D4D4D4" /><XAxis dataKey="name" stroke="#737373" fontSize={11} /><YAxis stroke="#737373" fontSize={11} /><Tooltip formatter={(value) => [formatCurrency(Number(value)), 'Order value']} /><Area type="monotone" dataKey="value" stroke="#DC2626" strokeWidth={2.5} fill="#FEE2E2" /></AreaChart></ResponsiveContainer></div> : <p className="grid h-64 place-items-center text-sm text-text-secondary">{"Aucune commande sur cette période pour le moment."}</p>}</section>
    </div>

    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <section className="card p-6"><div className="mb-4 flex items-center justify-between"><div><h2 className="text-base font-bold text-navy-900">{"Demandes reçues"}</h2><p className="text-xs text-text-secondary">{"Demandes disponibles sur la plateforme"}</p></div><button onClick={() => navigate('/seller/requests')} className="flex items-center gap-1 text-xs font-semibold text-accent">{"Plateforme"} <ArrowRight size={14} /></button></div><div className="space-y-3">{dashboardError ? <p role="alert" className="text-sm text-danger">{dashboardError}</p> : dashboardLoading ? <p className="py-8 text-center text-sm text-text-secondary">{"Chargement des demandes…"}</p> : sectionError('recentRequests') ? <div>{retryCard(sectionError('recentRequests')!, () => void loadDashboard())}</div> : data?.recentRequests?.length ? data.recentRequests.map((req) => <div key={req.id} className="flex items-center justify-between gap-3 rounded-xl border border-border p-3.5"><div><div className="flex items-center gap-2"><span className="text-xs font-bold text-navy-900">{req.partName}</span><span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold">{frenchCatalogText(req.category)}</span></div><p className="mt-0.5 text-xs text-text-secondary">{[req.vehicleMake, req.vehicleModel, req.vehicleYear].filter(Boolean).join(' ')} {"· Budget"} {formatTndBudgetRange(req.minBudget, req.maxBudget)}</p></div><button onClick={() => navigate(`/seller/requests/${req.id}/offer`)} className="btn-primary shrink-0 px-3 py-1.5 text-xs">{"Faire une offre"}</button></div>) : <p className="py-8 text-center text-sm text-text-secondary">{"Aucune demande disponible."}</p>}</div></section>

      <section className="card p-6"><div className="mb-4 flex items-center justify-between"><div><h2 className="text-base font-bold text-navy-900">{"Commandes récentes"}</h2><p className="text-xs text-text-secondary">{"Commandes passées auprès de votre boutique"}</p></div><button onClick={() => navigate('/seller/orders')} className="flex items-center gap-1 text-xs font-semibold text-accent">{"Toutes les commandes"} <ArrowRight size={14} /></button></div><div className="space-y-3">{dashboardError ? <p role="alert" className="text-sm text-danger">{dashboardError}</p> : dashboardLoading ? <p className="py-8 text-center text-sm text-text-secondary">{"Chargement des commandes…"}</p> : sectionError('recentOrders') ? <div>{retryCard(sectionError('recentOrders')!, () => void loadDashboard())}</div> : data?.recentOrders?.length ? data.recentOrders.map((order) => <button key={order.id} onClick={() => navigate(`/seller/orders/${order.id}`)} className="flex w-full items-center justify-between gap-3 rounded-xl border border-border p-3.5 text-left hover:border-accent/40"><div><p className="text-xs font-bold text-navy-900">#{order.id}</p><p className="mt-1 text-xs font-semibold text-navy-900">{order.offer.partName}</p><p className="text-[11px] text-text-secondary">{formatDate(order.createdAt)}</p></div><div className="text-right"><span className="text-sm font-extrabold text-navy-900">{formatCurrency(Number(order.totalAmount))}</span><span className="block text-xs text-text-secondary">{"Valeur des commandes"}</span></div></button>) : <p className="py-8 text-center text-sm text-text-secondary">{"Aucune commande pour le moment."}</p>}</div></section>
    </div>
  </div>;
};

export default SellerDashboard;
