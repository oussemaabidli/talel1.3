import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useStore } from '../../store/useStore';
import { clientApiRoutes } from '../../api/client';
import { getClientSessionSnapshot, isClientSessionCurrent, markClientResourceChanged } from '../../utils/clientDataRuntime';
import { formatTndBudgetRange, normalizeTndAmount, validateRequestBudgetRange } from '../../../../shared/money.ts';
import type { Vehicle, PartCondition, DeliveryMethod } from '../../types';
import { CheckCircle2, ChevronLeft, Upload, Camera, X } from 'lucide-react';

export const ClientCreateRequest: React.FC = () => {
  const navigate = useNavigate();
  const { currentClient, requests, updateClient, addRequest, addToast } = useStore();

  const submissionKey = useRef(crypto.randomUUID());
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
  });

  // Step 2: Part
  const [category, setCategory] = useState<string>('');
  const [partName, setPartName] = useState<string>('');
  const [referenceNumber, setReferenceNumber] = useState<string>('');
  const [referenceUnavailable, setReferenceUnavailable] = useState(false);
  const [quantity, setQuantity] = useState<number>(1);
  const [condition, setCondition] = useState<PartCondition>('new');

  // Step 3: Details
  const [description, setDescription] = useState<string>('');
  const [requestPhotos, setRequestPhotos] = useState<Array<{ id: string; originalName: string; previewUrl: string }>>([]);
  const [isUploadingPhotos, setIsUploadingPhotos] = useState(false);

  // Step 4: Budget & Delivery
  const [maxBudget, setMaxBudget] = useState('');
  const deliveryMethod: DeliveryMethod = 'delivery';
  const [location, setLocation] = useState<string>(currentClient.address || currentClient.city || '');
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
    clientApiRoutes.categories().then((items) => {
      if (active) setCategories(items.filter((item) => typeof item.name === 'string' && item.name.trim()).map(({ id, name }) => ({ id, name })));
    }).catch(() => { if (active) setCategories([]); });
    return () => { active = false; };
  }, []);

  const uploadPhotoFiles = async (files: File[]) => {
    if (!files.length) return;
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
          const uploaded = await clientApiRoutes.uploadRequestPhoto(file);
          setRequestPhotos((previous) => [...previous, { id: uploaded.id, originalName: uploaded.originalName, previewUrl }]);
        } catch (error) {
          URL.revokeObjectURL(previewUrl);
          addToast('error', error instanceof Error ? `${file.name}: ${error.message}` : `${file.name}: photo upload failed.`);
        }
      }
    } finally {
      setIsUploadingPhotos(false);
    }
  };

  const handlePhotoSelection = (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const files = Array.from(input.files ?? []);
    input.value = '';
    void uploadPhotoFiles(files);
  };

  const handleRemovePhoto = async (photo: (typeof requestPhotos)[number]) => {
    try {
      await clientApiRoutes.deleteRequestPhoto(photo.id);
      setRequestPhotos((previous) => previous.filter((item) => item.id !== photo.id));
      URL.revokeObjectURL(photo.previewUrl);
    } catch (error) {
      addToast('error', error instanceof Error ? error.message : 'Photo could not be removed.');
    }
  };

  const saveVehicleToGarage = async () => {
    const vehicleName = `${customVehicle.brand.trim()} ${customVehicle.model.trim()}`.trim();
    if (!customVehicle.brand.trim() || !customVehicle.model.trim()) {
      addToast('error', 'Enter the vehicle make and model before saving it to your garage.');
      return;
    }
    const existing = currentClient.savedVehicles.find((vehicle) => vehicle.brand.toLowerCase() === customVehicle.brand.trim().toLowerCase() && vehicle.model.toLowerCase() === customVehicle.model.trim().toLowerCase() && vehicle.year === customVehicle.year);
    if (existing) {
      setSelectedSavedVehicleId(existing.id);
      setCustomVehicle({ ...existing });
      addToast('info', `${vehicleName} is already in your garage.`);
      return;
    }
    const vehicle: Vehicle = { ...customVehicle, id: `v-${Date.now()}` };
    const session = getClientSessionSnapshot();
    setIsSavingVehicle(true);
    try {
      const saved = await clientApiRoutes.profile({ name: currentClient.name, phone: currentClient.phone, city: currentClient.city, address: currentClient.address, vehicles: [...currentClient.savedVehicles, vehicle] });
      if (!isClientSessionCurrent(session)) return;
      updateClient({ savedVehicles: saved.vehicles });
      const stored = saved.vehicles.find((item: Vehicle) => item.brand === vehicle.brand && item.model === vehicle.model && item.year === vehicle.year) ?? vehicle;
      setSelectedSavedVehicleId(stored.id);
      setCustomVehicle({ ...stored });
      addToast('success', `${vehicleName} added to your garage.`);
    } catch (error) {
      addToast('error', error instanceof Error ? error.message : 'Vehicle could not be saved to your garage.');
    } finally {
      setIsSavingVehicle(false);
    }
  };

  const scrollToRequestSection = (section: 'vehicle' | 'part' | 'condition' | 'budget') => {
    document.getElementById(`request-section-${section}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handlePublish = async () => {
    const finalVehicle = customVehicle;

    if (!finalVehicle.brand.trim()) {
      addToast('error', 'Enter the vehicle make.');
      scrollToRequestSection('vehicle');
      return;
    }
    if (!finalVehicle.model.trim()) {
      addToast('error', 'Enter the vehicle model.');
      scrollToRequestSection('vehicle');
      return;
    }
    if (finalVehicle.year && (!Number.isInteger(finalVehicle.year) || finalVehicle.year < 1900 || finalVehicle.year > 2100)) {
      addToast('error', 'Enter a valid vehicle year between 1900 and 2100, or leave it blank.');
      scrollToRequestSection('vehicle');
      return;
    }
    if (!category.trim()) {
      addToast('error', 'Enter a part category.');
      scrollToRequestSection('part');
      return;
    }
    if (!partName.trim()) {
      addToast('error', 'Enter the spare part name.');
      scrollToRequestSection('part');
      return;
    }
    if (!referenceNumber.trim() && !referenceUnavailable) {
      addToast('error', 'Enter a reference number or choose “I don’t have it.”');
      scrollToRequestSection('part');
      return;
    }
    if (!location.trim()) {
      addToast('error', 'Enter your city or address.');
      scrollToRequestSection('budget');
      return;
    }
    if (!governorates.includes(governorate)) {
      addToast('error', governoratesError || 'Select a Tunisian governorate.');
      scrollToRequestSection('budget');
      return;
    }
    if (!Number.isInteger(quantity) || quantity < 1) {
      addToast('error', 'Enter a positive whole-number quantity and a valid budget range.');
      return;
    }
    const budgetValidation = validateRequestBudgetRange('', maxBudget.trim());
    if (!budgetValidation.valid) {
      addToast('error', budgetValidation.message);
      scrollToRequestSection('budget');
      return;
    }

    setIsPublishing(true);
    const session = getClientSessionSnapshot();
    try {
      const saved = await clientApiRoutes.createRequest({ partName: partName.trim(), category: category.trim(), oemReference: referenceUnavailable ? undefined : referenceNumber.trim(), referenceUnavailable, vehicleMake: finalVehicle.brand.trim(), vehicleModel: finalVehicle.model.trim(), vehicleEngine: finalVehicle.engine.trim() || undefined, vehicleYear: finalVehicle.year || undefined, governorate, location: location.trim(), photoIds: requestPhotos.map((photo) => photo.id), condition: condition.toUpperCase(), quantity, description: description.trim(), minBudget: budgetValidation.minBudget, maxBudget: budgetValidation.maxBudget, deliveryMethod }, submissionKey.current);
      if (!isClientSessionCurrent(session)) return;
      addRequest({ id: saved.id, clientId: currentClient.id, clientName: currentClient.name, vehicle: { ...finalVehicle, brand: saved.vehicleMake, model: saved.vehicleModel, engine: saved.vehicleEngine ?? '', year: saved.vehicleYear ?? 0 }, category: typeof saved.category === 'string' ? saved.category : saved.category?.name ?? category.trim(), partName: saved.partName, referenceNumber: saved.oemReference, referenceUnavailable: saved.referenceUnavailable, quantity: saved.quantity, condition: String(saved.condition).toLowerCase() as PartCondition, description: saved.description, images: (saved.images ?? []).map((image: { id: string }) => image.id), minBudget: normalizeTndAmount(saved.minBudget), maxBudget: normalizeTndAmount(saved.maxBudget), deliveryMethod: (saved.deliveryMethod ?? deliveryMethod) as DeliveryMethod, location: saved.location ?? '', governorate: saved.governorate, status: String(saved.status).toLowerCase() as any, offersCount: saved._count?.offers ?? 0, createdAt: saved.createdAt, updatedAt: saved.updatedAt });
      markClientResourceChanged('requests');
      setPublishedRequestId(String(saved.id));
    } catch (e) { addToast('error', e instanceof Error ? e.message : 'Request could not be published.'); }
    finally { setIsPublishing(false); }
  };

  const possibleDuplicates = requests.filter((request) => {
    if (!['published', 'offers_received', 'offer_accepted', 'in_progress'].includes(request.status)) return false;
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
            <div><span className="block text-xs text-text-secondary">Delivery area</span><strong>{location}, {governorate}</strong></div>
            <div><span className="block text-xs text-text-secondary">Budget limit</span><strong>{formatTndBudgetRange(null, maxBudget.trim() || null)}</strong></div>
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
      <div className="mb-6">
        <button
          onClick={() => navigate('/client/dashboard')}
          className="text-xs font-semibold text-text-secondary hover:text-navy-900 flex items-center gap-1 mb-2 transition-colors"
        >
          <ChevronLeft size={16} /> Back to Dashboard
        </button>
        <h1 className="text-2xl font-extrabold text-navy-900">Commission a spare-part request.</h1>
        <p className="text-sm text-text-secondary">
          Broadcast your part requirement directly to verified suppliers across the platform.
        </p>
      </div>

      {/* Step Form Container */}
      <div className="tds-request-form space-y-5">
        {/* STEP 1: VEHICLE */}
        {(
          <div id="request-section-vehicle" className="space-y-6">
            <div>
              <h2 className="text-lg font-bold text-navy-900">Vehicle Selection</h2>
              <p className="text-xs text-text-secondary mt-1">Choose a saved vehicle or enter one here. Year and engine are optional.</p>
            </div>

            <div className="p-4 rounded-xl bg-surface-secondary border border-border space-y-4">
                {currentClient.savedVehicles.length > 0 && <div>
                  <label className="label" htmlFor="saved-request-vehicle">Use a saved vehicle</label>
                  <select id="saved-request-vehicle" value={selectedSavedVehicleId} onChange={(event) => {
                    const selected = currentClient.savedVehicles.find((vehicle) => vehicle.id === event.target.value);
                    setSelectedSavedVehicleId(event.target.value);
                    setCustomVehicle(selected ? { ...selected } : { id: `v-custom-${Date.now()}`, brand: '', model: '', year: 0, engine: '' });
                  }} className="select-field">
                    <option value="">Enter a different vehicle</option>
                    {currentClient.savedVehicles.map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.brand} {vehicle.model}{vehicle.year ? ` · ${vehicle.year}` : ''}</option>)}
                  </select>
                  <p className="mt-1 text-xs text-text-secondary">Your saved vehicles are not marked as primary. Choose the one you want for this request.</p>
                </div>}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="label" htmlFor="vehicle-make">Make <span aria-hidden="true">*</span></label>
                    <input id="vehicle-make" type="text" autoComplete="off" maxLength={80} placeholder="e.g. Peugeot" value={customVehicle.brand} onChange={(e) => setCustomVehicle({ ...customVehicle, brand: e.target.value })} className="input-field" required aria-required="true" />
                  </div>
                  <div>
                    <label className="label" htmlFor="vehicle-model">Model <span aria-hidden="true">*</span></label>
                    <input id="vehicle-model" type="text" autoComplete="off" maxLength={80} placeholder="e.g. 308" value={customVehicle.model} onChange={(e) => setCustomVehicle({ ...customVehicle, model: e.target.value })} className="input-field" required aria-required="true" />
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
                <button type="button" onClick={() => void saveVehicleToGarage()} disabled={isSavingVehicle || !customVehicle.brand.trim() || !customVehicle.model.trim()} className="btn-secondary text-sm">
                  {isSavingVehicle ? 'Saving vehicle…' : 'Save this vehicle to my garage'}
                </button>
            </div>
          </div>
        )}

        {/* STEP 2: SPARE PART */}
        {(
          <div id="request-section-part" className="space-y-6">
            <div>
              <h2 className="text-lg font-bold text-navy-900">Spare-Part Discovery &amp; Specifications</h2>
              <p className="text-xs text-text-secondary mt-1">Specify what part you need so sellers can quote accurately.</p>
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
        {(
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
                <p className="text-xs font-semibold text-navy-900">Add photos of the part or vehicle label</p>
                <p className="text-[11px] text-text-secondary mt-1">JPEG, PNG, or WebP · up to 5 MB each · maximum 5 photos</p>
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  <label className="btn-secondary cursor-pointer text-xs">
                    <Upload size={14} /> Choose photos
                    <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={isUploadingPhotos || requestPhotos.length >= 5} onChange={handlePhotoSelection} className="sr-only" />
                  </label>
                  <label className="btn-secondary cursor-pointer text-xs">
                    <Camera size={14} /> Take a photo
                    <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={isUploadingPhotos || requestPhotos.length >= 5} onChange={handlePhotoSelection} className="sr-only" />
                  </label>
                </div>
                {isUploadingPhotos && <p role="status" className="mt-3 text-xs text-accent">Validating and securely uploading photo…</p>}
                {requestPhotos.length > 0 && <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {requestPhotos.map((photo) => <div key={photo.id} className="relative overflow-hidden rounded-lg border border-border bg-white">
                    <img src={photo.previewUrl} alt={`Preview: ${photo.originalName}`} className="h-32 w-full object-cover" />
                    <p className="truncate px-2 py-1 text-[11px] text-text-secondary">{photo.originalName}</p>
                    <button type="button" onClick={() => void handleRemovePhoto(photo)} aria-label={`Remove ${photo.originalName}`} className="absolute right-2 top-2 rounded-full bg-white p-1 text-red-700 shadow hover:bg-red-50"><X size={14} /></button>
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

        {/* STEP 4: BUDGET & DELIVERY */}
        {(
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
              <label className="label" htmlFor="request-location">Delivery address <span aria-hidden="true">*</span></label>
              <input
                id="request-location"
                type="text"
                placeholder="Enter the city or delivery address"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="input-field"
                required
              />
            </div>
          </div>
        )}

        {possibleDuplicates.length > 0 && <div className="rounded-xl border border-amber-300 bg-amber-50 p-4" role="status" aria-live="polite">
          <p className="text-sm font-bold text-amber-950">This may match an open request</p>
          <p className="mt-1 text-xs text-amber-900">Check these requests before you submit. You can still continue if this is a different need.</p>
          <ul className="mt-3 space-y-2">
            {possibleDuplicates.map((request) => <li key={request.id}>
              <Link to={`/client/requests/${encodeURIComponent(request.id)}`} className="text-xs font-semibold text-amber-950 underline underline-offset-2">{request.partName} · {request.id} · {request.status.replaceAll('_', ' ')}</Link>
            </li>)}
          </ul>
        </div>}

        <div className="flex flex-col gap-4 border-t border-border pt-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-2xl text-xs leading-relaxed text-text-secondary">Offers and messages stay in your portal. Talel does not currently provide payment processing or buyer guarantees.</p>
          <button type="button" onClick={() => handlePublish()} disabled={isUploadingPhotos || isPublishing} className="btn-primary shrink-0 px-6">
            {isPublishing ? 'Publishing…' : 'Commission Request'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ClientCreateRequest;

