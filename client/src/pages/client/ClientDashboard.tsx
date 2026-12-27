import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useClientWorkspace as useStore } from '../../data/useClientWorkspace';
import { useWorkspaceGuest } from '../../../../packages/guest-exploration/src/WorkspaceGuest';
import { StatusBadge, Avatar } from '../../components/ui';
import { formatDate, formatCurrency, formatTimeAgo } from '../../utils/helpers';
import { isClientResourcePending } from '../../utils/clientDataLoading';
import { retryClientResource } from '../../utils/clientDataRuntime';
import {
  PlusCircle, FileText, Tag, Package, DollarSign,
  ArrowRight, Search, HelpCircle,
  ArrowUpRight, Box
} from 'lucide-react';

export const ClientDashboard: React.FC = () => {
  const guest = useWorkspaceGuest();
  const navigate = useNavigate();
  const { currentClient, requests, orders, offers, clientNotifications, clientDataLoadState, clientDataLoadErrors } = useStore();

  // Filter client's own data
  const myRequests = requests.filter(r => r.clientId === currentClient.id);
  const myOrders = orders.filter(o => o.clientId === currentClient.id);

  const activeRequests = myRequests.filter(r => ['published', 'offers_received', 'offer_accepted'].includes(r.status));
  const activeRequestsCount = activeRequests.length;
  const offersReceivedCount = offers.filter((offer) => offer.status === 'pending').length;
  const unreadNotificationsCount = clientNotifications.filter((notification) => !notification.isRead).length;

  const requestPriority = (status: string, offersCount: number) =>
    status === 'offers_received' || offersCount > 0 ? 0 : status === 'published' ? 1 : status === 'offer_accepted' ? 2 : 3;
  const recentRequests = [...activeRequests]
    .sort((a, b) => requestPriority(a.status, b.offersCount) - requestPriority(b.status, a.offersCount)
      || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 4);
  const recentOrders = [...myOrders]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 4);
  const recentNotifications = [...clientNotifications]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 4);
  const dashboardValue = (resource: 'requests' | 'offers' | 'orders', value: number | string) => clientDataLoadState[resource] === 'ready' ? value : '—';

  return (
    <div className="tds-dashboard space-y-8 max-w-[1600px] mx-auto pb-12">
      {(['requests', 'orders', 'offers', 'notifications'] as const).filter((resource) => clientDataLoadState[resource] === 'error').map((resource) => (
        <div key={resource} role="alert" className="card border border-red-200 bg-red-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-sm text-red-800">{clientDataLoadErrors[resource] || `Impossible de charger vos ${resource}.`} {"Les sections chargées restent disponibles."}</p>
          <button onClick={() => void retryClientResource(resource)} className="btn-secondary shrink-0 text-xs">{"Réessayer"} {resource}</button>
        </div>
      ))}
      {/* Top Section: Welcome Banner */}
      <div className="grid grid-cols-1 gap-6">
        <div className="tds-page-banner bg-gradient-to-r from-white via-slate-50 to-blue-50/40 rounded-2xl border border-border p-6 lg:p-8 flex flex-col justify-between relative overflow-hidden shadow-sm">
          <div className="max-w-xl z-10">
            <p className="tds-eyebrow mb-3">{guest ? 'Mode découverte · Client' : <>{"Compte client ·"} {currentClient.name}</>}</p>
            <h1 className="text-2xl lg:text-3xl font-extrabold text-navy-900 tracking-tight">
              {"Trouvez facilement des pièces adaptées."}
            </h1>
            <p className="text-text-secondary text-sm lg:text-base mt-2 leading-relaxed">
              {"Gérer"} {dashboardValue('requests', activeRequestsCount)} {"demandes de pièces actives, consulter"} {dashboardValue('offers', offersReceivedCount)} {"les offres ouvertes et consultez vos commandes au même endroit."}
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <button
                onClick={() => navigate('/client/requests/new')}
                className="btn-primary shadow-sm hover:shadow transition-all inline-flex items-center gap-2 px-5 py-3 rounded-xl font-semibold"
              >
                <PlusCircle size={18} />
                {"Demander une pièce automobile"}
              </button>
              <button onClick={() => navigate('/client/offers')} className="btn-secondary inline-flex items-center gap-2 px-5 py-3 font-semibold">
                {"Consulter les offres"} <ArrowRight size={16} />
              </button>
            </div>
          </div>

          {/* Decorative Car Illustration Container */}
          <div className="hidden md:flex absolute right-4 bottom-2 top-2 w-72 items-center justify-center pointer-events-none opacity-90">
            <div className="relative w-full h-full flex items-center justify-center">
              <div className="w-56 h-36 bg-slate-100 rounded-2xl flex flex-col items-center justify-center border border-slate-200/60 p-4 text-center">
                <Box size={40} className="text-slate-400 mb-2" />
                <span className="text-xs font-semibold text-slate-600">{"Espace pièces automobiles"}</span>
                <span className="text-[11px] text-slate-400">{"Origine et adaptable"}</span>
              </div>
            </div>
          </div>
        </div>

      </div>

      {/* 4 Metric Stats Cards (matching image layout) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        {/* Active Requests */}
        <div className="stat-card">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-accent flex items-center justify-center">
              <FileText size={20} />
            </div>
            <span className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
              {"Demandes actives"}
            </span>
          </div>
          <div className="mt-4 flex items-baseline justify-between">
            <span className="text-3xl font-extrabold text-navy-900">{dashboardValue('requests', activeRequestsCount)}</span>
          </div>
        </div>

        {/* Offers Received */}
        <div className="stat-card">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center">
              <Tag size={20} />
            </div>
            <span className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
              {"Offres ouvertes"}
            </span>
          </div>
          <div className="mt-4 flex items-baseline justify-between">
            <span className="text-3xl font-extrabold text-navy-900">{dashboardValue('offers', offersReceivedCount)}</span>
          </div>
        </div>

        {/* Orders Placed */}
        <div className="stat-card">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Package size={20} />
            </div>
            <span className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
              {"Commandes passées"}
            </span>
          </div>
          <div className="mt-4 flex items-baseline justify-between">
            <span className="text-3xl font-extrabold text-navy-900">{dashboardValue('orders', myOrders.length)}</span>
          </div>
        </div>

        {/* Total Order Value */}
        <div className="stat-card">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-green-50 text-primary flex items-center justify-center">
              <DollarSign size={20} />
            </div>
            <span className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
              {"Valeur des commandes"}
            </span>
          </div>
          <div className="mt-4 flex items-baseline justify-between">
            <span className="text-2xl font-extrabold text-navy-900">{dashboardValue('orders', formatCurrency(myOrders.reduce((total, order) => total + order.totalAmount, 0)))}</span>
          </div>
        </div>
      </div>

      {/* Main Grid: Left (Tables & Cards) vs Right (Quick Actions & Support) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column (8 cols): Recent Requests & Recent Orders */}
        <div className="lg:col-span-8 space-y-6">
          {/* Recent Requests Section */}
          <div className="card p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-navy-900">{"Demandes actives"}</h2>
              <button
                onClick={() => navigate('/client/requests')}
                className="text-xs font-semibold text-accent hover:text-accent-hover flex items-center gap-1 transition-colors"
              >
                {"Tout voir"} <ArrowUpRight size={14} />
              </button>
            </div>

            {/* Desktop Table View */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-border text-[11px] font-semibold text-text-secondary uppercase">
                    <th className="pb-3 px-3">{"Véhicule"}</th>
                    <th className="pb-3 px-3">{"Pièce automobile"}</th>
                    <th className="pb-3 px-3">Date</th>
                    <th className="pb-3 px-3 text-center">{"Offres"}</th>
                    <th className="pb-3 px-3">{"Statut"}</th>
                    <th className="pb-3 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-sm">
                {isClientResourcePending(clientDataLoadState.requests) ? <tr><td colSpan={6} className="py-8 text-center text-sm text-text-secondary">{"Chargement des demandes…"}</td></tr> : clientDataLoadState.requests === 'error' ? <tr><td colSpan={6} className="py-8 text-center text-sm text-red-700">{"Les demandes sont indisponibles. Utilisez le bouton Réessayer ci-dessus."}</td></tr> : recentRequests.length === 0 ? (
                  <tr><td colSpan={6} className="py-8 text-center text-sm text-text-secondary">{"Aucune demande de pièce pour le moment. Créez votre première demande pour recevoir des offres."}</td></tr>
                ) : recentRequests.map((req) => (
                    <tr key={req.id} className="hover:bg-surface-secondary/60 transition-colors">
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-lg bg-surface-tertiary flex items-center justify-center text-text-secondary text-xs font-bold">
                            🚗
                          </div>
                          <span className="font-medium text-navy-900">
                            {req.vehicle.brand} {req.vehicle.model} {req.vehicle.year}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-text-primary font-medium">{req.partName}</td>
                      <td className="py-3 px-3 text-text-secondary text-xs">{formatDate(req.createdAt)}</td>
                      <td className="py-3 px-3 text-center font-bold text-navy-900">{req.offersCount}</td>
                      <td className="py-3 px-3">
                        <StatusBadge status={req.status} />
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          onClick={() => navigate(`/client/requests/${req.id}`)}
                          className="px-3 py-1 border border-border text-xs font-semibold rounded-lg text-accent hover:bg-accent-light transition-colors"
                        >
                          {req.status === 'offers_received' || req.offersCount > 0 ? "Consulter les offres" : "Voir"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Card View */}
            <div className="sm:hidden space-y-3">
              {isClientResourcePending(clientDataLoadState.requests) ? <p className="py-8 text-center text-sm text-text-secondary">{"Chargement des demandes…"}</p> : clientDataLoadState.requests === 'error' ? <p className="py-8 text-center text-sm text-red-700">{"Les demandes sont indisponibles. Utilisez le bouton Réessayer ci-dessus."}</p> : recentRequests.length === 0 ? (
                <p className="py-8 text-center text-sm text-text-secondary">{"Aucune demande de pièce pour le moment. Créez votre première demande pour recevoir des offres."}</p>
              ) : recentRequests.map((req) => (
                <div key={req.id} className="p-3 border border-border rounded-xl bg-surface-secondary/40 flex flex-col gap-2">
                  <div className="flex justify-between items-start">
                    <div>
                      <p className="font-bold text-navy-900 text-sm">{req.partName}</p>
                      <p className="text-xs text-text-secondary">{req.vehicle.brand} {req.vehicle.model} {req.vehicle.year}</p>
                    </div>
                    <StatusBadge status={req.status} />
                  </div>
                  <div className="flex items-center justify-between text-xs text-text-secondary pt-2 border-t border-border">
                    <span>{req.offersCount} {"offres reçues"}</span>
                    <button
                      onClick={() => navigate(`/client/requests/${req.id}`)}
                      className="text-accent font-semibold text-xs"
                    >
                      {req.status === 'offers_received' || req.offersCount > 0 ? "Consulter les offres →" : "Voir les détails →"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Recent Orders Section (matching card layout) */}
          <div className="card p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-navy-900">{"Commandes récentes"}</h2>
              <button
                onClick={() => navigate('/client/orders')}
                className="text-xs font-semibold text-accent hover:text-accent-hover flex items-center gap-1 transition-colors"
              >
                {"Tout voir"} <ArrowUpRight size={14} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
              {isClientResourcePending(clientDataLoadState.orders) ? <p className="col-span-full py-8 text-center text-sm text-text-secondary">{"Chargement des commandes…"}</p> : clientDataLoadState.orders === 'error' ? <p className="col-span-full py-8 text-center text-sm text-red-700">{"Les commandes sont indisponibles. Utilisez le bouton Réessayer ci-dessus."}</p> : recentOrders.length === 0 ? (
                <p className="col-span-full py-8 text-center text-sm text-text-secondary">{"Aucune commande pour le moment. Les offres acceptées apparaîtront ici."}</p>
              ) : recentOrders.map((order) => (
                <div
                  key={order.id}
                  onClick={() => navigate(`/client/orders/${order.id}`)}
                  className="p-4 border border-border rounded-xl hover:shadow-md transition-all cursor-pointer bg-white flex flex-col justify-between group"
                >
                  <div>
                    <div className="flex items-center justify-between gap-1 mb-2">
                      <span className="text-[11px] font-bold text-navy-900">#{order.id}</span>
                      <span className="rounded-full bg-blue-50 px-2 py-1 text-[10px] font-semibold text-blue-800">{"Commande passée"}</span>
                    </div>
                    <p className="text-xs text-text-secondary truncate">{order.partName}</p>
                    <p className="text-[11px] text-text-tertiary truncate">{"De"} {order.sellerShop}</p>
                  </div>

                  <div className="mt-4 pt-3 border-t border-border flex items-end justify-between">
                    <div>
                      <p className="text-xs text-text-tertiary">{formatDate(order.createdAt)}</p>
                      <p className="text-sm font-bold text-navy-900">{formatCurrency(order.totalAmount)}</p>
                    </div>
                    <span className="text-xs font-semibold text-accent group-hover:translate-x-0.5 transition-transform">
                      {"Voir →"}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column (4 cols): Quick Actions, Need Help, Notifications Preview */}
        <div className="lg:col-span-4 space-y-6">
          {/* Quick Actions (matching image) */}
          <div className="card p-5">
            <h2 className="text-base font-bold text-navy-900 mb-4">{"Actions rapides"}</h2>
            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => navigate('/client/requests/new')}
                className="p-3.5 rounded-xl border border-border hover:border-accent hover:bg-accent-light/40 flex flex-col items-center justify-center text-center transition-all group"
              >
                <div className="w-9 h-9 rounded-full bg-blue-50 text-accent flex items-center justify-center mb-2 group-hover:scale-110 transition-transform">
                  <PlusCircle size={20} />
                </div>
                <span className="text-xs font-semibold text-navy-900">{"Demander une pièce"}</span>
              </button>

              <button
                onClick={() => navigate('/client/offers')}
                className="p-3.5 rounded-xl border border-border hover:border-purple-300 hover:bg-purple-50 flex flex-col items-center justify-center text-center transition-all group"
              >
                <div className="w-9 h-9 rounded-full bg-purple-50 text-purple-600 flex items-center justify-center mb-2 group-hover:scale-110 transition-transform">
                  <Tag size={20} />
                </div>
                <span className="text-xs font-semibold text-navy-900">{"Voir les offres"}</span>
              </button>

              <button
                onClick={() => navigate('/client/orders')}
                className="p-3.5 rounded-xl border border-border hover:border-amber-300 hover:bg-amber-50 flex flex-col items-center justify-center text-center transition-all group"
              >
                <div className="w-9 h-9 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mb-2 group-hover:scale-110 transition-transform">
                  <Package size={20} />
                </div>
                <span className="text-xs font-semibold text-navy-900">{"Voir les commandes"}</span>
              </button>

            </div>
          </div>

          {/* Need Help Support Card */}
          <div className="card p-5">
            <div className="flex items-center gap-3 mb-2">
              <div className="w-8 h-8 rounded-lg bg-blue-100 text-accent flex items-center justify-center">
                <HelpCircle size={18} />
              </div>
              <h3 className="text-sm font-bold text-navy-900">{"Besoin d’aide ?"}</h3>
            </div>
            <p className="text-xs text-text-secondary leading-relaxed mb-4">
              {"L’équipe d’assistance est à votre disposition pour toute question concernant vos commandes."}
            </p>
            <button
              onClick={() => navigate('/client/support')}
              className="w-full btn-secondary text-xs font-semibold py-2"
            >
              {"Contacter l’assistance"}
            </button>
          </div>

          {/* Notifications Preview */}
          <div className="card p-5">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-base font-bold text-navy-900">Notifications</h2>
              <button onClick={() => navigate('/client/notifications')} className="text-xs font-semibold text-accent hover:underline">{"Tout voir"}</button>
            </div>
            {isClientResourcePending(clientDataLoadState.notifications) ? <p role="status" className="py-6 text-center text-xs text-text-secondary">{"Chargement des notifications…"}</p> : clientDataLoadState.notifications === 'error' ? <div role="alert" className="py-4 text-xs text-red-700">{clientDataLoadErrors.notifications || "Impossible de charger les notifications."}<button onClick={() => void retryClientResource('notifications')} className="mt-2 block underline">{"Réessayer les notifications"}</button></div> : recentNotifications.length ? <div className="divide-y divide-border">{recentNotifications.map((notification) => <div key={notification.id} className="py-3 first:pt-0 last:pb-0"><div className="flex items-start justify-between gap-3"><p className="text-xs font-bold text-navy-900">{notification.title}</p><time className="shrink-0 text-[10px] text-text-tertiary">{formatTimeAgo(notification.createdAt)}</time></div><p className="mt-1 text-xs leading-relaxed text-text-secondary">{notification.message}</p></div>)}</div> : <div className="py-6 text-center"><p className="text-xs font-bold text-navy-900">{"Aucune notification pour le moment"}</p><p className="mt-1 text-[11px] text-text-secondary">{"Les mises à jour des offres et commandes apparaîtront ici."}</p></div>}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ClientDashboard;

