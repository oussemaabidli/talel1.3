import React, { useEffect, useState } from 'react';
import { useStore } from '../../store/useStore';
import { Save, ShieldCheck, DollarSign } from 'lucide-react';
import { hostApi } from '../../api/host';

export const HostSettings: React.FC = () => {
  const { addToast } = useStore();

  const [platformName, setPlatformName] = useState('AutoParts Pro');
  const [supportEmail, setSupportEmail] = useState('support@autopartspro.dz');
  const [currency, setCurrency] = useState('TND');
  const [commissionRate, setCommissionRate] = useState(5);
  const [escrowHoldHours, setEscrowHoldHours] = useState(48);
  const [restrictDirectContact, setRestrictDirectContact] = useState(true);
  const [emailAlerts, setEmailAlerts] = useState(true);

  useEffect(() => {
    hostApi<Array<{ key: string; value: unknown }>>('/host/settings').then((settings) => {
      const values = Object.fromEntries(settings.map((setting) => [setting.key, setting.value]));
      if (typeof values.platformName === 'string') setPlatformName(values.platformName);
      if (typeof values.supportEmail === 'string') setSupportEmail(values.supportEmail);
      if (typeof values.currency === 'string') setCurrency(values.currency);
      if (typeof values.commissionRate === 'number') setCommissionRate(values.commissionRate);
      if (typeof values.escrowHoldHours === 'number') setEscrowHoldHours(values.escrowHoldHours);
      if (typeof values.restrictDirectContact === 'boolean') setRestrictDirectContact(values.restrictDirectContact);
      if (typeof values.emailAlerts === 'boolean') setEmailAlerts(values.emailAlerts);
    }).catch((error) => addToast('error', error instanceof Error ? error.message : "Impossible de charger les paramètres."));
  }, [addToast]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const settings = { platformName, supportEmail, currency, commissionRate, escrowHoldHours, restrictDirectContact, emailAlerts };
    try {
      await Promise.all(Object.entries(settings).map(([key, value]) => hostApi(`/host/settings/${key}`, { method: 'PATCH', body: JSON.stringify({ value }) })));
      addToast('success', "Paramètres de la plateforme enregistrés");
    } catch (error) { addToast('error', error instanceof Error ? error.message : "Impossible d’enregistrer les paramètres."); }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-16">
      <div>
        <h1 className="text-2xl font-extrabold text-navy-900">{"Paramètres et règles de la plateforme"}</h1>
        <p className="text-sm text-text-secondary">
          {"Les commissions, séquestres, devises et alertes e-mail sont des paramètres de politique uniquement. Les intégrations de paiement et de notification ne sont pas connectées."}
        </p>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        {/* Marketplace Commission & Financial Parameters */}
        <div className="card p-6 space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-border">
            <DollarSign size={18} className="text-primary" />
            <h2 className="text-sm font-bold text-navy-900 uppercase tracking-wider">
              {"Règles financières et commissions"}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label">{"Commission de la plateforme (%)"}</label>
              <input
                type="number"
                min="0"
                max="25"
                step="0.5"
                value={commissionRate}
                onChange={(e) => setCommissionRate(parseFloat(e.target.value) || 0)}
                className="input-field font-bold text-navy-900"
              />
              <p className="text-[11px] text-text-secondary mt-1">
                {"Règle enregistrée uniquement ; les retenues nécessitent une intégration de paiement."}
              </p>
            </div>

            <div>
              <label className="label">{"Durée du séquestre (heures)"}</label>
              <input
                type="number"
                min="12"
                max="168"
                value={escrowHoldHours}
                onChange={(e) => setEscrowHoldHours(parseInt(e.target.value) || 48)}
                className="input-field"
              />
              <p className="text-[11px] text-text-secondary mt-1">
                {"Règle enregistrée uniquement ; la libération du séquestre n’est pas connectée."}
              </p>
            </div>
          </div>
        </div>

        {/* Transaction Security & Anti-Disintermediation Rules */}
        <div className="card p-6 space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-border">
            <ShieldCheck size={18} className="text-accent" />
            <h2 className="text-sm font-bold text-navy-900 uppercase tracking-wider">
              {"Sécurité et prévention des échanges hors plateforme"}
            </h2>
          </div>

          <div className="space-y-3">
            <label className="flex items-start gap-3 p-3 rounded-xl border border-border cursor-pointer hover:bg-surface-secondary/50">
              <input
                type="checkbox"
                checked={restrictDirectContact}
                onChange={(e) => setRestrictDirectContact(e.target.checked)}
                className="mt-0.5 rounded text-accent"
              />
              <div>
                <p className="text-xs font-bold text-navy-900">{"Limiter les échanges aux conversations liées aux demandes"}</p>
                <p className="text-[11px] text-text-secondary mt-0.5">
                  {"Bloquer les numéros de téléphone, adresses e-mail, identifiants sociaux et liens externes dans les messages entre clients et vendeurs. Cela ne garantit pas la transaction et n’offre pas de protection à l’acheteur."}
                </p>
              </div>
            </label>

          </div>
        </div>

        {/* General Details */}
        <div className="card p-6 space-y-4">
          <h2 className="text-sm font-bold text-navy-900 uppercase tracking-wider pb-2 border-b border-border">
            {"Paramètres généraux de la plateforme"}
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label">{"Nom de la plateforme"}</label>
              <input
                type="text"
                value={platformName}
                onChange={(e) => setPlatformName(e.target.value)}
                className="input-field"
              />
            </div>

            <div>
              <label className="label">{"Adresse e-mail officielle de l’assistance"}</label>
              <input
                type="email"
                value={supportEmail}
                onChange={(e) => setSupportEmail(e.target.value)}
                className="input-field"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button type="submit" className="btn-primary py-3 px-6 rounded-xl font-bold flex items-center gap-2">
            <Save size={16} /> {"Enregistrer la configuration"}
          </button>
        </div>
      </form>
    </div>
  );
};

export default HostSettings;

