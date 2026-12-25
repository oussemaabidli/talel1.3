import { frenchAuditDetail } from '../../../../shared/frenchLabels.ts';
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../../store/useStore';
import { formatCurrency, formatTimeAgo } from '../../utils/helpers';
import { hostApi } from '../../api/host';
import {
  ArrowRight, Shield, Activity
} from 'lucide-react';
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer
} from 'recharts';

type HostDashboard = {
  users: number; clients: number; sellers: number; requests: number; orders: number;
  orderValueTnd: string;
  monthlyOrderValue: Array<{ month: string; orderCount: number; orderValueTnd: string }>;
  categories: Array<{ name: string; value: number }>;
  recentOrders: any[];
  recentActivity: any[];
};

export const HostOverview: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useStore((state) => state.addToast);
  const [dashboard, setDashboard] = useState<HostDashboard | null>(null);
  useEffect(() => {
    let active = true;
    hostApi<HostDashboard>('/host/dashboard').then((data) => { if (active) setDashboard(data); })
      .catch((error) => { if (active) addToast('error', error instanceof Error ? error.message : "Impossible de charger les statistiques du tableau de bord."); });
    return () => { active = false; };
  }, [addToast]);

  const totalClients = dashboard?.clients ?? 0;
  const totalSellers = dashboard?.sellers ?? 0;
  const totalUsers = dashboard?.users ?? 0;
  const totalOrders = dashboard?.orders ?? 0;
  const orderValue = Number(dashboard?.orderValueTnd ?? 0);
  const revenueChartData = (dashboard?.monthlyOrderValue ?? []).map((item) => ({
    name: new Date(`${item.month}-01T00:00:00Z`).toLocaleString('fr-TN', { month: 'short', year: '2-digit', timeZone: 'UTC' }),
    value: Number(item.orderValueTnd),
  }));
  const popularPartsData = (dashboard?.categories ?? []).map((item) => ({ name: item.name, value: item.value }));
  const recentOrders = (dashboard?.recentOrders ?? []).slice(0, 5).map((order) => ({
    id: order.id,
    partName: order.partName,
    clientName: order.clientName,
    sellerShop: order.sellerName,
    totalAmount: Number(order.totalAmount),
    createdAt: order.createdAt,
  }));
  const recentLogs = (dashboard?.recentActivity ?? []).map((log) => ({
    id: log.id, userName: log.actor, userRole: 'seller',
    details: `${log.entityType} ${log.entityId}`, timestamp: log.createdAt,
  }));

  return (
    <div className="tds-dashboard space-y-8 max-w-[1600px] mx-auto pb-16">
      {/* Header Banner */}
      <div className="tds-page-banner bg-gradient-to-r from-navy-900 via-navy-800 to-navy-900 rounded-2xl p-6 sm:p-8 text-white flex flex-col md:flex-row md:items-center justify-between gap-6 shadow-md">
        <div>
          <div className="flex items-center gap-2 mb-2">
            <Shield size={16} className="text-amber-400" />
            <span className="text-xs font-bold text-amber-400 uppercase tracking-wider">
              {"Administration centrale"}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            {"Vue d’ensemble des opérations"}
          </h1>
          <p className="text-slate-300 text-sm mt-1 max-w-xl">
            {"Vue en temps réel de l’activité et des opérations de la plateforme."}
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            onClick={() => navigate('/admin/reports')}
            className="btn-secondary px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors"
          >
            {"Analyses détaillées"}
          </button>
        </div>
      </div>

      {/* Key Metrics */}
      <section aria-labelledby="admin-dashboard-metrics">
      <h2 id="admin-dashboard-metrics" className="mb-3 text-xl font-bold text-navy-900">{"Indicateurs clés"}</h2>
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3">
        <div className="stat-card !p-4">
          <span className="text-[10px] font-bold text-text-secondary uppercase">{"Total des utilisateurs"}</span>
          <p className="text-xl font-extrabold text-navy-900 mt-2">{totalUsers}</p>
          <span className="text-[10px] text-primary font-semibold">{"Comptes en base de données"}</span>
        </div>

        <div className="stat-card !p-4">
          <span className="text-[10px] font-bold text-text-secondary uppercase">{"Clients actifs"}</span>
          <p className="text-xl font-extrabold text-navy-900 mt-2">{totalClients}</p>
            <span className="text-[10px] text-accent font-semibold">{"Comptes actifs"}</span>
        </div>

        <div className="stat-card !p-4">
          <span className="text-[10px] font-bold text-text-secondary uppercase">{"Vendeurs approuvés"}</span>
          <p className="text-xl font-extrabold text-navy-900 mt-2">{totalSellers}</p>
          <span className="text-[10px] text-green-700 font-semibold">{"Approbation automatique à l’inscription"}</span>
        </div>

        <div className="stat-card !p-4">
          <span className="text-[10px] font-bold text-text-secondary uppercase">{"Total des demandes"}</span>
          <p className="text-xl font-extrabold text-navy-900 mt-2">{dashboard?.requests ?? 0}</p>
          <span className="text-[10px] text-purple-600 font-semibold">{"Intention élevée"}</span>
        </div>

        <div className="stat-card !p-4">
          <span className="text-[10px] font-bold text-text-secondary uppercase">{"Total des commandes"}</span>
          <p className="text-xl font-extrabold text-navy-900 mt-2">{totalOrders}</p>
          <span className="text-[10px] text-accent font-semibold">{"commandes de la plateforme"}</span>
        </div>

        <div className="stat-card !p-4">
          <span className="text-[10px] font-bold text-text-secondary uppercase">{"Valeur des commandes enregistrées"}</span>
          <p className="text-sm font-extrabold text-navy-900 mt-2.5 truncate">{formatCurrency(orderValue)}</p>
          <span className="text-[10px] text-text-secondary">{"Aucun revenu de paiement encaissé"}</span>
        </div>

        <div className="stat-card !p-4">
          <span className="text-[10px] font-bold text-text-secondary uppercase">{"Traitement des paiements"}</span>
          <p className="text-sm font-extrabold text-navy-900 mt-2.5 truncate">
            {"Non connecté"}
          </p>
          <span className="text-[10px] text-text-secondary">{"Aucun statut de paiement suivi"}</span>
        </div>

        <div className="stat-card !p-4 bg-green-50/50 border-green-200">
          <span className="text-[10px] font-bold text-green-800 uppercase">{"Frais de plateforme enregistrés"}</span>
          <p className="text-sm font-extrabold text-green-900 mt-2.5 truncate">{"Non connecté"}</p>
          <span className="text-[10px] text-primary font-bold">{"Journal des paiements non connecté"}</span>
        </div>
      </div>
      </section>

      {/* Main Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Platform Revenue & GMV Trajectory */}
        <div className="lg:col-span-8 card p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-navy-900">{"Valeur des commandes de la plateforme"}</h2>
              <p className="text-xs text-text-secondary">{"Valeur mensuelle des commandes non annulées (TND) ; les paiements ne sont pas connectés."}</p>
            </div>
            <button
              onClick={() => navigate('/admin/reports')}
              className="text-xs font-semibold text-accent hover:underline flex items-center gap-1"
            >
              {"Détails"} <ArrowRight size={13} />
            </button>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={revenueChartData}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#D4D4D4" />
                <XAxis dataKey="name" stroke="#737373" fontSize={11} />
                <YAxis stroke="#737373" fontSize={11} tickFormatter={(v) => `${v / 1000}k`} />
                <Tooltip
                  formatter={(val: any) => [`${val.toLocaleString('fr-TN')} TND`, 'Order value']}
                  contentStyle={{ borderRadius: 0, border: '1px solid #D4D4D4', fontSize: '12px' }}
                />
                <Area type="monotone" dataKey="value" stroke="#DC2626" strokeWidth={3} fill="#FEE2E2" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Most Requested Parts */}
        <div className="lg:col-span-4 card p-6">
          <h2 className="text-base font-bold text-navy-900 mb-1">{"Pièces les plus demandées"}</h2>
          <p className="text-xs text-text-secondary mb-4">{"Volume par catégorie de produit"}</p>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={popularPartsData.slice(0, 5)} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#D4D4D4" />
                <XAxis type="number" stroke="#737373" fontSize={11} />
                <YAxis dataKey="name" type="category" stroke="#525252" fontSize={11} width={90} />
                <Tooltip
                  formatter={(val: any) => [`${val} requests`, 'Volume']}
                  contentStyle={{ borderRadius: 0, border: '1px solid #D4D4D4', fontSize: '12px' }}
                />
                <Bar dataKey="value" fill="#DC2626" radius={[0, 0, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Bottom Grid: Recent Orders & Platform Audit Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Recent Orders Overview */}
        <div className="lg:col-span-7 card p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold text-navy-900">{"Commandes récentes de la plateforme"}</h2>
            <button
              onClick={() => navigate('/admin/orders')}
              className="text-xs font-semibold text-accent hover:underline flex items-center gap-1"
            >
              {"Tout voir"} <ArrowRight size={13} />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-[11px] font-semibold text-text-secondary uppercase">
                  <th className="pb-2.5 px-2">{"Commande"}</th>
                  <th className="pb-2.5 px-2">{"Client / vendeur"}</th>
                  <th className="pb-2.5 px-2">{"Montant"}</th>
                  <th className="pb-2.5 px-2">{"Passée"}</th>
                  <th className="pb-2.5 px-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {recentOrders.map((ord) => (
                  <tr key={ord.id} className="hover:bg-surface-secondary/40">
                    <td className="py-3 px-2 font-bold text-navy-900">
                      #{ord.id}
                      <span className="block text-[11px] font-normal text-text-secondary truncate max-w-[120px]">
                        {ord.partName}
                      </span>
                    </td>
                    <td className="py-3 px-2">
                      <span className="font-semibold text-navy-900">{ord.clientName}</span>
                      <span className="block text-[11px] text-text-secondary truncate">
                        {ord.sellerShop}
                      </span>
                    </td>
                    <td className="py-3 px-2 font-bold text-navy-900">
                      {formatCurrency(ord.totalAmount)}
                    </td>
                    <td className="py-3 px-2 text-text-secondary">{new Date(ord.createdAt).toLocaleDateString('fr-TN')}</td>
                    <td className="py-3 px-2 text-right">
                      <button
                        onClick={() => navigate('/admin/orders')}
                        className="text-accent font-semibold hover:underline"
                      >
                        {"Consulter"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Live Activity Audit Feed */}
        <div className="lg:col-span-5 card p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-navy-900 flex items-center gap-2">
                <Activity size={18} className="text-accent" /> {"Activité récente des vendeurs"}
              </h2>
              <button
                onClick={() => navigate('/admin/activity')}
                className="text-xs font-semibold text-accent hover:underline flex items-center gap-1"
              >
                {"Tous les journaux"} <ArrowRight size={13} />
              </button>
            </div>

            <div className="space-y-3">
              {recentLogs.map((log) => (
                <div key={log.id} className="p-2.5 rounded-xl bg-surface-secondary border border-border text-xs flex items-start gap-2.5">
                  <div className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${
                    log.userRole === 'seller' ? 'bg-primary' : log.userRole === 'client' ? 'bg-accent' : 'bg-amber-500'
                  }`} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline justify-between gap-1">
                      <span className="font-bold text-navy-900 truncate">{log.userName}</span>
                      <span className="text-[10px] text-text-tertiary shrink-0">
                        {formatTimeAgo(log.timestamp)}
                      </span>
                    </div>
                    <p className="text-[11px] text-text-primary mt-0.5">{frenchAuditDetail(log.details)}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default HostOverview;

