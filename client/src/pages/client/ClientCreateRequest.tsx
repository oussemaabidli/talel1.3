import { catalogValue, frenchCatalogText } from '../../../../shared/frenchLabels.ts';
import { frenchLabel } from '../../../../shared/frenchLabels.ts';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useClientWorkspace as useStore } from '../../data/useClientWorkspace';
import { useWorkspaceGuest } from '../../../../packages/guest-exploration/src/WorkspaceGuest';
import { clientApiRoutes } from '../../api/client';
import { getClientSessionSnapshot, isClientSessionCurrent, markClientResourceChanged } from '../../utils/clientDataRuntime';
import { formatTndBudgetRange, normalizeTndAmount, validateRequestBudgetRange } from '../../../../shared/money.ts';
import type { Vehicle, PartCondition, DeliveryMethod } from '../../types';
import { parseOptionalVin, parseRequiredVin } from '../../utils/vehicleVin';
import { createRequestPhotoLifecycle } from '../../utils/requestPhotoLifecycle';
import { vehicleMakes } from '../../../../shared/vehicleMakes.ts';
import { CheckCircle2, ChevronLeft, Upload, Camera, X, FileText, Check } from 'lucide-react';

export const ClientCreateRequest: React.FC = () => {
  const guest = useWorkspaceGuest();
  const navigate = useNavigate();
  const { currentClient, requests, updateClient, addRequest, addToast } = useStore();

  const submissionKey = useRef(crypto.randomUUID());
  const photoLifecycleRef = useRef<ReturnType<typeof createRequestPhotoLifecycle> | null>(null);
  const photoLifecycle = photoLifecycleRef.current ?? (photoLifecycleRef.current = createRequestPhotoLifecycle((id) => clientApiRoutes.deleteRequestPhoto(id)));
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishedRequestId, setPublishedRequestId] = useState('');
  const [selectedSavedVehicleId, setSelectedSavedVehicleId] = useState('');
  const [isSavingVehicle, setIsSavingVehicle] = useState(false);
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);

  // Form State
  const [customVehicle, setCustomVehicle] = useState<Vehicle>({
    id: `v-custom-${Date.now()}`,
    brand: '',
    model: '',
    year: 0,
    engine: '',
    vin: '',
  });

  // Request details
  const [category, setCategory] = useState<string>('');
  const [partName, setPartName] = useState<string>('');
  const [referenceNumber, setReferenceNumber] = useState<string>('');
  const [referenceUnavailable, setReferenceUnavailable] = useState(false);
  const [quantity, setQuantity] = useState<number>(1);
  const [condition, setCondition] = useState<PartCondition>('new');

  // Reference photos and description
  const [description, setDescription] = useState<string>('');
  const [requestPhotos, setRequestPhotos] = useState<Array<{ id: string; kind: 'PART_PHOTO' | 'REGISTRATION_PHOTO'; originalName: string; previewUrl: string }>>([]);
  const [removingPhotoIds, setRemovingPhotoIds] = useState<string[]>([]);
  const [isUploadingPhotos, setIsUploadingPhotos] = useState(false);
  const [shareRegistrationPhoto, setShareRegistrationPhoto] = useState(false);

  // Budget and delivery
  const [maxBudget, setMaxBudget] = useState('');
  const deliveryMethod: DeliveryMethod = 'delivery';
  const [location, setLocation] = useState<string>(currentClient.city || '');
  const locationTouched = useRef(false);
  const [deliveryPhone, setDeliveryPhone] = useState(currentClient.phone || '');
  const deliveryPhoneTouched = useRef(false);
  const [governorate, setGovernorate] = useState('');
  const [governorates, setGovernorates] = useState<string[]>([]);
  const [governoratesLoading, setGovernoratesLoading] = useState(true);
  const [governoratesError, setGovernoratesError] = useState('');

  const loadGovernorates = useCallback(async () => {
    if (guest) { setGovernorates(['Tunis', 'Ariana', 'Sfax', 'Sousse']); setGovernoratesLoading(false); return; }
    setGovernoratesLoading(true);
    setGovernoratesError('');
    try {
      const names = await clientApiRoutes.governorates();
      setGovernorates(names.filter((name) => typeof name === 'string' && name.trim().length > 0));
      if (names.length === 0) setGovernoratesError("Aucun gouvernorat actif n’est disponible. Réessayez plus tard.");
    } catch (error) {
      setGovernorates([]);
      setGovernoratesError(error instanceof Error ? error.message : 'Impossible de charger les gouvernorats tunisiens.');
    } finally {
      setGovernoratesLoading(false);
    }
  }, [guest]);

  useEffect(() => { void loadGovernorates(); }, [loadGovernorates]);

  useEffect(() => {
    if (guest) return;
    let active = true;
    const session = getClientSessionSnapshot();
    void clientApiRoutes.getClientProfile().then((profile) => {
      if (!active || !isClientSessionCurrent(session)) return;
      updateClient({
        name: profile.name ?? currentClient.name,
        phone: profile.phone ?? currentClient.phone,
        city: profile.city ?? '',
        address: profile.address ?? '',
        savedVehicles: profile.vehicles ?? [],
      });
      if (!locationTouched.current) setLocation(profile.city ?? '');
      if (!deliveryPhoneTouched.current) setDeliveryPhone(profile.phone ?? currentClient.phone ?? '');
    }).catch(() => undefined);
    return () => { active = false; };
  }, [guest]);

  useEffect(() => {
    if (guest) {
      setCategories([{ id: 'example-1', name: 'Freinage' }, { id: 'example-2', name: 'Filtration' }, { id: 'example-3', name: 'Suspension' }]);
      return;
    }
    let active = true;
    clientApiRoutes.categories().then((items) => {
      if (active) setCategories(items.filter((item) => typeof item.name === 'string' && item.name.trim()).map(({ id, name }) => ({ id, name })));
    }).catch(() => { if (active) setCategories([]); });
    return () => { active = false; };
  }, [guest]);

  useEffect(() => {
    photoLifecycle.activate();
    return () => { void photoLifecycle.cleanup(); };
  }, [photoLifecycle]);

  const uploadPhotoFiles = async (files: File[], kind: 'PART_PHOTO' | 'REGISTRATION_PHOTO' = 'PART_PHOTO') => {
    if (!files.length) return;
    if (isUploadingPhotos) {
      addToast('error', "Attendez la fin du transfert de la photo en cours.");
      return;
    }
    if (kind === 'REGISTRATION_PHOTO' && (files.length > 1 || shareRegistrationPhoto === false || requestPhotos.some((photo) => photo.kind === 'REGISTRATION_PHOTO'))) {
      addToast('error', "Donnez d’abord votre accord et transférez une seule photo de la carte grise.");
      return;
    }
    if (files.length > 5 - requestPhotos.length) {
      addToast('error', "Une demande peut comporter jusqu’à cinq photos.");
      return;
    }
    setIsUploadingPhotos(true);
    try {
      for (const file of files) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
          addToast('error', `${file.name} : utilisez une photo JPEG, PNG ou WebP.`);
          continue;
        }
        if (file.size === 0 || file.size > 5 * 1024 * 1024) {
          addToast('error', `${file.name} : chaque photo doit faire moins de 5 Mo.`);
          continue;
        }
        const previewUrl = URL.createObjectURL(file);
        try {
          const dimensions = await new Promise<{ width: number; height: number }>((resolve, reject) => {
            const image = new Image();
            image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
            image.onerror = () => reject(new Error("Impossible d’ouvrir cette image. Choisissez un fichier photo valide."));
            image.src = previewUrl;
          });
          if (!dimensions.width || !dimensions.height || dimensions.width > 10000 || dimensions.height > 10000 || dimensions.width * dimensions.height > 40000000) {
            throw new Error("Les dimensions de cette photo ne sont pas prises en charge. Choisissez une image de 40 mégapixels maximum.");
          }
          const uploaded = await clientApiRoutes.uploadRequestPhoto(file, kind);
          if (!photoLifecycle.track(uploaded.id)) {
            URL.revokeObjectURL(previewUrl);
            continue;
          }
          setRequestPhotos((previous) => [...previous, { id: uploaded.id, kind: uploaded.kind, originalName: uploaded.originalName, previewUrl }]);
        } catch (error) {
          URL.revokeObjectURL(previewUrl);
          addToast('error', error instanceof Error ? `${file.name}: ${error.message}` : `${file.name} : échec du transfert de la photo.`);
        }
      }
    } finally {
      setIsUploadingPhotos(false);
    }
  };

  const handlePhotoSelection = (event: React.ChangeEvent<HTMLInputElement>, kind: 'PART_PHOTO' | 'REGISTRATION_PHOTO' = 'PART_PHOTO') => {
    const input = event.currentTarget;
    const files = Array.from(input.files ?? []);
    input.value = '';
    void uploadPhotoFiles(files, kind);
  };

  const handleRemovePhoto = async (photo: (typeof requestPhotos)[number]) => {
    setRemovingPhotoIds((previous) => [...previous, photo.id]);
    try {
      await clientApiRoutes.deleteRequestPhoto(photo.id);
      photoLifecycle.remove(photo.id);
      setRequestPhotos((previous) => previous.filter((item) => item.id !== photo.id));
      URL.revokeObjectURL(photo.previewUrl);
    } catch (error) {
      addToast('error', error instanceof Error ? error.message : "Impossible de supprimer la photo.");
    } finally { setRemovingPhotoIds((previous) => previous.filter((id) => id !== photo.id)); }
  };

  const saveVehicleToGarage = async () => {
    const vehicleName = `${customVehicle.brand.trim()} ${customVehicle.model.trim()}`.trim();
    const vin = (customVehicle.vin ?? '').trim().toUpperCase();
    if (!customVehicle.brand.trim() || !customVehicle.model.trim()) {
      addToast('error', "Saisissez la marque et le modèle avant d’enregistrer le véhicule dans votre garage.");
      return;
    }
    if (!validateVin()) return;
    const sameVehicleSpecs = currentClient.savedVehicles.filter((vehicle) => vehicle.brand.toLowerCase() === customVehicle.brand.trim().toLowerCase() && vehicle.model.toLowerCase() === customVehicle.model.trim().toLowerCase() && vehicle.year === customVehicle.year);
    const existing = sameVehicleSpecs.find((vehicle) => (vehicle.vin ?? '').toUpperCase() === vin);
    if (existing) {
      setSelectedSavedVehicleId(existing.id);
      setCustomVehicle({ ...existing });
      addToast('info', `${vehicleName} figure déjà dans votre garage.`);
      return;
    }
    const savedWithoutVin = sameVehicleSpecs.find((vehicle) => !vehicle.vin);
    const vehicle: Vehicle = savedWithoutVin
      ? { ...savedWithoutVin, vin: vin || undefined }
      : { ...customVehicle, id: `v-${Date.now()}`, vin: vin || undefined };
    const vehicles = [...currentClient.savedVehicles.filter((item) => item.id !== vehicle.id), vehicle];
    const session = getClientSessionSnapshot();
    setIsSavingVehicle(true);
    try {
      const saved = await clientApiRoutes.profile({ name: currentClient.name, phone: currentClient.phone, city: currentClient.city, address: currentClient.address, vehicles });
      if (!isClientSessionCurrent(session)) return;
      updateClient({ savedVehicles: saved.vehicles });
      const stored = saved.vehicles.find((item: Vehicle) => item.brand === vehicle.brand && item.model === vehicle.model && item.year === vehicle.year && (item.vin ?? '') === vin) ?? vehicle;
      setSelectedSavedVehicleId(stored.id);
      setCustomVehicle({ ...stored });
      addToast('success', `${vehicleName} ajouté à votre garage.`);
    } catch (error) {
      addToast('error', error instanceof Error ? error.message : "Impossible d’enregistrer le véhicule dans votre garage.");
    } finally {
      setIsSavingVehicle(false);
    }
  };

  const scrollToStep = (nextStep: 1 | 2 | 3) => {
    setStep(nextStep);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const validateVehicle = () => {
    if (!customVehicle.brand.trim() || !customVehicle.model.trim()) {
      addToast('error', "Choisissez ou saisissez la marque et le modèle du véhicule.");
      return false;
    }
    if (customVehicle.year && (!Number.isInteger(customVehicle.year) || customVehicle.year < 1900 || customVehicle.year > 2100)) {
      addToast('error', "Saisissez une année valide entre 1900 et 2100 ou laissez le champ vide.");
      return false;
    }
    return true;
  };

  const validateVin = () => {
    const parsedVin = parseRequiredVin(customVehicle.vin ?? '');
    if (!parsedVin.valid) {
      addToast('error', "Saisissez le VIN de 17 caractères. Les lettres I, O et Q ne sont pas utilisées.");
      return false;
    }
    setCustomVehicle((vehicle) => ({ ...vehicle, vin: parsedVin.value }));
    return true;
  };

  const validateRequestDetails = () => {
    if (!category.trim()) { addToast('error', "Sélectionnez une catégorie de pièce."); return false; }
    if (!partName.trim()) { addToast('error', "Indiquez précisément la pièce recherchée."); return false; }
    if (!referenceNumber.trim() && !referenceUnavailable) { addToast('error', "Saisissez une référence OEM ou cochez « Je ne l’ai pas »."); return false; }
    if (!location.trim()) { addToast('error', "Saisissez votre ville ou adresse de livraison."); return false; }
    const deliveryPhoneValue = deliveryPhone.trim();
    const deliveryPhoneDigits = deliveryPhoneValue.replace(/\D/g, '').length;
    if (!/^\+?[0-9()\s.-]+$/.test(deliveryPhoneValue) || deliveryPhoneDigits < 8 || deliveryPhoneDigits > 15) { addToast('error', "Saisissez un numéro de livraison valide de 8 à 15 chiffres."); return false; }
    if (!governorates.includes(governorate)) { addToast('error', governoratesError || "Sélectionnez un gouvernorat tunisien."); return false; }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) { addToast('error', "Saisissez une quantité entière entre 1 et 1 000."); return false; }
    const budgetValidation = validateRequestBudgetRange('', maxBudget.trim());
    if (!budgetValidation.valid) { addToast('error', budgetValidation.message); return false; }
    return true;
  };

  const continueToNextStep = () => {
    if (step === 1 && !validateVehicle()) return;
    if (step === 2 && !validateVin()) return;
    if (step < 3) scrollToStep((step + 1) as 2 | 3);
  };

  const handlePublish = async () => {
    if (!validateVehicle()) { scrollToStep(1); return; }
    if (!validateVin()) { scrollToStep(2); return; }
    if (!validateRequestDetails()) { scrollToStep(3); return; }
    const budgetValidation = validateRequestBudgetRange('', maxBudget.trim());
    if (!budgetValidation.valid) { addToast('error', budgetValidation.message); scrollToStep(3); return; }

    const finalVehicle = { ...customVehicle, vin: (customVehicle.vin ?? '').trim().toUpperCase() };
    setIsPublishing(true);
    const session = getClientSessionSnapshot();
    try {
      photoLifecycle.beginSubmission();
      const requestVin = finalVehicle.vin;
      const saved = await clientApiRoutes.createRequest({ partName: partName.trim(), category: catalogValue(category.trim()), oemReference: referenceUnavailable ? undefined : referenceNumber.trim(), referenceUnavailable, vehicleMake: finalVehicle.brand.trim(), vehicleModel: finalVehicle.model.trim(), vehicleEngine: finalVehicle.engine.trim() || undefined, vehicleYear: finalVehicle.year || undefined, vin: requestVin, registrationPhotoShared: requestPhotos.some((photo) => photo.kind === 'REGISTRATION_PHOTO') && shareRegistrationPhoto, governorate, location: location.trim(), deliveryPhone: deliveryPhone.trim(), photoIds: requestPhotos.map((photo) => photo.id), condition: condition.toUpperCase(), quantity, description: description.trim(), minBudget: budgetValidation.minBudget, maxBudget: budgetValidation.maxBudget, deliveryMethod }, submissionKey.current);
      photoLifecycle.markAttached(requestPhotos.map((photo) => photo.id));
      if (!isClientSessionCurrent(session)) return;
      addRequest({ id: saved.id, clientId: currentClient.id, clientName: currentClient.name, vehicle: { ...finalVehicle, brand: saved.vehicleMake, model: saved.vehicleModel, engine: saved.vehicleEngine ?? '', year: saved.vehicleYear ?? 0, vin: saved.vin ?? finalVehicle.vin }, vin: saved.vin ?? finalVehicle.vin, category: typeof saved.category === 'string' ? saved.category : saved.category?.name ?? category.trim(), partName: saved.partName, referenceNumber: saved.oemReference, referenceUnavailable: saved.referenceUnavailable, quantity: saved.quantity, condition: String(saved.condition).toLowerCase() as PartCondition, description: saved.description, images: (saved.images ?? []).map((image: { id: string }) => image.id), requestImages: (saved.images ?? []).map((image: { id: string; kind?: 'PART_PHOTO' | 'REGISTRATION_PHOTO'; originalName?: string }) => ({ id: image.id, kind: image.kind ?? 'PART_PHOTO', originalName: image.originalName ?? 'Request image' })), minBudget: normalizeTndAmount(saved.minBudget), maxBudget: normalizeTndAmount(saved.maxBudget), deliveryMethod: (saved.deliveryMethod ?? deliveryMethod) as DeliveryMethod, location: saved.location ?? '', deliveryPhone: saved.deliveryPhone ?? deliveryPhone.trim(), governorate: saved.governorate, status: String(saved.status).toLowerCase() as any, offersCount: saved._count?.offers ?? 0, createdAt: saved.createdAt, updatedAt: saved.updatedAt });
      markClientResourceChanged('requests');
      setPublishedRequestId(String(saved.id));
    } catch (e) { photoLifecycle.submissionFailed(); addToast('error', e instanceof Error ? e.message : "Impossible de publier la demande."); }
    finally { setIsPublishing(false); }
  };

  const possibleDuplicates = requests.filter((request) => {
    if (!['published', 'offers_received', 'offer_accepted'].includes(request.status)) return false;
    const samePart = request.partName.trim().toLocaleLowerCase() === partName.trim().toLocaleLowerCase();
    const sameVehicle = request.vehicle.brand.trim().toLocaleLowerCase() === customVehicle.brand.trim().toLocaleLowerCase()
      && request.vehicle.model.trim().toLocaleLowerCase() === customVehicle.model.trim().toLocaleLowerCase();
    return partName.trim().length > 1 && samePart && sameVehicle;
  }).slice(0, 3);

  if (publishedRequestId) {
    return (
      <section className="tds-request-success mx-auto my-8 max-w-2xl card p-6 text-center sm:p-10" aria-labelledby="request-success-title" aria-live="polite">
        <div className="tds-success-mark mx-auto mb-5 grid h-16 w-16 place-items-center rounded-full bg-green-50 text-green-800">
          <CheckCircle2 size={34} aria-hidden="true" />
        </div>
        <p className="tds-eyebrow">{"Demande envoyée"}</p>
        <h1 id="request-success-title" className="mt-2 text-3xl font-extrabold text-navy-900">{"Votre demande est en cours d’envoi"}</h1>
        <p className="mt-3 text-sm text-text-secondary">{"Talel a accepté votre demande. Suivez son statut et les réponses des vendeurs dans Mes demandes."}</p>
        <div className="tds-request-success__summary my-6 rounded-xl border border-border bg-surface-secondary p-4 text-left">
          <p className="text-xs font-semibold uppercase tracking-wide text-text-secondary">{"Référence de la demande"}</p>
          <p className="mt-1 text-lg font-bold text-text-primary">{publishedRequestId}</p>
          <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <div><span className="block text-xs text-text-secondary">{"Pièce"}</span><strong>{partName}</strong></div>
            <div><span className="block text-xs text-text-secondary">{"Véhicule"}</span><strong>{customVehicle.brand} {customVehicle.model}{customVehicle.year ? ` · ${customVehicle.year}` : ''}</strong></div>
            {customVehicle.vin && <div><span className="block text-xs text-text-secondary">VIN</span><strong className="font-mono">{customVehicle.vin}</strong></div>}
            <div><span className="block text-xs text-text-secondary">{"État"}</span><strong className="capitalize">{condition === 'either' ? "Neuf ou occasion" : condition}</strong></div>
            <div><span className="block text-xs text-text-secondary">{"Zone de livraison"}</span><strong>{location}, {governorate}</strong></div>
            <div><span className="block text-xs text-text-secondary">{"Limite du budget"}</span><strong>{formatTndBudgetRange(null, maxBudget.trim() || null)}</strong></div>
            <div><span className="block text-xs text-text-secondary">{"Téléphone de livraison"}</span><strong>{deliveryPhone}</strong></div>
          </div>
        </div>
        <div className="flex flex-col justify-center gap-3 sm:flex-row">
          <button type="button" className="btn-primary" onClick={() => navigate(`/client/requests/${encodeURIComponent(publishedRequestId)}`)}>{"Voir la demande"}</button>
          <button type="button" className="btn-secondary" onClick={() => navigate('/client/requests')}>{"Mes demandes"}</button>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-16">
      {/* Page Header */}
      <div className="tds-page-banner">
        <button
          onClick={() => navigate('/client/dashboard')}
          className="tds-page-banner__back text-xs font-semibold flex items-center gap-1 mb-2 transition-colors"
        >
          <ChevronLeft size={16} /> {"Retour au tableau de bord"}
        </button>
        <h1 className="text-2xl font-extrabold text-navy-900">{"Trouvez la pièce adaptée à votre véhicule."}</h1>
        <p className="text-sm text-text-secondary">
          {"Décrivez votre véhicule et la pièce recherchée. Nous transmettrons votre demande aux fournisseurs pour connaître les disponibilités et obtenir des devis."}
        </p>
      </div>

      <ol aria-label={"Étapes de la demande"} className="grid grid-cols-3 gap-2">
        {[{ id: 1, label: "Véhicule" }, { id: 2, label: 'VIN' }, { id: 3, label: "Pièce exacte" }].map((item) => (
          <li key={item.id}>
            <button type="button" onClick={() => item.id < step ? scrollToStep(item.id as 1 | 2 | 3) : undefined} aria-current={step === item.id ? 'step' : undefined} className={`w-full rounded-xl border px-3 py-3 text-left transition-colors ${step === item.id ? 'border-accent bg-blue-50 text-navy-900' : item.id < step ? 'border-green-200 bg-green-50 text-green-900' : 'border-border bg-white text-text-secondary'}`}>
              <span className="flex items-center gap-2 text-xs font-bold"><span className="grid h-6 w-6 place-items-center rounded-full border border-current">{item.id < step ? <Check size={13} /> : item.id}</span>{item.label}</span>
            </button>
          </li>
        ))}
      </ol>

      {/* Step Form Container */}
      <div className="tds-request-form space-y-5">
        {/* STEP 1: VEHICLE */}
        {step === 1 && (
          <div id="request-section-vehicle" className="space-y-6">
            <div>
              <p className="tds-eyebrow">{"Étape 1 sur 3"}</p>
              <h2 className="mt-1 text-lg font-bold text-navy-900">{"Sélectionnez votre véhicule"}</h2>
              <p className="text-xs text-text-secondary mt-1">{"Choisissez un véhicule du garage ou saisissez-en un nouveau. L’année et la motorisation aident les vendeurs à vérifier la compatibilité."}</p>
            </div>

            <div className="p-4 rounded-xl bg-surface-secondary border border-border space-y-4">
                {currentClient.savedVehicles.length > 0 && <div>
                  <label className="label" htmlFor="saved-request-vehicle">{"Utiliser un véhicule enregistré"}</label>
                  <select id="saved-request-vehicle" value={selectedSavedVehicleId} onChange={(event) => {
                    const selected = currentClient.savedVehicles.find((vehicle) => vehicle.id === event.target.value);
                    setSelectedSavedVehicleId(event.target.value);
                    setCustomVehicle(selected ? { ...selected, vin: '' } : { id: `v-custom-${Date.now()}`, brand: '', model: '', year: 0, engine: '', vin: '' });
                  }} className="select-field">
                    <option value="">{"Utiliser un nouveau véhicule"}</option>
                    {currentClient.savedVehicles.map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.brand} {vehicle.model}{vehicle.year ? ` · ${vehicle.year}` : ''}</option>)}
                  </select>
                  <p className="mt-1 text-xs text-text-secondary">{"Aucun véhicule enregistré n’est défini comme principal. Choisissez celui de cette demande."}</p>
                </div>}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="label" htmlFor="vehicle-make">{"Marque"} <span aria-hidden="true">*</span></label>
                    <input id="vehicle-make" type="text" autoComplete="off" maxLength={80} placeholder={"p. ex. Peugeot"} value={customVehicle.brand} onChange={(e) => { setSelectedSavedVehicleId(''); setCustomVehicle({ ...customVehicle, brand: e.target.value }); }} className="input-field" required aria-required="true" list="request-vehicle-brands" />
                    <datalist id="request-vehicle-brands">{vehicleMakes.map((brand) => <option key={brand} value={brand} />)}</datalist>
                  </div>
                  <div>
                    <label className="label" htmlFor="vehicle-model">{"Modèle"} <span aria-hidden="true">*</span></label>
                    <input id="vehicle-model" type="text" autoComplete="off" maxLength={80} placeholder="e.g. 308" value={customVehicle.model} onChange={(e) => { setSelectedSavedVehicleId(''); setCustomVehicle({ ...customVehicle, model: e.target.value }); }} className="input-field" required aria-required="true" />
                  </div>
                  <div>
                    <label className="label" htmlFor="vehicle-year">{"Année (facultative)"}</label>
                    <input id="vehicle-year" type="number" min="1900" max="2100" value={customVehicle.year || ''} onChange={(e) => setCustomVehicle({ ...customVehicle, year: Number(e.target.value) || 0 })} className="input-field" />
                  </div>
                  <div>
                    <label className="label" htmlFor="vehicle-engine">{"Motorisation / version (facultative)"}</label>
                    <input id="vehicle-engine" type="text" maxLength={80} placeholder={"p. ex. 2.0L BlueHDi"} value={customVehicle.engine} onChange={(e) => setCustomVehicle({ ...customVehicle, engine: e.target.value })} className="input-field" />
                  </div>
                </div>
            </div>
            <div className="flex justify-end"><button type="button" onClick={continueToNextStep} className="btn-primary px-6">{"Suivant : détails du véhicule →"}</button></div>
          </div>
        )}

        {step === 2 && <section id="request-section-vin" className="card space-y-6 p-5 sm:p-7">
          <div>
            <p className="tds-eyebrow">{"Étape 2 sur 3 ·"} {customVehicle.brand} {customVehicle.model}</p>
            <h2 className="mt-1 text-lg font-bold text-navy-900">{"Saisissez le numéro d’identification du véhicule"}</h2>
            <p className="mt-1 text-xs text-text-secondary">{"Saisissez le VIN pour permettre aux vendeurs de vérifier la compatibilité de la pièce."}</p>
          </div>
          <div className="max-w-xl">
            <label className="label" htmlFor="request-vin">{"Numéro d’identification du véhicule (VIN)"} <span aria-hidden="true">*</span></label>
            <div className="relative mt-1">
              <input id="request-vin" type="text" required autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={17} value={customVehicle.vin ?? ''} onChange={(event) => setCustomVehicle({ ...customVehicle, vin: event.target.value.toUpperCase() })} className="input-field font-mono uppercase tracking-wider" placeholder={"Saisissez le VIN de 17 caractères"} aria-describedby="request-vin-help" />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-text-tertiary">{(customVehicle.vin ?? '').length}/17</span>
            </div>
            <p id="request-vin-help" className="mt-2 text-xs text-text-secondary">{"Saisissez les 17 caractères de la carte grise. Les lettres I, O et Q ne sont pas utilisées dans les VIN."}</p>
          </div>

          <div className="rounded-xl border border-border bg-surface-secondary p-4">
            <div className="flex items-start gap-3">
              <FileText size={18} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-navy-900">{"Photo de la carte grise (facultative)"}</p>
                <p className="mt-1 text-xs leading-5 text-text-secondary">{"Les vendeurs qui répondent à votre demande peuvent voir cette image pour vérifier la compatibilité. Évitez d’y inclure des documents personnels sans rapport."}</p>
                <label className="mt-3 flex items-start gap-2 text-xs leading-5 text-text-primary">
                  <input type="checkbox" checked={shareRegistrationPhoto} disabled={isUploadingPhotos || requestPhotos.some((photo) => photo.kind === 'REGISTRATION_PHOTO' && removingPhotoIds.includes(photo.id))} onChange={(event) => {
                    const checked = event.target.checked;
                    setShareRegistrationPhoto(checked);
                    if (!checked) requestPhotos.filter((photo) => photo.kind === 'REGISTRATION_PHOTO').forEach((photo) => void handleRemovePhoto(photo));
                  }} className="mt-1" />
                  <span>{"J’accepte de partager la photo de la carte grise avec les vendeurs vérifiés qui répondent à cette demande."}</span>
                </label>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <label className={`btn-secondary cursor-pointer text-xs ${!shareRegistrationPhoto || isUploadingPhotos || requestPhotos.some((photo) => photo.kind === 'REGISTRATION_PHOTO') ? 'pointer-events-none opacity-50' : ''}`}>
                    <Camera size={14} /> {"Ajouter une photo de la carte grise"}
                    <input data-guest-action="request" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={!shareRegistrationPhoto || isUploadingPhotos || requestPhotos.some((photo) => photo.kind === 'REGISTRATION_PHOTO')} onChange={(event) => handlePhotoSelection(event, 'REGISTRATION_PHOTO')} className="sr-only" />
                  </label>
                  {requestPhotos.filter((photo) => photo.kind === 'REGISTRATION_PHOTO').map((photo) => <div key={photo.id} className="flex items-center gap-2 rounded-lg border border-border bg-white px-3 py-2 text-xs"><CheckCircle2 size={14} className="text-green-700" /><span className="max-w-48 truncate">{photo.originalName}</span><button type="button" disabled={removingPhotoIds.includes(photo.id)} onClick={() => void handleRemovePhoto(photo)} aria-label={"Retirer la photo de la carte grise"} className="text-red-700 disabled:opacity-50"><X size={14} /></button></div>)}
                </div>
              </div>
            </div>
          </div>
          <div className="flex flex-col-reverse gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
            <button type="button" onClick={() => scrollToStep(1)} className="btn-secondary px-5">{"← Retour au véhicule"}</button>
            <div className="flex flex-col gap-2 sm:flex-row">
              <button type="button" data-guest-action="request" onClick={() => void saveVehicleToGarage()} disabled={isSavingVehicle || !customVehicle.brand.trim() || !customVehicle.model.trim()} className="btn-secondary">{isSavingVehicle ? "Enregistrement du véhicule…" : "Enregistrer le véhicule dans le garage"}</button>
              <button type="button" onClick={continueToNextStep} className="btn-primary px-6">{"Suivant : préciser la pièce →"}</button>
            </div>
          </div>
        </section>}

        {/* STEP 3: SPARE PART */}
        {step === 3 && (
          <div id="request-section-part" className="space-y-6">
            <div>
              <p className="tds-eyebrow">{"Étape 3 sur 3"}</p>
              <h2 className="mt-1 text-lg font-bold text-navy-900">{"De quelle pièce avez-vous besoin ?"}</h2>
              <p className="text-xs text-text-secondary mt-1">{"Choisissez une catégorie et décrivez précisément la pièce pour recevoir des devis adaptés."}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="label" htmlFor="part-category">{"Catégorie *"}</label>
                <input
                  id="part-category"
                  type="text"
                  maxLength={80}
                  placeholder={"p. ex. Freinage, Moteur, Électricité"}
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="input-field"
                  required
                  autoComplete="off"
                  list="request-category-options"
                />
                <datalist id="request-category-options">{categories.map((item) => <option key={item.id} value={frenchCatalogText(item.name)} />)}</datalist>
              </div>

              <div>
              <label className="label" htmlFor="request-part-name">{"Nom de la pièce *"}</label>
                <input
                id="request-part-name"
                  type="text"
                  placeholder={"p. ex. Plaquettes avant, alternateur, filtre à huile"}
                  value={partName}
                  onChange={(e) => setPartName(e.target.value)}
                  className="input-field"
                  required
                />
              </div>

              <div>
                <label className="label" htmlFor="part-reference">{"OEM / numéro de référence"}</label>
                <input
                  id="part-reference"
                  type="text"
                  placeholder={"p. ex. 04465-06200, FL-500S"}
                  value={referenceNumber}
                  onChange={(e) => { setReferenceNumber(e.target.value); if (e.target.value) setReferenceUnavailable(false); }}
                  className="input-field"
                  maxLength={100}
                  required={!referenceUnavailable}
                  disabled={referenceUnavailable}
                />
                <label className="mt-2 inline-flex items-center gap-2 text-xs text-text-secondary"><input type="checkbox" checked={referenceUnavailable} onChange={(e) => { setReferenceUnavailable(e.target.checked); if (e.target.checked) setReferenceNumber(''); }} />{"Je n’ai pas le numéro de référence"}</label>
              </div>

              <div>
                <label className="label" htmlFor="request-quantity">{"Quantité"}</label>
                <input
                  id="request-quantity"
                  type="number"
                  min="1"
                  max="100"
                  value={quantity}
                  onChange={(e) => setQuantity(parseInt(e.target.value) || 1)}
                  className="input-field"
                />
              </div>
            </div>

          </div>
        )}

        {/* STEP 3: DETAILS & IMAGES */}
        {step === 3 && (
          <div id="request-section-condition" className="space-y-6">
            <div>
              <h2 className="text-lg font-bold text-navy-900">{"État et photo de référence"}</h2>
              <p className="text-xs text-text-secondary mt-1">{"Indiquez des caractéristiques précises et ajoutez des photos de la pièce endommagée ou de l’étiquette du véhicule."}</p>
            </div>

            <div>
              <label className="label">{"Description / symptômes"}</label>
              <textarea
                rows={4}
                placeholder={"Décrivez le problème, la compatibilité recherchée ou la pièce souhaitée…"}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="input-field resize-none"
              />
            </div>

            <div>
              <label className="label">{"Images de référence"}</label>
              <div
                className="border-2 border-dashed border-border rounded-xl p-6 text-center hover:bg-slate-50 transition-colors"
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => { event.preventDefault(); void uploadPhotoFiles(Array.from(event.dataTransfer.files)); }}
              >
                <Upload size={28} className="mx-auto text-text-tertiary mb-2" />
                <p className="text-xs font-semibold text-navy-900">{"Ajouter une photo de l’ancienne pièce ou de sa référence OEM"}</p>
                <p className="text-[11px] text-text-secondary mt-1">{"JPEG, PNG ou WebP · 5 Mo maximum par photo · 5 photos au total, carte grise comprise"}</p>
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  <label className="btn-secondary cursor-pointer text-xs">
                    <Upload size={14} /> {"Choisir les photos"}
                    <input data-guest-action="request" type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={isUploadingPhotos || requestPhotos.length >= 5} onChange={(event) => handlePhotoSelection(event, 'PART_PHOTO')} className="sr-only" />
                  </label>
                  <label className="btn-secondary cursor-pointer text-xs">
                    <Camera size={14} /> {"Prendre une photo"}
                    <input data-guest-action="request" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={isUploadingPhotos || requestPhotos.length >= 5} onChange={(event) => handlePhotoSelection(event, 'PART_PHOTO')} className="sr-only" />
                  </label>
                </div>
                {isUploadingPhotos && <p role="status" className="mt-3 text-xs text-accent">{"Vérification et transfert sécurisé de la photo…"}</p>}
                {requestPhotos.filter((photo) => photo.kind === 'PART_PHOTO').length > 0 && <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {requestPhotos.filter((photo) => photo.kind === 'PART_PHOTO').map((photo) => <div key={photo.id} className="relative overflow-hidden rounded-lg border border-border bg-white">
                    <img src={photo.previewUrl} alt={`Aperçu : ${photo.originalName}`} className="h-32 w-full object-cover" />
                    <p className="truncate px-2 py-1 text-[11px] text-text-secondary">{photo.originalName}</p>
                    <button type="button" disabled={removingPhotoIds.includes(photo.id)} onClick={() => void handleRemovePhoto(photo)} aria-label={`Retirer ${photo.originalName}`} className="absolute right-2 top-2 rounded-full bg-white p-1 text-red-700 shadow hover:bg-red-50 disabled:opacity-50"><X size={14} /></button>
                  </div>)}
                </div>}
              </div>
            </div>

            <fieldset className="space-y-2">
              <legend className="label">{"État accepté"}</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {[{ id: 'new', label: "Neuf uniquement" }, { id: 'used', label: "Occasion" }, { id: 'either', label: "Indifférent (neuf ou occasion)" }].map((cond) => (
                  <label key={cond.id} htmlFor={`request-condition-${cond.id}`} className={`tds-condition-choice ${condition === cond.id ? 'tds-condition-choice--selected' : ''}`}>
                    <input id={`request-condition-${cond.id}`} type="radio" name="request-condition" value={cond.id} checked={condition === cond.id} onChange={() => setCondition(cond.id as PartCondition)} />
                    <span>{cond.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>

          </div>
        )}

        {/* STEP 3: BUDGET & DELIVERY */}
        {step === 3 && (
          <div id="request-section-budget" className="space-y-6">
            <div>
              <h2 className="text-lg font-bold text-navy-900">{"Budget et adresse de livraison"}</h2>
              <p className="text-xs text-text-secondary mt-1">{"Le budget maximal est facultatif. Les demandes sont livrées à votre adresse."}</p>
            </div>

            <div className="max-w-md">
              <label className="label" htmlFor="request-max-budget">{"Budget maximal (TND, facultatif)"}</label>
                <input
                  id="request-max-budget"
                  type="text"
                  inputMode="decimal"
                  maxLength={22}
                  value={maxBudget}
                  onChange={(e) => setMaxBudget(e.target.value)}
                  className="input-field"
                  placeholder={"Laissez vide si vous n’avez pas de limite de budget"}
                />
            </div>

            <div className="rounded-xl border border-border bg-surface-secondary p-4">
              <p className="text-sm font-semibold text-text-primary">{"Livraison à domicile"}</p>
              <p className="mt-1 text-xs text-text-secondary">{"Livraison dans la ville et le gouvernorat indiqués ci-dessous."}</p>
            </div>

            <div>
              <label className="label" htmlFor="request-governorate">{"Gouvernorat"} <span aria-hidden="true">*</span></label>
              <select id="request-governorate" value={governorate} onChange={(e) => setGovernorate(e.target.value)} className="input-field" required aria-required="true" disabled={governoratesLoading || governorates.length === 0}>
                <option value="">{governoratesLoading ? "Chargement des gouvernorats…" : "Sélectionnez un gouvernorat"}</option>
                {governorates.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
              {governoratesError && <div role="alert" className="mt-2 flex items-center gap-2 text-xs text-red-700">
                <span>{governoratesError}</span>
                <button type="button" className="font-semibold underline" onClick={() => void loadGovernorates()}>{"Réessayer"}</button>
              </div>}
            </div>
            <div>
              <label className="label" htmlFor="request-location">{"Ville ou zone de livraison"} <span aria-hidden="true">*</span></label>
              <input
                id="request-location"
                type="text"
                placeholder={"Saisissez votre ville ou quartier"}
                value={location}
                onChange={(e) => { locationTouched.current = true; setLocation(e.target.value); }}
                className="input-field"
                required
              />
              <p className="mt-1 text-xs text-text-secondary">{"Les vendeurs voient votre gouvernorat et le mode de livraison. Votre adresse exacte reste privée."}</p>
            </div>
            <div>
              <label className="label" htmlFor="request-delivery-phone">{"Numéro de téléphone de livraison"} <span aria-hidden="true">*</span></label>
              <input
                id="request-delivery-phone"
                type="tel"
                autoComplete="tel"
                inputMode="tel"
                maxLength={20}
                placeholder="e.g. +216 20 123 456"
                value={deliveryPhone}
                onChange={(event) => { deliveryPhoneTouched.current = true; setDeliveryPhone(event.target.value); }}
                className="input-field"
                required
                aria-describedby="request-delivery-phone-help"
              />
              <p id="request-delivery-phone-help" className="mt-1 text-xs text-text-secondary">{"Prérempli à partir de votre profil. Vous pouvez modifier ces informations pour cette livraison. Seul le vendeur choisi les recevra après acceptation de son offre."}</p>
            </div>
          </div>
        )}

        {step === 3 && possibleDuplicates.length > 0 && <div className="rounded-xl border border-amber-300 bg-amber-50 p-4" role="status" aria-live="polite">
          <p className="text-sm font-bold text-amber-950">{"Cette demande ouverte pourrait correspondre"}</p>
          <p className="mt-1 text-xs text-amber-900">{"Vérifiez ces demandes avant de publier. Vous pouvez continuer si votre besoin est différent."}</p>
          <ul className="mt-3 space-y-2">
            {possibleDuplicates.map((request) => <li key={request.id}>
              <Link to={`/client/requests/${encodeURIComponent(request.id)}`} className="text-xs font-semibold text-amber-950 underline underline-offset-2">{request.partName} · {request.id} · {frenchLabel(request.status)}</Link>
            </li>)}
          </ul>
        </div>}

        {step === 3 && <div className="flex flex-col gap-4 border-t border-border pt-6 sm:flex-row sm:items-center sm:justify-between">
          <button type="button" onClick={() => scrollToStep(2)} className="btn-secondary px-5">{"← Retour aux détails du véhicule"}</button>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <p className="max-w-lg text-xs leading-relaxed text-text-secondary">{"Les offres et les détails des commandes restent dans votre compte Talel. Le traitement des paiements n’est pas connecté."}</p>
    <button type="button" data-guest-action={guest ? 'request' : undefined} onClick={() => void handlePublish()} disabled={isUploadingPhotos || removingPhotoIds.length > 0 || isPublishing || governoratesLoading} className="btn-primary shrink-0 px-6">
              {isPublishing ? "Envoi de la demande…" : "Demander disponibilité et devis"}
            </button>
          </div>
        </div>}
      </div>
    </div>
  );
};

export default ClientCreateRequest;

