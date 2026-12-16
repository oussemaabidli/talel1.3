import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useStore } from '../../store/useStore';
import { clientApiRoutes } from '../../api/client';
import { getClientSessionSnapshot, isClientSessionCurrent, markClientResourceChanged } from '../../utils/clientDataRuntime';
import { formatTndBudgetRange, normalizeTndAmount, validateRequestBudgetRange } from '../../../../shared/money.ts';
import type { Vehicle, PartCondition, DeliveryMethod } from '../../types';
import { parseOptionalVin, parseRequiredVin } from '../../utils/vehicleVin';
import { createRequestPhotoLifecycle } from '../../utils/requestPhotoLifecycle';
import { CheckCircle2, ChevronLeft, Upload, Camera, X, FileText, Check } from 'lucide-react';

export const ClientCreateRequest: React.FC = () => {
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
    setGovernoratesLoading(true);
    setGovernoratesError('');
    try {
      const names = await clientApiRoutes.governorates();
      setGovernorates(names.filter((name) => typeof name === 'string' && name.trim().length > 0));
      if (names.length === 0) setGovernoratesError('No active governorates are available. Try again later.');
    } catch (error) {
      setGovernorates([]);
      setGovernoratesError(error instanceof Error ? error.message : 'Could not load Tunisian governorates.');
    } finally {
      setGovernoratesLoading(false);
    }
  }, []);

  useEffect(() => { void loadGovernorates(); }, [loadGovernorates]);

  useEffect(() => {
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
  }, []);

  useEffect(() => {
    let active = true;
    clientApiRoutes.categories().then((items) => {
      if (active) setCategories(items.filter((item) => typeof item.name === 'string' && item.name.trim()).map(({ id, name }) => ({ id, name })));
    }).catch(() => { if (active) setCategories([]); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    photoLifecycle.activate();
    return () => { void photoLifecycle.cleanup(); };
  }, [photoLifecycle]);

  const uploadPhotoFiles = async (files: File[], kind: 'PART_PHOTO' | 'REGISTRATION_PHOTO' = 'PART_PHOTO') => {
    if (!files.length) return;
    if (isUploadingPhotos) {
      addToast('error', 'Wait for the current photo upload to finish.');
      return;
    }
    if (kind === 'REGISTRATION_PHOTO' && (files.length > 1 || shareRegistrationPhoto === false || requestPhotos.some((photo) => photo.kind === 'REGISTRATION_PHOTO'))) {
      addToast('error', 'Choose consent first and upload only one Carte Grise photo.');
      return;
    }
    if (files.length > 5 - requestPhotos.length) {
      addToast('error', 'A request can include up to five photos.');
      return;
    }
    setIsUploadingPhotos(true);
    try {
      for (const file of files) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
          addToast('error', `${file.name}: use a JPEG, PNG, or WebP photo.`);
          continue;
        }
        if (file.size === 0 || file.size > 5 * 1024 * 1024) {
          addToast('error', `${file.name}: each photo must be smaller than 5 MB.`);
          continue;
        }
        const previewUrl = URL.createObjectURL(file);
        try {
          const dimensions = await new Promise<{ width: number; height: number }>((resolve, reject) => {
            const image = new Image();
            image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
            image.onerror = () => reject(new Error('This image could not be opened. Choose a valid photo file.'));
            image.src = previewUrl;
          });
          if (!dimensions.width || !dimensions.height || dimensions.width > 10000 || dimensions.height > 10000 || dimensions.width * dimensions.height > 40000000) {
            throw new Error('This photo has unsupported dimensions. Choose an image up to 40 megapixels.');
          }
          const uploaded = await clientApiRoutes.uploadRequestPhoto(file, kind);
          if (!photoLifecycle.track(uploaded.id)) {
            URL.revokeObjectURL(previewUrl);
            continue;
          }
          setRequestPhotos((previous) => [...previous, { id: uploaded.id, kind: uploaded.kind, originalName: uploaded.originalName, previewUrl }]);
        } catch (error) {
          URL.revokeObjectURL(previewUrl);
          addToast('error', error instanceof Error ? `${file.name}: ${error.message}` : `${file.name}: photo upload failed.`);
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
      addToast('error', error instanceof Error ? error.message : 'Photo could not be removed.');
    } finally { setRemovingPhotoIds((previous) => previous.filter((id) => id !== photo.id)); }
  };

  const saveVehicleToGarage = async () => {
    const vehicleName = `${customVehicle.brand.trim()} ${customVehicle.model.trim()}`.trim();
    const vin = (customVehicle.vin ?? '').trim().toUpperCase();
    if (!customVehicle.brand.trim() || !customVehicle.model.trim()) {
      addToast('error', 'Enter the vehicle make and model before saving it to your garage.');
      return;
    }
    if (!validateVin()) return;
    const sameVehicleSpecs = currentClient.savedVehicles.filter((vehicle) => vehicle.brand.toLowerCase() === customVehicle.brand.trim().toLowerCase() && vehicle.model.toLowerCase() === customVehicle.model.trim().toLowerCase() && vehicle.year === customVehicle.year);
    const existing = sameVehicleSpecs.find((vehicle) => (vehicle.vin ?? '').toUpperCase() === vin);
    if (existing) {
      setSelectedSavedVehicleId(existing.id);
      setCustomVehicle({ ...existing });
      addToast('info', `${vehicleName} is already in your garage.`);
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
      addToast('success', `${vehicleName} added to your garage.`);
    } catch (error) {
      addToast('error', error instanceof Error ? error.message : 'Vehicle could not be saved to your garage.');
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
      addToast('error', 'Choose or enter the vehicle make and model.');
      return false;
    }
    if (customVehicle.year && (!Number.isInteger(customVehicle.year) || customVehicle.year < 1900 || customVehicle.year > 2100)) {
      addToast('error', 'Enter a valid vehicle year between 1900 and 2100, or leave it blank.');
      return false;
    }
    return true;
  };

  const validateVin = () => {
    const parsedVin = parseRequiredVin(customVehicle.vin ?? '');
    if (!parsedVin.valid) {
      addToast('error', 'Enter the 17-character VIN manually. Letters I, O, and Q are not used.');
      return false;
    }
    setCustomVehicle((vehicle) => ({ ...vehicle, vin: parsedVin.value }));
    return true;
  };

  const validateRequestDetails = () => {
    if (!category.trim()) { addToast('error', 'Select a part category.'); return false; }
    if (!partName.trim()) { addToast('error', 'Enter the exact part you need.'); return false; }
    if (!referenceNumber.trim() && !referenceUnavailable) { addToast('error', 'Enter an OEM reference or choose “I don’t have it.”'); return false; }
    if (!location.trim()) { addToast('error', 'Enter your delivery city or address.'); return false; }
    const deliveryPhoneValue = deliveryPhone.trim();
    const deliveryPhoneDigits = deliveryPhoneValue.replace(/\D/g, '').length;
    if (!/^\+?[0-9()\s.-]+$/.test(deliveryPhoneValue) || deliveryPhoneDigits < 8 || deliveryPhoneDigits > 15) { addToast('error', 'Enter a valid delivery phone number with 8 to 15 digits.'); return false; }
    if (!governorates.includes(governorate)) { addToast('error', governoratesError || 'Select a Tunisian governorate.'); return false; }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) { addToast('error', 'Enter a whole-number quantity between 1 and 1,000.'); return false; }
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
      const saved = await clientApiRoutes.createRequest({ partName: partName.trim(), category: category.trim(), oemReference: referenceUnavailable ? undefined : referenceNumber.trim(), referenceUnavailable, vehicleMake: finalVehicle.brand.trim(), vehicleModel: finalVehicle.model.trim(), vehicleEngine: finalVehicle.engine.trim() || undefined, vehicleYear: finalVehicle.year || undefined, vin: requestVin, registrationPhotoShared: requestPhotos.some((photo) => photo.kind === 'REGISTRATION_PHOTO') && shareRegistrationPhoto, governorate, location: location.trim(), deliveryPhone: deliveryPhone.trim(), photoIds: requestPhotos.map((photo) => photo.id), condition: condition.toUpperCase(), quantity, description: description.trim(), minBudget: budgetValidation.minBudget, maxBudget: budgetValidation.maxBudget, deliveryMethod }, submissionKey.current);
      photoLifecycle.markAttached(requestPhotos.map((photo) => photo.id));
      if (!isClientSessionCurrent(session)) return;
      addRequest({ id: saved.id, clientId: currentClient.id, clientName: currentClient.name, vehicle: { ...finalVehicle, brand: saved.vehicleMake, model: saved.vehicleModel, engine: saved.vehicleEngine ?? '', year: saved.vehicleYear ?? 0, vin: saved.vin ?? finalVehicle.vin }, vin: saved.vin ?? finalVehicle.vin, category: typeof saved.category === 'string' ? saved.category : saved.category?.name ?? category.trim(), partName: saved.partName, referenceNumber: saved.oemReference, referenceUnavailable: saved.referenceUnavailable, quantity: saved.quantity, condition: String(saved.condition).toLowerCase() as PartCondition, description: saved.description, images: (saved.images ?? []).map((image: { id: string }) => image.id), requestImages: (saved.images ?? []).map((image: { id: string; kind?: 'PART_PHOTO' | 'REGISTRATION_PHOTO'; originalName?: string }) => ({ id: image.id, kind: image.kind ?? 'PART_PHOTO', originalName: image.originalName ?? 'Request image' })), minBudget: normalizeTndAmount(saved.minBudget), maxBudget: normalizeTndAmount(saved.maxBudget), deliveryMethod: (saved.deliveryMethod ?? deliveryMethod) as DeliveryMethod, location: saved.location ?? '', deliveryPhone: saved.deliveryPhone ?? deliveryPhone.trim(), governorate: saved.governorate, status: String(saved.status).toLowerCase() as any, offersCount: saved._count?.offers ?? 0, createdAt: saved.createdAt, updatedAt: saved.updatedAt });
      markClientResourceChanged('requests');
      setPublishedRequestId(String(saved.id));
    } catch (e) { photoLifecycle.submissionFailed(); addToast('error', e instanceof Error ? e.message : 'Request could not be published.'); }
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
        <p className="tds-eyebrow">Request submitted</p>
        <h1 id="request-success-title" className="mt-2 text-3xl font-extrabold text-navy-900">Your request is on its way</h1>
        <p className="mt-3 text-sm text-text-secondary">Talel accepted your request. Follow its status and seller responses in My Requests.</p>
        <div className="tds-request-success__summary my-6 rounded-xl border border-border bg-surface-secondary p-4 text-left">
          <p className="text-xs font-semibold uppercase tracking-wide text-text-secondary">Request reference</p>
          <p className="mt-1 text-lg font-bold text-text-primary">{publishedRequestId}</p>
          <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <div><span className="block text-xs text-text-secondary">Part</span><strong>{partName}</strong></div>
            <div><span className="block text-xs text-text-secondary">Vehicle</span><strong>{customVehicle.brand} {customVehicle.model}{customVehicle.year ? ` · ${customVehicle.year}` : ''}</strong></div>
            {customVehicle.vin && <div><span className="block text-xs text-text-secondary">VIN</span><strong className="font-mono">{customVehicle.vin}</strong></div>}
            <div><span className="block text-xs text-text-secondary">Condition</span><strong className="capitalize">{condition === 'either' ? 'New or used' : condition}</strong></div>
            <div><span className="block text-xs text-text-secondary">Delivery area</span><strong>{location}, {governorate}</strong></div>
            <div><span className="block text-xs text-text-secondary">Budget limit</span><strong>{formatTndBudgetRange(null, maxBudget.trim() || null)}</strong></div>
            <div><span className="block text-xs text-text-secondary">Delivery phone</span><strong>{deliveryPhone}</strong></div>
          </div>
        </div>
        <div className="flex flex-col justify-center gap-3 sm:flex-row">
          <button type="button" className="btn-primary" onClick={() => navigate(`/client/requests/${encodeURIComponent(publishedRequestId)}`)}>View request</button>
          <button type="button" className="btn-secondary" onClick={() => navigate('/client/requests')}>My requests</button>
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
          <ChevronLeft size={16} /> Back to Dashboard
        </button>
        <h1 className="text-2xl font-extrabold text-navy-900">Find the exact part for your vehicle.</h1>
        <p className="text-sm text-text-secondary">
          Tell us about your car and the part you need. We’ll route your request to suppliers for availability and quotes.
        </p>
      </div>

      <ol aria-label="Request steps" className="grid grid-cols-3 gap-2">
        {[{ id: 1, label: 'Vehicle' }, { id: 2, label: 'VIN' }, { id: 3, label: 'Exact part' }].map((item) => (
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
              <p className="tds-eyebrow">Step 1 of 3</p>
              <h2 className="mt-1 text-lg font-bold text-navy-900">Select your vehicle</h2>
              <p className="text-xs text-text-secondary mt-1">Choose a vehicle from your garage or enter a new one. Year and engine help suppliers confirm fitment.</p>
            </div>

            <div className="p-4 rounded-xl bg-surface-secondary border border-border space-y-4">
                {currentClient.savedVehicles.length > 0 && <div>
                  <label className="label" htmlFor="saved-request-vehicle">Use a saved vehicle</label>
                  <select id="saved-request-vehicle" value={selectedSavedVehicleId} onChange={(event) => {
                    const selected = currentClient.savedVehicles.find((vehicle) => vehicle.id === event.target.value);
                    setSelectedSavedVehicleId(event.target.value);
                    setCustomVehicle(selected ? { ...selected, vin: '' } : { id: `v-custom-${Date.now()}`, brand: '', model: '', year: 0, engine: '', vin: '' });
                  }} className="select-field">
                    <option value="">Use a new vehicle</option>
                    {currentClient.savedVehicles.map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.brand} {vehicle.model}{vehicle.year ? ` · ${vehicle.year}` : ''}</option>)}
                  </select>
                  <p className="mt-1 text-xs text-text-secondary">Your saved vehicles are not marked as primary. Choose the one you want for this request.</p>
                </div>}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="label" htmlFor="vehicle-make">Make <span aria-hidden="true">*</span></label>
                    <input id="vehicle-make" type="text" autoComplete="off" maxLength={80} placeholder="e.g. Peugeot" value={customVehicle.brand} onChange={(e) => { setSelectedSavedVehicleId(''); setCustomVehicle({ ...customVehicle, brand: e.target.value }); }} className="input-field" required aria-required="true" list="request-vehicle-brands" />
                    <datalist id="request-vehicle-brands">{['Peugeot', 'Renault', 'Volkswagen', 'BMW', 'Mercedes-Benz', 'Citroën', 'Toyota', 'Hyundai', 'Kia', 'Dacia', 'Ford', 'Fiat', 'Opel', 'Nissan', 'Audi'].map((brand) => <option key={brand} value={brand} />)}</datalist>
                  </div>
                  <div>
                    <label className="label" htmlFor="vehicle-model">Model <span aria-hidden="true">*</span></label>
                    <input id="vehicle-model" type="text" autoComplete="off" maxLength={80} placeholder="e.g. 308" value={customVehicle.model} onChange={(e) => { setSelectedSavedVehicleId(''); setCustomVehicle({ ...customVehicle, model: e.target.value }); }} className="input-field" required aria-required="true" />
                  </div>
                  <div>
                    <label className="label" htmlFor="vehicle-year">Year (optional)</label>
                    <input id="vehicle-year" type="number" min="1900" max="2100" value={customVehicle.year || ''} onChange={(e) => setCustomVehicle({ ...customVehicle, year: Number(e.target.value) || 0 })} className="input-field" />
                  </div>
                  <div>
                    <label className="label" htmlFor="vehicle-engine">Engine / Version (optional)</label>
                    <input id="vehicle-engine" type="text" maxLength={80} placeholder="e.g. 2.0L BlueHDi" value={customVehicle.engine} onChange={(e) => setCustomVehicle({ ...customVehicle, engine: e.target.value })} className="input-field" />
                  </div>
                </div>
            </div>
            <div className="flex justify-end"><button type="button" onClick={continueToNextStep} className="btn-primary px-6">Next: Vehicle details →</button></div>
          </div>
        )}

        {step === 2 && <section id="request-section-vin" className="card space-y-6 p-5 sm:p-7">
          <div>
            <p className="tds-eyebrow">Step 2 of 3 · {customVehicle.brand} {customVehicle.model}</p>
            <h2 className="mt-1 text-lg font-bold text-navy-900">Enter the vehicle identification number</h2>
            <p className="mt-1 text-xs text-text-secondary">Enter the VIN manually so suppliers can check that the part fits your vehicle.</p>
          </div>
          <div className="max-w-xl">
            <label className="label" htmlFor="request-vin">Vehicle Identification Number (VIN) <span aria-hidden="true">*</span></label>
            <div className="relative mt-1">
              <input id="request-vin" type="text" required autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={17} value={customVehicle.vin ?? ''} onChange={(event) => setCustomVehicle({ ...customVehicle, vin: event.target.value.toUpperCase() })} className="input-field font-mono uppercase tracking-wider" placeholder="Enter 17-character VIN" aria-describedby="request-vin-help" />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-text-tertiary">{(customVehicle.vin ?? '').length}/17</span>
            </div>
            <p id="request-vin-help" className="mt-2 text-xs text-text-secondary">Enter the 17 characters shown on the Carte Grise. Letters I, O and Q are not used in VINs.</p>
          </div>

          <div className="rounded-xl border border-border bg-surface-secondary p-4">
            <div className="flex items-start gap-3">
              <FileText size={18} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-navy-900">Carte Grise photo (optional)</p>
                <p className="mt-1 text-xs leading-5 text-text-secondary">Suppliers responding to your request can view this image to verify fitment. Avoid including unrelated personal documents.</p>
                <label className="mt-3 flex items-start gap-2 text-xs leading-5 text-text-primary">
                  <input type="checkbox" checked={shareRegistrationPhoto} disabled={isUploadingPhotos || requestPhotos.some((photo) => photo.kind === 'REGISTRATION_PHOTO' && removingPhotoIds.includes(photo.id))} onChange={(event) => {
                    const checked = event.target.checked;
                    setShareRegistrationPhoto(checked);
                    if (!checked) requestPhotos.filter((photo) => photo.kind === 'REGISTRATION_PHOTO').forEach((photo) => void handleRemovePhoto(photo));
                  }} className="mt-1" />
                  <span>I agree to share the Carte Grise image with verified suppliers responding to this request.</span>
                </label>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <label className={`btn-secondary cursor-pointer text-xs ${!shareRegistrationPhoto || isUploadingPhotos || requestPhotos.some((photo) => photo.kind === 'REGISTRATION_PHOTO') ? 'pointer-events-none opacity-50' : ''}`}>
                    <Camera size={14} /> Add Carte Grise photo
                    <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={!shareRegistrationPhoto || isUploadingPhotos || requestPhotos.some((photo) => photo.kind === 'REGISTRATION_PHOTO')} onChange={(event) => handlePhotoSelection(event, 'REGISTRATION_PHOTO')} className="sr-only" />
                  </label>
                  {requestPhotos.filter((photo) => photo.kind === 'REGISTRATION_PHOTO').map((photo) => <div key={photo.id} className="flex items-center gap-2 rounded-lg border border-border bg-white px-3 py-2 text-xs"><CheckCircle2 size={14} className="text-green-700" /><span className="max-w-48 truncate">{photo.originalName}</span><button type="button" disabled={removingPhotoIds.includes(photo.id)} onClick={() => void handleRemovePhoto(photo)} aria-label="Remove Carte Grise photo" className="text-red-700 disabled:opacity-50"><X size={14} /></button></div>)}
                </div>
              </div>
            </div>
          </div>
          <div className="flex flex-col-reverse gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
            <button type="button" onClick={() => scrollToStep(1)} className="btn-secondary px-5">← Back to vehicle</button>
            <div className="flex flex-col gap-2 sm:flex-row">
              <button type="button" onClick={() => void saveVehicleToGarage()} disabled={isSavingVehicle || !customVehicle.brand.trim() || !customVehicle.model.trim()} className="btn-secondary">{isSavingVehicle ? 'Saving vehicle…' : 'Save vehicle to garage'}</button>
              <button type="button" onClick={continueToNextStep} className="btn-primary px-6">Next: Select Exact Part →</button>
            </div>
          </div>
        </section>}

        {/* STEP 3: SPARE PART */}
        {step === 3 && (
          <div id="request-section-part" className="space-y-6">
            <div>
              <p className="tds-eyebrow">Step 3 of 3</p>
              <h2 className="mt-1 text-lg font-bold text-navy-900">What part do you need?</h2>
              <p className="text-xs text-text-secondary mt-1">Choose a category and describe the exact part so suppliers can quote accurately.</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="label" htmlFor="part-category">Category *</label>
                <input
                  id="part-category"
                  type="text"
                  maxLength={80}
                  placeholder="e.g. Brakes, Engine, Electrical"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="input-field"
                  required
                  autoComplete="off"
                  list="request-category-options"
                />
                <datalist id="request-category-options">{categories.map((item) => <option key={item.id} value={item.name} />)}</datalist>
              </div>

              <div>
              <label className="label" htmlFor="request-part-name">Part Name *</label>
                <input
                id="request-part-name"
                  type="text"
                  placeholder="e.g. Front Brake Pads, Alternator, Oil Filter"
                  value={partName}
                  onChange={(e) => setPartName(e.target.value)}
                  className="input-field"
                  required
                />
              </div>

              <div>
                <label className="label" htmlFor="part-reference">OEM / Reference Number</label>
                <input
                  id="part-reference"
                  type="text"
                  placeholder="e.g. 04465-06200, FL-500S"
                  value={referenceNumber}
                  onChange={(e) => { setReferenceNumber(e.target.value); if (e.target.value) setReferenceUnavailable(false); }}
                  className="input-field"
                  maxLength={100}
                  required={!referenceUnavailable}
                  disabled={referenceUnavailable}
                />
                <label className="mt-2 inline-flex items-center gap-2 text-xs text-text-secondary"><input type="checkbox" checked={referenceUnavailable} onChange={(e) => { setReferenceUnavailable(e.target.checked); if (e.target.checked) setReferenceNumber(''); }} />I don’t have the reference number</label>
              </div>

              <div>
                <label className="label" htmlFor="request-quantity">Quantity</label>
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
              <h2 className="text-lg font-bold text-navy-900">Condition &amp; Photographic Reference</h2>
              <p className="text-xs text-text-secondary mt-1">Provide clear specifications and attach photos of the broken part or vehicle label.</p>
            </div>

            <div>
              <label className="label">Description / Symptoms</label>
              <textarea
                rows={4}
                placeholder="Explain the specific issue, sub-model compatibility, or what you're looking for..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="input-field resize-none"
              />
            </div>

            <div>
              <label className="label">Reference Images</label>
              <div
                className="border-2 border-dashed border-border rounded-xl p-6 text-center hover:bg-slate-50 transition-colors"
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => { event.preventDefault(); void uploadPhotoFiles(Array.from(event.dataTransfer.files)); }}
              >
                <Upload size={28} className="mx-auto text-text-tertiary mb-2" />
                <p className="text-xs font-semibold text-navy-900">Add a photo of the old part or OEM label</p>
                <p className="text-[11px] text-text-secondary mt-1">JPEG, PNG, or WebP · up to 5 MB each · maximum 5 photos including a Carte Grise</p>
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  <label className="btn-secondary cursor-pointer text-xs">
                    <Upload size={14} /> Choose photos
                    <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={isUploadingPhotos || requestPhotos.length >= 5} onChange={(event) => handlePhotoSelection(event, 'PART_PHOTO')} className="sr-only" />
                  </label>
                  <label className="btn-secondary cursor-pointer text-xs">
                    <Camera size={14} /> Take a photo
                    <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={isUploadingPhotos || requestPhotos.length >= 5} onChange={(event) => handlePhotoSelection(event, 'PART_PHOTO')} className="sr-only" />
                  </label>
                </div>
                {isUploadingPhotos && <p role="status" className="mt-3 text-xs text-accent">Validating and securely uploading photo…</p>}
                {requestPhotos.filter((photo) => photo.kind === 'PART_PHOTO').length > 0 && <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {requestPhotos.filter((photo) => photo.kind === 'PART_PHOTO').map((photo) => <div key={photo.id} className="relative overflow-hidden rounded-lg border border-border bg-white">
                    <img src={photo.previewUrl} alt={`Preview: ${photo.originalName}`} className="h-32 w-full object-cover" />
                    <p className="truncate px-2 py-1 text-[11px] text-text-secondary">{photo.originalName}</p>
                    <button type="button" disabled={removingPhotoIds.includes(photo.id)} onClick={() => void handleRemovePhoto(photo)} aria-label={`Remove ${photo.originalName}`} className="absolute right-2 top-2 rounded-full bg-white p-1 text-red-700 shadow hover:bg-red-50 disabled:opacity-50"><X size={14} /></button>
                  </div>)}
                </div>}
              </div>
            </div>

            <fieldset className="space-y-2">
              <legend className="label">Condition acceptable</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {[{ id: 'new', label: 'New Only' }, { id: 'used', label: 'Used / Secondhand' }, { id: 'either', label: 'Either (New or Used)' }].map((cond) => (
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
              <h2 className="text-lg font-bold text-navy-900">Budget &amp; Delivery Address</h2>
              <p className="text-xs text-text-secondary mt-1">A maximum budget is optional. Requests are delivered to your address.</p>
            </div>

            <div className="max-w-md">
              <label className="label" htmlFor="request-max-budget">Maximum budget (TND, optional)</label>
                <input
                  id="request-max-budget"
                  type="text"
                  inputMode="decimal"
                  maxLength={22}
                  value={maxBudget}
                  onChange={(e) => setMaxBudget(e.target.value)}
                  className="input-field"
                  placeholder="Leave blank if you do not have a budget limit"
                />
            </div>

            <div className="rounded-xl border border-border bg-surface-secondary p-4">
              <p className="text-sm font-semibold text-text-primary">Home delivery</p>
              <p className="mt-1 text-xs text-text-secondary">Delivery to the city and governorate you provide below.</p>
            </div>

            <div>
              <label className="label" htmlFor="request-governorate">Governorate <span aria-hidden="true">*</span></label>
              <select id="request-governorate" value={governorate} onChange={(e) => setGovernorate(e.target.value)} className="input-field" required aria-required="true" disabled={governoratesLoading || governorates.length === 0}>
                <option value="">{governoratesLoading ? 'Loading governorates…' : 'Select a governorate'}</option>
                {governorates.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
              {governoratesError && <div role="alert" className="mt-2 flex items-center gap-2 text-xs text-red-700">
                <span>{governoratesError}</span>
                <button type="button" className="font-semibold underline" onClick={() => void loadGovernorates()}>Retry</button>
              </div>}
            </div>
            <div>
              <label className="label" htmlFor="request-location">Delivery city or area <span aria-hidden="true">*</span></label>
              <input
                id="request-location"
                type="text"
                placeholder="Enter your city or neighborhood"
                value={location}
                onChange={(e) => { locationTouched.current = true; setLocation(e.target.value); }}
                className="input-field"
                required
              />
              <p className="mt-1 text-xs text-text-secondary">Sellers see your governorate and delivery method. Your exact address stays private.</p>
            </div>
            <div>
              <label className="label" htmlFor="request-delivery-phone">Delivery phone number <span aria-hidden="true">*</span></label>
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
              <p id="request-delivery-phone-help" className="mt-1 text-xs text-text-secondary">Prefilled from your profile. You can change it for this delivery. Only the Seller you select will receive it after you accept their offer.</p>
            </div>
          </div>
        )}

        {step === 3 && possibleDuplicates.length > 0 && <div className="rounded-xl border border-amber-300 bg-amber-50 p-4" role="status" aria-live="polite">
          <p className="text-sm font-bold text-amber-950">This may match an open request</p>
          <p className="mt-1 text-xs text-amber-900">Check these requests before you submit. You can still continue if this is a different need.</p>
          <ul className="mt-3 space-y-2">
            {possibleDuplicates.map((request) => <li key={request.id}>
              <Link to={`/client/requests/${encodeURIComponent(request.id)}`} className="text-xs font-semibold text-amber-950 underline underline-offset-2">{request.partName} · {request.id} · {request.status.replaceAll('_', ' ')}</Link>
            </li>)}
          </ul>
        </div>}

        {step === 3 && <div className="flex flex-col gap-4 border-t border-border pt-6 sm:flex-row sm:items-center sm:justify-between">
          <button type="button" onClick={() => scrollToStep(2)} className="btn-secondary px-5">← Back to vehicle details</button>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <p className="max-w-lg text-xs leading-relaxed text-text-secondary">Offers and order details stay in your Talel account. Payment processing is not connected.</p>
            <button type="button" onClick={() => void handlePublish()} disabled={isUploadingPhotos || removingPhotoIds.length > 0 || isPublishing || governoratesLoading} className="btn-primary shrink-0 px-6">
              {isPublishing ? 'Sending request…' : 'Request Availability & Quotes'}
            </button>
          </div>
        </div>}
      </div>
    </div>
  );
};

export default ClientCreateRequest;

