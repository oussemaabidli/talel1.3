import { useSellerWorkspaceReads } from '../../data/useSellerWorkspaceReads';
import React, { useEffect, useState } from 'react';
import { formatCurrency, formatDate } from '../../utils/helpers';
import { api, ApiError } from '../../api/client';
import { BarChart3, DollarSign, TrendingUp, ShoppingCart } from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';

type Sale = { id: string; totalAmount: string; createdAt: string; offer: { partName: string } };
type SalesResponse = { orderCount: number; orderValueTnd: string; averageOrderValueTnd: string; history: Sale[] };

export const SellerSales: React.FC = () => {
  const reads = useSellerWorkspaceReads();
  const [dateRange, setDateRange] = useState<'7d' | '30d' | '90d' | 'all'>('30d');
  const [report, setReport] = useState<SalesResponse | null>(null);
  const [chart, setChart] = useState<Array<{ name: string; value: number }>>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const end = new Date();
    const start = new Date(end);
    if (dateRange === '7d') start.setDate(end.getDate() - 7);
    if (dateRange === '30d') start.setDate(end.getDate() - 30);
    if (dateRange === '90d') start.setDate(end.getDate() - 90);
    const range = dateRange === 'all' ? '' : `?from=${encodeURIComponent(start.toISOString())}&to=${encodeURIComponent(end.toISOString())}`;
    setLoading(true);
    reads.get<{ data: SalesResponse }>(`/seller/sales${range}`).then(({ data }) => {
      if (!active) return;
      setReport(data);
      const monthly = new Map<string, number>();
      for (const order of data.history) {
        const month = new Date(order.createdAt).toLocaleDateString('fr-TN', { month: 'short', year: '2-digit' });
        monthly.set(month, (monthly.get(month) ?? 0) + Number(order.totalAmount));
      }
      setChart([...monthly].reverse().map(([name, value]) => ({ name, value })));
      setError('');
    }).catch((cause) => { if (active) setError(cause instanceof ApiError ? cause.message : "Impossible de charger les données des commandes."); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [dateRange]);

  if (loading) return <div className="card p-8 text-sm text-text-secondary">{"Chargement du rapport des commandes…"}</div>;
  if (!report || error) return <div className="card p-8"><p role="alert" className="text-sm text-danger">{error || "Les données de la commande sont indisponibles."}</p><button className="btn-secondary mt-4" onClick={() => window.location.reload()}>{"Réessayer"}</button></div>;

  const topParts = new Map<string, number>();
  report.history.forEach((order) => topParts.set(order.offer.partName, (topParts.get(order.offer.partName) ?? 0) + Number(order.totalAmount)));
  const topPerformers = [...topParts].sort((a, b) => b[1] - a[1]).slice(0, 5);

  return <div className="mx-auto max-w-7xl space-y-6 pb-16">
    <div className="tds-page-banner flex flex-col justify-between gap-4 sm:flex-row sm:items-center"><div><h1 className="text-2xl font-extrabold text-navy-900">{"Rapport sur la valeur des commandes"}</h1><p className="text-sm text-text-secondary">{"Valeurs enregistrées uniquement · TND · paiements non connectés"}</p></div><div className="flex items-center gap-1.5 self-start sm:self-auto">{(['7d', '30d', '90d', 'all'] as const).map((range) => <button key={range} aria-pressed={dateRange === range} onClick={() => setDateRange(range)} className={`tds-page-banner__filter ${dateRange === range ? 'is-active' : ''}`}>{range}</button>)}</div></div>

    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3"><div className="stat-card"><div className="flex items-center justify-between"><span className="text-xs font-semibold uppercase text-text-secondary">{"Valeur des commandes enregistrées"}</span><DollarSign className="text-primary" size={18} /></div><p className="mt-3 text-2xl font-extrabold text-navy-900">{formatCurrency(Number(report.orderValueTnd))}</p></div><div className="stat-card"><div className="flex items-center justify-between"><span className="text-xs font-semibold uppercase text-text-secondary">{"Commandes passées"}</span><ShoppingCart className="text-accent" size={18} /></div><p className="mt-3 text-2xl font-extrabold text-navy-900">{report.orderCount}</p></div><div className="stat-card"><div className="flex items-center justify-between"><span className="text-xs font-semibold uppercase text-text-secondary">{"Valeur moyenne des commandes"}</span><TrendingUp className="text-amber-600" size={18} /></div><p className="mt-3 text-2xl font-extrabold text-navy-900">{formatCurrency(Number(report.averageOrderValueTnd))}</p></div></div>

    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12"><section className="card p-6 lg:col-span-8"><h2 className="mb-1 text-base font-bold text-navy-900">{"Valeur mensuelle des commandes"}</h2><p className="mb-6 text-xs text-text-secondary">{"Valeur des commandes passées sur la période choisie."}</p>{chart.length ? <div className="h-72"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chart}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#D4D4D4" /><XAxis dataKey="name" stroke="#737373" fontSize={12} /><YAxis stroke="#737373" fontSize={12} /><Tooltip formatter={(value) => [formatCurrency(Number(value)), 'Order value']} /><Area type="monotone" dataKey="value" stroke="#DC2626" strokeWidth={3} fill="#FEE2E2" /></AreaChart></ResponsiveContainer></div> : <p className="grid h-72 place-items-center text-sm text-text-secondary">{"Aucune commande dans cet intervalle."}</p>}</section>
      <section className="card p-6 lg:col-span-4"><h2 className="mb-1 flex items-center gap-2 text-base font-bold text-navy-900"><BarChart3 size={17} />{"Pièces principales par valeur des commandes"}</h2><p className="mb-6 text-xs text-text-secondary">{"Classé par valeur de commande enregistrée."}</p>{topPerformers.length ? <div className="space-y-4">{topPerformers.map(([part, amount]) => <div key={part} className="space-y-1"><div className="flex justify-between gap-3 text-xs font-semibold"><span className="text-navy-900">{part}</span><span className="text-text-secondary">{formatCurrency(amount)}</span></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-accent" style={{ width: `${(amount / topPerformers[0]![1]) * 100}%` }} /></div></div>)}</div> : <p className="grid h-40 place-items-center text-sm text-text-secondary">{"Aucune valeur de commande pour cette période."}</p>}</section></div>

    <section className="card overflow-hidden"><div className="border-b border-border p-5"><h2 className="text-base font-bold text-navy-900">{"Historique des commandes"}</h2></div>{report.history.length ? <div className="overflow-x-auto"><table className="w-full text-left"><thead><tr className="bg-surface-secondary/50 text-[11px] uppercase text-text-secondary"><th className="px-4 py-3">{"Commande"}</th><th className="px-4 py-3">{"Pièce"}</th><th className="px-4 py-3">{"Passée"}</th><th className="px-4 py-3 text-right">{"Valeur enregistrée (TND)"}</th></tr></thead><tbody>{report.history.map((order) => <tr key={order.id} className="border-t border-border"><td className="px-4 py-3 text-sm font-semibold">#{order.id}</td><td className="px-4 py-3 text-sm">{order.offer.partName}</td><td className="px-4 py-3 text-sm">{formatDate(order.createdAt)}</td><td className="px-4 py-3 text-right text-sm font-semibold">{formatCurrency(Number(order.totalAmount))}</td></tr>)}</tbody></table></div> : <p className="p-8 text-center text-sm text-text-secondary">{"Aucune commande pour cette période."}</p>}</section>
  </div>;
};

export default SellerSales;
