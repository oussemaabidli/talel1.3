import { useSellerWorkspaceReads } from '../../data/useSellerWorkspaceReads';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Car, Check, Loader2, Search } from 'lucide-react';
import { vehicleMakes } from '../../../../shared/vehicleMakes.ts';
import { api, ApiError } from '../../api/client';
import { useStore } from '../../store/useStore';

type SellerProfileData = { supportedMakes?: string[] };

export const SellerInventory: React.FC = () => {
  const reads = useSellerWorkspaceReads();
  const addToast = useStore((state) => state.addToast);
  const [selectedMakes, setSelectedMakes] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [savingMake, setSavingMake] = useState<string | null>(null);
  const savingRef = useRef(false);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const result = await reads.get<{ data: SellerProfileData }>('/seller/profile');
      const savedMakes = Array.isArray(result.data.supportedMakes) ? result.data.supportedMakes : [];
      setSelectedMakes([...new Set(savedMakes.filter((make) => typeof make === 'string' && make.trim().length > 0))]);
      setLoadError('');
    } catch (error) {
      setLoadError(error instanceof ApiError ? error.message : 'Impossible de charger vos marques enregistrées.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadProfile(); }, [loadProfile]);

  const allMakes = useMemo(() => {
    const standardMakes = new Set<string>(vehicleMakes);
    return [...vehicleMakes, ...selectedMakes.filter((make) => !standardMakes.has(make))];
  }, [selectedMakes]);

  const filteredMakes = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return query ? allMakes.filter((make) => make.toLocaleLowerCase().includes(query)) : allMakes;
  }, [allMakes, search]);

  const toggleMake = async (make: string) => {
    const alreadySelected = selectedMakes.includes(make);
    if (savingRef.current || (!alreadySelected && !vehicleMakes.includes(make as typeof vehicleMakes[number]))) return;

    const previousMakes = selectedMakes;
    const nextMakes = alreadySelected
      ? selectedMakes.filter((selected) => selected !== make)
      : [...selectedMakes, make];

    setSelectedMakes(nextMakes);
    savingRef.current = true;
    setSavingMake(make);
    try {
      const result = await api.patch<{ data: SellerProfileData }>('/seller/profile', { supportedMakes: nextMakes });
      const savedMakes = result.data.supportedMakes;
      if (Array.isArray(savedMakes)) setSelectedMakes(savedMakes);
    } catch (error) {
      setSelectedMakes(previousMakes);
      addToast('error', error instanceof ApiError ? error.message : "Impossible d’enregistrer cette marque. Réessayez.");
    } finally {
      savingRef.current = false;
      setSavingMake(null);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-16">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-accent">{"Couverture du vendeur"}</p>
          <h1 className="mt-1 text-2xl font-extrabold text-navy-900">{"Marques automobiles"}</h1>
          <p className="mt-1 max-w-2xl text-sm text-text-secondary">
            {"Sélectionnez les marques prises en charge par votre boutique. Vos choix sont enregistrés dans votre profil vendeur pour associer les demandes et les futures notifications."}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-white px-4 py-3 text-sm">
          <span className="font-bold text-navy-900">{selectedMakes.length}</span>
          <span className="ml-1 text-text-secondary">{"marques sélectionnées"}</span>
          {savingMake && <span className="ml-3 inline-flex items-center gap-1.5 text-xs text-text-secondary"><Loader2 size={13} className="animate-spin" />{"Enregistrement"}</span>}
        </div>
      </header>

      <section className="card overflow-hidden" aria-labelledby="supported-makes-heading">
        <div className="flex flex-col gap-4 border-b border-border p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="supported-makes-heading" className="text-base font-bold text-navy-900">{"Marques prises en charge"}</h2>
            <p className="mt-1 text-xs text-text-secondary">{"Cochez une marque pour l’ajouter à votre couverture. Les modifications sont enregistrées automatiquement."}</p>
          </div>
          <label className="relative block w-full sm:max-w-xs">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={"Rechercher une marque automobile"}
              aria-label={"Rechercher une marque automobile"}
              className="input-field pl-9"
            />
          </label>
        </div>

        {loading ? (
          <div className="flex min-h-48 items-center justify-center gap-2 text-sm text-text-secondary"><Loader2 size={18} className="animate-spin" />{"Chargement des marques enregistrées…"}</div>
        ) : loadError ? (
          <div className="flex min-h-48 flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-sm text-danger">{loadError}</p>
            <button type="button" className="btn-secondary text-xs" onClick={() => void loadProfile()}>{"Réessayer"}</button>
          </div>
        ) : filteredMakes.length === 0 ? (
          <p className="p-10 text-center text-sm text-text-secondary">{"Aucune marque ne correspond à «"}{search}”.</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 sm:p-5">
            {filteredMakes.map((make) => {
              const selected = selectedMakes.includes(make);
              return (
                <label
                  key={make}
                  className={`relative flex min-h-20 cursor-pointer items-center gap-3 rounded-xl border p-4 transition-colors ${selected ? 'border-accent bg-accent-light/40' : 'border-border bg-white hover:border-slate-400 hover:bg-surface-secondary/40'} ${savingMake ? 'cursor-wait opacity-70' : ''}`}
                >
                  <input
                    type="checkbox"
                    data-guest-action="inventory"
                    checked={selected}
                    disabled={savingMake !== null}
                    onChange={() => void toggleMake(make)}
                    className="sr-only"
                    aria-label={`${selected ? 'Remove' : 'Add'} ${make} ${selected ? 'from' : 'to'} marques prises en charge`}
                  />
                  <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${selected ? 'bg-accent text-white' : 'bg-surface-secondary text-text-secondary'}`}>
                    {selected ? <Check size={18} aria-hidden="true" /> : <Car size={18} aria-hidden="true" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-navy-900">{make}</span>
                    <span className="mt-0.5 block text-xs text-text-secondary">{selected ? "Ajouté à vos marques" : "Sélectionner pour ajouter"}</span>
                  </span>
                  <span className={`h-4 w-4 shrink-0 rounded border ${selected ? 'border-accent bg-accent' : 'border-slate-300 bg-white'}`} aria-hidden="true">
                    {selected && <Check size={14} className="text-white" />}
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

export default SellerInventory;
