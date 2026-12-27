import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useClientWorkspace as useStore } from '../../data/useClientWorkspace';
import { useWorkspaceGuest } from '../../../../packages/guest-exploration/src/WorkspaceGuest';
import { clientApiRoutes } from '../../api/client';
import { clientNotificationDestination } from '../../utils/notificationDestination';
import { isClientResourcePending } from '../../utils/clientDataLoading';
import { retryClientResource } from '../../utils/clientDataRuntime';
import { formatTimeAgo } from '../../utils/helpers';
import {
  Bell, Check, CheckCheck, Tag, ArrowRight
} from 'lucide-react';

export const ClientNotifications: React.FC = () => {
  const guest = useWorkspaceGuest();
  const navigate = useNavigate();
  const { clientNotifications, markNotificationRead, markAllNotificationsRead, clientDataLoadState, clientDataLoadErrors, addToast } = useStore();

  const handleMarkAll = async () => {
    try { await clientApiRoutes.markAllRead(); markAllNotificationsRead('client'); addToast('success', "Toutes les notifications ont été marquées comme lues"); }
    catch (e) { addToast('error', e instanceof Error ? e.message : "Impossible de mettre à jour les notifications."); }
  };
  const handleMarkRead = async (id: string) => {
    if (guest) return;
    try { await clientApiRoutes.markRead(id); markNotificationRead(id); }
    catch (e) { addToast('error', e instanceof Error ? e.message : "Impossible de mettre à jour la notification."); }
  };

  const getIcon = (type: string) => {
    switch (type) {
      case 'offer_received':
        return <Tag size={16} className="text-purple-600" />;
      default:
        return <Bell size={16} className="text-primary" />;
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-16">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-navy-900">{"Centre de notifications"}</h1>
          <p className="text-sm text-text-secondary">
            {"Suivez vos devis, les mises à jour de la plateforme et les connexions à votre compte."}
          </p>
        </div>

        {clientNotifications.length > 0 && (
          <button
            data-guest-action="general"
            onClick={handleMarkAll}
            className="btn-secondary text-xs flex items-center gap-1.5 self-start sm:self-auto"
          >
            <CheckCheck size={15} /> {"Tout marquer comme lu"}
          </button>
        )}
      </div>

      {/* Notifications List */}
      <div className="card overflow-hidden">
        {isClientResourcePending(clientDataLoadState.notifications) ? <div role="status" className="card py-16 text-center text-sm text-text-secondary">{"Chargement des notifications…"}</div> : clientDataLoadState.notifications === 'error' ? <div role="alert" className="card border border-red-200 bg-red-50 p-8 text-center text-sm text-red-800">{clientDataLoadErrors.notifications || "Impossible de charger les notifications."} <button onClick={() => void retryClientResource('notifications')} className="ml-2 underline font-semibold">{"Réessayer les notifications"}</button></div> : clientNotifications.length === 0 ? (
          <div className="py-16 text-center">
            <Bell size={36} className="text-slate-300 mx-auto mb-2" />
            <h3 className="text-sm font-bold text-navy-900">{"Vous êtes à jour !"}</h3>
            <p className="text-xs text-text-secondary mt-0.5">{"Vous n’avez aucune notification non lue."}</p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {clientNotifications.map((n) => (
              <div
                key={n.id}
                className={`p-4 sm:p-5 flex items-start justify-between gap-4 transition-colors ${
                  n.isRead ? 'bg-white hover:bg-slate-50' : 'bg-blue-50/40 hover:bg-blue-50/60'
                }`}
              >
                <div className="flex items-start gap-3.5 flex-1 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-surface-tertiary flex items-center justify-center shrink-0 mt-0.5">
                    {getIcon(n.type)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-bold text-navy-900">{n.title}</p>
                      {!n.isRead && (
                        <span className="w-2 h-2 rounded-full bg-accent" />
                      )}
                    </div>
                    <p className="text-xs text-text-primary mt-0.5 leading-relaxed">
                      {n.message}
                    </p>
                    <span className="text-[10px] text-text-tertiary mt-1 block">
                      {formatTimeAgo(n.createdAt)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {n.link && (
                    <button
                      onClick={() => {
                        void handleMarkRead(n.id);
                        const destination = clientNotificationDestination(n.link);
                        if (destination) navigate(destination);
                      }}
                      className="px-3 py-1.5 rounded-lg border border-border text-xs font-semibold text-accent hover:bg-accent-light transition-colors flex items-center gap-1"
                    >
                      {"Voir"} <ArrowRight size={13} />
                    </button>
                  )}

                  {!n.isRead && (
                    <button
                      data-guest-action="general"
                      onClick={() => void handleMarkRead(n.id)}
                      title={"Marquer comme lu"}
                      className="p-1.5 rounded-lg text-text-tertiary hover:text-navy-900 hover:bg-surface-secondary"
                    >
                      <Check size={16} />
                    </button>
                  )}

                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default ClientNotifications;

