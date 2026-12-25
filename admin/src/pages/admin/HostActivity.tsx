import { frenchAuditAction, frenchAuditDetail } from '../../../../shared/frenchLabels.ts';
import React, { useEffect, useState } from 'react';
import { useStore } from '../../store/useStore';
import { SearchInput } from '../../components/ui';
import { formatDateTime, formatTimeAgo } from '../../utils/helpers';
import { listHostInactiveSellers, type HostSellerInactivityPage } from '../../api/host';

const dateInputValue = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const dateDaysAgo = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return dateInputValue(date);
};

export const HostActivity: React.FC = () => {
  const { activityLogs } = useStore();
  const [search, setSearch] = useState('');
  const [inactiveBefore, setInactiveBefore] = useState(() => dateDaysAgo(30));
  const [inactivePage, setInactivePage] = useState(1);
  const [inactivity, setInactivity] = useState<HostSellerInactivityPage | null>(null);
  const [inactivityLoading, setInactivityLoading] = useState(true);
  const [inactivityError, setInactivityError] = useState('');

  useEffect(() => {
    if (!inactiveBefore) {
      setInactivity(null);
      setInactivityLoading(false);
      setInactivityError("Choisissez une date pour filtrer les vendeurs inactifs.");
      return;
    }

    let active = true;
    setInactivityLoading(true);
    setInactivityError('');
    setInactivity(null);
    const before = new Date(`${inactiveBefore}T00:00:00`).toISOString();
    listHostInactiveSellers(before, inactivePage)
      .then((result) => { if (active) setInactivity(result); })
      .catch((error: unknown) => { if (active) setInactivityError(error instanceof Error ? error.message : 'Impossible de charger l’activité du vendeur.'); })
      .finally(() => { if (active) setInactivityLoading(false); });
    return () => { active = false; };
  }, [inactiveBefore, inactivePage]);

  const filteredLogs = activityLogs.filter(log => {
    if (log.userRole !== 'seller') return false;
    if (search) {
      const q = search.toLowerCase();
      return log.userName.toLowerCase().includes(q) || frenchAuditAction(log.action).toLowerCase().includes(q) || frenchAuditDetail(log.details).toLowerCase().includes(q) || log.action.toLowerCase().includes(q) || log.details.toLowerCase().includes(q);
    }
    return true;
  });
  const today = dateInputValue(new Date());
  const inactiveSellers = inactivity?.items ?? [];

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
      <div>
        <h1 className="text-2xl font-extrabold text-navy-900">{"Journal d’audit des activités des vendeurs"}</h1>
        <p className="text-sm text-text-secondary">
          {"Événements d’audit effectués par les comptes vendeurs."}
        </p>
      </div>

      <div className="card p-4 flex flex-col sm:flex-row items-center gap-3 justify-between">
        <div className="w-full sm:w-80">
          <h2 className="mb-2 text-sm font-bold text-navy-900">{"Rechercher dans l’activité des vendeurs"}</h2>
          <SearchInput value={search} onChange={setSearch} placeholder={"Rechercher par utilisateur, action ou détail…"} />
        </div>
      </div>

      <section className="card overflow-hidden">
        <div className="flex flex-col gap-4 border-b border-border p-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-base font-bold text-navy-900">{"Historique d’inactivité des vendeurs"}</h2>
            <p className="mt-1 text-xs text-text-secondary">{"Trouvez les comptes vendeurs actifs sans connexion réussie depuis la date choisie."}</p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <span className="mb-1 block text-[11px] font-semibold uppercase text-text-secondary">{"Sélection rapide"}</span>
              <div className="flex gap-1.5">
                {[7, 30, 90].map((days) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() => { setInactiveBefore(dateDaysAgo(days)); setInactivePage(1); }}
                    aria-pressed={inactiveBefore === dateDaysAgo(days)}
                    className={`${inactiveBefore === dateDaysAgo(days) ? 'btn-primary' : 'btn-secondary'} px-3 py-2 text-xs`}
                  >
                    {days} {"jours"}
                  </button>
                ))}
              </div>
            </div>
            <label className="text-[11px] font-semibold uppercase text-text-secondary">
              {"Dernière connexion avant le"}
              <input
                type="date"
                value={inactiveBefore}
                max={today}
                onChange={(event) => { setInactiveBefore(event.target.value); setInactivePage(1); }}
                className="input-field mt-1 block min-w-40 text-sm font-normal text-navy-900"
              />
            </label>
          </div>
        </div>
        {inactivityError ? <p role="alert" className="m-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{inactivityError}</p> : null}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border bg-surface-secondary/50 text-[11px] font-semibold uppercase text-text-secondary">
                <th className="px-4 py-3">{"Vendeur / boutique"}</th>
                <th className="px-4 py-3">{"E-mail"}</th>
                <th className="px-4 py-3">{"Dernière connexion"}</th>
                <th className="px-4 py-3 text-right">{"Inactif depuis"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {inactivityLoading ? <tr><td colSpan={4} className="p-6 text-center text-sm text-text-secondary">{"Chargement de l’activité du vendeur…"}</td></tr> : null}
              {!inactivityLoading && !inactivityError && inactiveSellers.length === 0 ? <tr><td colSpan={4} className="p-6 text-center text-sm text-text-secondary">{"Aucun vendeur actif ne correspond à cette date."}</td></tr> : null}
              {!inactivityLoading && !inactivityError && inactiveSellers.map((seller) => {
                const inactiveDays = seller.lastLoginAt ? Math.max(0, Math.floor((Date.now() - new Date(seller.lastLoginAt).getTime()) / 86_400_000)) : null;
                return <tr key={seller.id} className="hover:bg-surface-secondary/40">
                  <td className="px-4 py-3.5"><span className="block font-semibold text-navy-900">{seller.shopName}</span><span className="mt-0.5 block text-text-secondary">{seller.name}</span></td>
                  <td className="px-4 py-3.5 text-text-secondary">{seller.email}</td>
                  <td className="px-4 py-3.5 text-text-secondary">{seller.lastLoginAt ? formatDateTime(seller.lastLoginAt) : "Aucune connexion enregistrée"}</td>
                  <td className="px-4 py-3.5 text-right font-semibold text-navy-900">{inactiveDays === null ? "Aucun enregistrement" : `${inactiveDays} jours`}</td>
                </tr>;
              })}
            </tbody>
          </table>
        </div>
        {!inactivityError && inactivity && inactivity.pagination.total > inactivity.pagination.limit ? <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-text-secondary">
          <span>Page {inactivity.pagination.page} {"sur"} {inactivity.pagination.totalPages} · {inactivity.pagination.total} {"Vendeurs"}</span>
          <div className="flex gap-2">
            <button type="button" className="btn-secondary px-3 py-1.5" disabled={inactivePage <= 1 || inactivityLoading} onClick={() => setInactivePage((page) => page - 1)}>{"Précédent"}</button>
            <button type="button" className="btn-secondary px-3 py-1.5" disabled={inactivePage >= inactivity.pagination.totalPages || inactivityLoading} onClick={() => setInactivePage((page) => page + 1)}>{"Suivant"}</button>
          </div>
        </div> : null}
      </section>

      <div className="card overflow-hidden">
        <header className="flex items-end justify-between gap-4 border-b border-border p-5"><div><h2 className="text-base font-bold text-navy-900">{"Événements des vendeurs"}</h2><p className="mt-1 text-xs text-text-secondary">{"Actions des vendeurs enregistrées par la plateforme."}</p></div><span className="font-mono text-xs text-text-secondary">{filteredLogs.length} {"ÉVÉNEMENTS"}</span></header>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border text-[11px] font-semibold text-text-secondary uppercase bg-surface-secondary/50">
                <th className="py-3 px-4">{"Type d’événement / action"}</th>
                <th className="py-3 px-4">{"Vendeur"}</th>
                <th className="py-3 px-4">{"Fiche vendeur / contexte"}</th>
                <th className="py-3 px-4 text-right">{"Horodatage"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredLogs.map((log) => (
                <tr key={log.id} className="hover:bg-surface-secondary/40 transition-colors">
                  <td className="py-3.5 px-4">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-primary" />
                      <span className="font-bold text-navy-900">{frenchAuditAction(log.action)}</span>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 font-semibold text-navy-900">
                    {log.userName}
                  </td>
                  <td className="py-3.5 px-4 text-text-secondary">
                    {frenchAuditDetail(log.details)}
                  </td>
                  <td className="py-3.5 px-4 text-right text-text-tertiary">
                    <span className="block font-medium text-navy-900">{formatTimeAgo(log.timestamp)}</span>
                    <span className="text-[10px]">{formatDateTime(log.timestamp)}</span>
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

export default HostActivity;

