import React, { useRef, useState } from 'react';
import { useClientWorkspace as useStore } from '../../data/useClientWorkspace';
import { clientApiRoutes } from '../../api/client';
import { createMutationGate } from '../../utils/mutationGate';
import { getClientSessionSnapshot, isClientSessionCurrent } from '../../utils/clientDataRuntime';
import { Avatar, Modal } from '../../components/ui';
import { vehicleBrands, vehicleModels } from '../../data/mockData';
import type { Vehicle } from '../../types';
import { AccountActions } from '@talel/design-system';
import { centralAuthUrl } from '../../../../shared/unifiedAuth';
import {
  Plus, Trash2,
  Save
} from 'lucide-react';

export const ClientProfile: React.FC = () => {
  const { currentClient, requests, updateClient, addToast, logout } = useStore();
  const mutationGate = useRef(createMutationGate()).current;
  const [isSaving, setIsSaving] = useState(false);

  const runProfileMutation = async (operation: () => Promise<void>) => {
    const ran = await mutationGate.run(async () => { setIsSaving(true); try { await operation(); } finally { setIsSaving(false); } });
    if (!ran) addToast('info', "Un enregistrement de profil ou de véhicule est déjà en cours. Réessayez une fois terminé.");
  };

  const [name, setName] = useState(currentClient.name);
  const [city, setCity] = useState(currentClient.city);
  const [address, setAddress] = useState(currentClient.address);

  // New vehicle modal
  const [isAddVehicleOpen, setIsAddVehicleOpen] = useState(false);
  const [vehicleToRemove, setVehicleToRemove] = useState<Vehicle | null>(null);
  const [newBrand, setNewBrand] = useState('Toyota');
  const [newModel, setNewModel] = useState('Corolla');
  const [newYear, setNewYear] = useState(2022);
  const [newEngine, setNewEngine] = useState('1.8L Hybrid');
  const [newVin, setNewVin] = useState('');

  const modelsForBrand = vehicleModels[newBrand] || ['Standard'];
  const profileCompletion = Math.round(([name.trim(), city.trim(), address.trim(), currentClient.savedVehicles.length > 0].filter(Boolean).length / 4) * 100);
  const authBase = import.meta.env.VITE_AUTH_BASE_URL || 'http://localhost:3004';

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const session = getClientSessionSnapshot();
    await runProfileMutation(async () => {
      try { const saved = await clientApiRoutes.profile({ name, phone: currentClient.phone, city, address, vehicles: currentClient.savedVehicles }); if (!isClientSessionCurrent(session)) return; updateClient({ name: saved.name, city: saved.city ?? '', address: saved.address ?? '' }); addToast('success', "Profil mis à jour"); }
      catch (e) { addToast('error', e instanceof Error ? e.message : "Impossible d’enregistrer le profil."); }
    });
  };

  const handleAddVehicle = async () => {
    const vin = newVin.trim().toUpperCase();
    if (vin && !/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) {
      addToast('error', "Saisissez un VIN valide de 17 caractères ou laissez le champ vide.");
      return;
    }
    const newVehicle: Vehicle = {
      id: `v-${Date.now()}`,
      brand: newBrand,
      model: newModel,
      year: newYear,
      engine: newEngine,
      vin,
    };

    const savedVehicles = [...currentClient.savedVehicles, newVehicle];
    const session = getClientSessionSnapshot();
    await runProfileMutation(async () => {
      try { const saved = await clientApiRoutes.profile({ name: currentClient.name, phone: currentClient.phone, city: currentClient.city, address: currentClient.address, vehicles: savedVehicles }); if (!isClientSessionCurrent(session)) return; updateClient({ savedVehicles: saved.vehicles }); setNewVin(''); setIsAddVehicleOpen(false); addToast('success', `${newBrand} ${newModel} ajouté à votre garage`); }
      catch (e) { addToast('error', e instanceof Error ? e.message : "Impossible d’enregistrer le véhicule."); }
    });
  };

  const handleSaveVehicles = async () => {
    const session = getClientSessionSnapshot();
    await runProfileMutation(async () => {
      try {
        const saved = await clientApiRoutes.profile({ vehicles: currentClient.savedVehicles });
        if (!isClientSessionCurrent(session)) return;
        updateClient({ savedVehicles: saved.vehicles });
        addToast('success', "Les véhicules enregistrés sont conservés dans votre compte Talel.");
      } catch (e) {
        addToast('error', e instanceof Error ? e.message : "Impossible d’enregistrer les véhicules.");
      }
    });
  };

  const handleAccountSessionEnded = (message: string) => {
    logout();
    const destination = new URL(centralAuthUrl(authBase, { role: 'CLIENT' }));
    destination.searchParams.set('notice', message.startsWith('Password changed') ? 'password-changed' : 'account-closed');
    window.location.replace(destination.toString());
  };

  const handleDeleteVehicle = async (vehicleId: string) => {
    const vehicle = currentClient.savedVehicles.find((item) => item.id === vehicleId);
    if (!vehicle) return;
    const activeStatuses = ['published', 'offers_received', 'offer_accepted'];
    const possibleLinks = requests.filter((request) => activeStatuses.includes(request.status)
      && request.vehicle.brand.toLocaleLowerCase() === vehicle.brand.toLocaleLowerCase()
      && request.vehicle.model.toLocaleLowerCase() === vehicle.model.toLocaleLowerCase()
      && request.vehicle.year === vehicle.year);
    if (possibleLinks.length) {
      const references = possibleLinks.map((request) => request.id);
      addToast('error', `Le retrait du véhicule est bloqué tant que des demandes actives peuvent l’utiliser. Demandes : ${references.join(', ')}.`);
      setVehicleToRemove(null);
      return;
    }
    const savedVehicles = currentClient.savedVehicles.filter(v => v.id !== vehicleId);
    const session = getClientSessionSnapshot();
    await runProfileMutation(async () => {
      try { const saved = await clientApiRoutes.profile({ name: currentClient.name, phone: currentClient.phone, city: currentClient.city, address: currentClient.address, vehicles: savedVehicles }); if (!isClientSessionCurrent(session)) return; updateClient({ savedVehicles: saved.vehicles }); setVehicleToRemove(null); addToast('info', "Véhicule retiré du garage"); }
      catch (e) { addToast('error', e instanceof Error ? e.message : "Impossible de retirer le véhicule."); }
    });
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-16">
      <div>
        <h1 className="text-2xl font-extrabold text-navy-900">{currentClient.name}</h1>
        <p className="text-sm text-text-secondary">
          {"Gérez votre profil, vos adresses de livraison et les véhicules de votre garage."}
        </p>
      </div>

      {/* Profile Overview Card */}
      <div className="card p-6 flex flex-col sm:flex-row items-center gap-5">
        <Avatar name={currentClient.name} size="lg" className="w-16 h-16 text-xl" />
        <div className="text-center sm:text-left flex-1">
          <h2 className="text-lg font-bold text-navy-900">{currentClient.name}</h2>
          <p className="text-xs text-text-secondary">{currentClient.email}{currentClient.city ? ` • ${currentClient.city}` : ''}</p>
          <div className="mt-3 flex flex-wrap gap-2 justify-center sm:justify-start">
            <span className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${currentClient.isVerified ? 'bg-green-50 text-green-800' : 'bg-amber-50 text-amber-900'}`}>
              {currentClient.isVerified ? "Compte vérifié" : "Vérification en attente"}
            </span>
            <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-800">
              {currentClient.savedVehicles.length} {"enregistré"} {currentClient.savedVehicles.length === 1 ? "véhicule" : "véhicules"}
            </span>
          </div>
          <div className="mt-4 max-w-sm" aria-label={`Profil complété à ${profileCompletion} %`}>
            <div className="mb-1.5 flex justify-between text-xs"><span className="font-semibold text-text-secondary">{"Profil complété"}</span><span className="font-bold text-text-primary">{profileCompletion}%</span></div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${profileCompletion}%` }} /></div>
            <p className="mt-1 text-[11px] text-text-secondary">{"La réalisation est distincte de la vérification du compte."}</p>
          </div>
        </div>
      </div>

      {/* Main Settings Form */}
        <form data-guest-action="general" onSubmit={handleSaveProfile} className="card p-6 space-y-6">
        <h3 className="text-sm font-bold text-navy-900 uppercase tracking-wider pb-2 border-b border-border">
          {"Informations personnelles"}
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="label" htmlFor="client-profile-name">{"Nom complet"}</label>
            <input
              id="client-profile-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="input-field"
              required
            />
          </div>

          <div>
            <label className="label" htmlFor="client-profile-email">{"Adresse e-mail"}</label>
            <input
              id="client-profile-email"
              type="email"
              value={currentClient.email}
              className="input-field"
              readOnly
            />
          </div>

          <div>
            <label className="label" htmlFor="client-profile-phone">{"Numéro de téléphone"}</label>
            <input
              id="client-profile-phone"
              type="text"
              value={currentClient.phone}
              className="input-field"
              readOnly
            />
          </div>

          <div>
            <label className="label" htmlFor="client-profile-city">{"Ville / région"}</label>
            <input
              id="client-profile-city"
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="input-field"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="label" htmlFor="client-profile-address">{"Adresse de livraison par défaut"}</label>
            <input
              id="client-profile-address"
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="input-field"
            />
          </div>
        </div>

        <div className="flex justify-end pt-3 border-t border-border">
          <button type="submit" disabled={isSaving} className="btn-primary flex items-center gap-2">
            <Save size={16} /> {"Enregistrer les modifications"}
          </button>
        </div>
      </form>

      <div data-guest-action="general"><AccountActions
        api={{
          requestStepUp: clientApiRoutes.requestAccountStepUp,
          changePassword: clientApiRoutes.changeAccountPassword,
          requestClosure: clientApiRoutes.requestAccountClosure,
        }}
        onSessionEnded={handleAccountSessionEnded}
      /></div>

      {/* Saved Vehicles Garage */}
      <div className="card p-6 space-y-4">
        <div className="flex flex-col gap-3 border-b border-border pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-bold text-navy-900 uppercase tracking-wider">
              {"Mon garage (véhicules enregistrés)"}
            </h3>
            <p className="text-xs text-text-secondary mt-0.5">
              {"Sélectionnez un véhicule enregistré pour remplir plus facilement vos demandes."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
                <button type="button" data-guest-action="general" onClick={() => void handleSaveVehicles()} disabled={isSaving} className="btn-secondary text-xs py-2 px-3 flex items-center gap-1.5">
              <Save size={15} /> {isSaving ? "Enregistrement…" : "Enregistrer les véhicules"}
            </button>
                <button type="button" data-guest-action="general" onClick={() => setIsAddVehicleOpen(true)} disabled={isSaving} className="btn-accent text-xs py-2 px-3 flex items-center gap-1.5">
              <Plus size={15} /> {"Ajouter un véhicule"}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {currentClient.savedVehicles.map((v) => (
            <div
              key={v.id}
              className="p-4 rounded-xl border border-border bg-surface-secondary/40 flex items-start justify-between gap-3 hover:border-slate-300 transition-colors"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-accent flex items-center justify-center font-bold text-sm">
                  🚗
                </div>
                <div>
                  <h4 className="text-sm font-bold text-navy-900">{v.brand} {v.model}</h4>
                  <p className="text-xs text-text-secondary font-medium">{[v.year || 'Year not set', v.engine].filter(Boolean).join(' • ')}</p>
                  {v.vin && <p className="mt-1 break-all font-mono text-[11px] text-text-tertiary">VIN: {v.vin}</p>}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  const hasPossibleActiveLink = requests.some((request) => ['published', 'offers_received', 'offer_accepted'].includes(request.status)
                    && request.vehicle.brand.toLocaleLowerCase() === v.brand.toLocaleLowerCase()
                    && request.vehicle.model.toLocaleLowerCase() === v.model.toLocaleLowerCase()
                    && request.vehicle.year === v.year);
                  if (hasPossibleActiveLink) void handleDeleteVehicle(v.id);
                  else setVehicleToRemove(v);
                }}
                disabled={isSaving}
                className="p-1 text-text-tertiary hover:text-danger rounded-lg transition-colors"
                title={"Retirer le véhicule"}
                aria-label={`Retirer ${v.brand} ${v.model} du garage`}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Add Vehicle Modal */}
      <Modal
        isOpen={isAddVehicleOpen}
        onClose={() => setIsAddVehicleOpen(false)}
        title={"Ajouter un véhicule au garage"}
      >
        <div className="space-y-4">
          <div>
            <label className="label" htmlFor="garage-brand">{"Marque"}</label>
            <select
              id="garage-brand"
              value={newBrand}
              onChange={(e) => {
                setNewBrand(e.target.value);
                setNewModel(vehicleModels[e.target.value]?.[0] || 'Standard');
              }}
              className="select-field"
            >
              {vehicleBrands.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="label" htmlFor="garage-model">{"Modèle"}</label>
            <select
              id="garage-model"
              value={newModel}
              onChange={(e) => setNewModel(e.target.value)}
              className="select-field"
            >
              {modelsForBrand.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="garage-year">{"Année"}</label>
              <input
                id="garage-year"
                type="number"
                min="1900"
                max="2100"
                value={newYear}
                onChange={(e) => setNewYear(parseInt(e.target.value) || 2022)}
                className="input-field"
              />
            </div>
            <div>
              <label className="label" htmlFor="garage-engine">{"Motorisation / finition"}</label>
              <input
                id="garage-engine"
                type="text"
                placeholder={"p. ex. 1.6L TDI"}
                value={newEngine}
                onChange={(e) => setNewEngine(e.target.value)}
                className="input-field"
              />
            </div>
          </div>

          <div>
            <label className="label" htmlFor="garage-vin">{"VIN (facultatif)"}</label>
            <input
              id="garage-vin"
              type="text"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={17}
              value={newVin}
              onChange={(e) => setNewVin(e.target.value.toUpperCase().replace(/[^A-HJ-NPR-Z0-9]/g, ''))}
              className="input-field font-mono uppercase tracking-wider"
              placeholder={"VIN de 17 caractères"}
              aria-describedby="garage-vin-help"
            />
            <p id="garage-vin-help" className="mt-1 text-xs text-text-secondary">{"Saisissez les 17 caractères pour utiliser ce véhicule dans une demande."}</p>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <button
              type="button"
              onClick={() => setIsAddVehicleOpen(false)}
              className="btn-secondary text-xs"
            >
              {"Annuler"}
            </button>
            <button
              type="button"
              onClick={handleAddVehicle}
              disabled={isSaving}
              className="btn-primary text-xs flex items-center gap-1.5"
            >
              <Plus size={15} /> {"Ajouter au garage"}
            </button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={vehicleToRemove !== null} onClose={() => setVehicleToRemove(null)} title={"Retirer le véhicule du garage"}>
        <p className="text-sm text-text-secondary">{"Retirer"} {vehicleToRemove?.brand} {vehicleToRemove?.model} {"de vos véhicules enregistrés ? Les demandes et commandes existantes conservent leurs informations."}</p>
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button type="button" className="btn-secondary" disabled={isSaving} onClick={() => setVehicleToRemove(null)}>{"Conserver le véhicule"}</button>
          <button type="button" className="btn-danger" disabled={isSaving || !vehicleToRemove} onClick={() => { if (vehicleToRemove) void handleDeleteVehicle(vehicleToRemove.id); }}>{isSaving ? "Suppression…" : "Retirer le véhicule"}</button>
        </div>
      </Modal>
    </div>
  );
};

export default ClientProfile;

