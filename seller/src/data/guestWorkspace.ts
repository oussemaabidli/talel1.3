// Fictional display records used by the same Seller pages as the live workspace.
const date = '2026-12-20T09:00:00Z';
const requests = [
  ['EX-101', 'Plaquettes de frein avant', 'Freinage', 'Peugeot', '208', 2018, '145', '220'],
  ['EX-102', 'Kit de filtres', 'Filtration', 'Renault', 'Clio', 2020, '90', '150'],
  ['EX-103', 'Amortisseurs arrière', 'Suspension', 'Volkswagen', 'Golf', 2017, '280', '400'],
].map(([id, partName, category, vehicleMake, vehicleModel, vehicleYear, minBudget, maxBudget], index) => ({
  id: String(id), partName: String(partName), category: String(category), vehicleMake: String(vehicleMake),
  vehicleModel: String(vehicleModel), vehicleYear: Number(vehicleYear), vehicleEngine: '',
  oemReference: null, referenceUnavailable: true, condition: 'NEW', quantity: 1,
  minBudget: String(minBudget), maxBudget: String(maxBudget), governorate: { name: 'Tunis' },
  deliveryMethod: 'DELIVERY', description: 'Pièce recherchée pour une révision du véhicule.',
  status: 'PUBLISHED', createdAt: date, updatedAt: date, _count: { offers: index === 0 ? 0 : 1 }, images: [],
}));
const offers = requests.slice(1).map((request, index) => ({
  id: 'EX-O' + (index + 1), requestId: request.id, request, partName: request.partName,
  brand: 'Adaptable', referenceNumber: 'EX-REF-' + (index + 1), condition: 'NEW',
  price: [95, 320][index], quantity: 1, deliveryFee: 10, warranty: '12 mois',
  estimatedDelivery: '2 jours', description: 'Pièce neuve disponible sur commande.',
  status: index === 1 ? 'ACCEPTED' : 'PENDING', createdAt: date,
}));
const orders = [{
  id: 'EX-C1', requestId: requests[2].id, offerId: offers[1].id, offer: offers[1],
  request: requests[2], client: { clientProfile: { name: 'Client exemple' } },
  total: '330', totalAmount: '330', createdAt: date,
}];
const profile = {
  name: 'Visiteur', shopName: 'Atelier du Lac', description: 'Pièces de freinage et de suspension.',
  address: '', city: 'Tunis', businessPhone: '', specialties: ['Freinage', 'Suspension'],
  supportedMakes: ['Peugeot', 'Renault'], user: { email: '', phone: '' },
};
const notifications = [{
  id: 'EX-N1', type: 'NEW_REQUEST', title: 'Nouvelle demande disponible',
  message: 'Une demande de plaquettes de frein est disponible.', link: '/seller/requests/EX-101',
  readAt: null, createdAt: date,
}];
const pagination = (length: number) => ({ page: 1, limit: 20, total: length, totalPages: length ? 1 : 0 });
const sales = { orderCount: 1, orderValueTnd: '330', averageOrderValueTnd: '330', history: orders };

export function sellerExampleResponse(path: string): unknown {
  const url = new URL(path, 'http://example.invalid');
  const pathname = url.pathname;
  if (pathname === '/seller/dashboard') return { data: {
    activeRequests: requests.length, pendingOffers: 1, orderCount: 1, orderValueTnd: '330',
    averageResponseTimeHours: 2, profile, recentRequests: requests, recentOrders: orders, sectionErrors: {},
  } };
  if (pathname === '/seller/sales') return { data: sales };
  if (pathname === '/seller/profile') return { data: profile };
  if (pathname === '/seller/notifications') return { data: notifications };
  if (pathname === '/seller/request-filter-options') return { data: { categories: requests.map(r => r.category) } };
  if (pathname === '/seller/requests') {
    const query = (url.searchParams.get('search') || '').toLocaleLowerCase();
    const rows = requests.filter(r => (!query || [r.partName, r.vehicleMake, r.vehicleModel, r.category].join(' ').toLocaleLowerCase().includes(query))
      && (!url.searchParams.get('category') || r.category === url.searchParams.get('category'))
      && (!url.searchParams.get('vehicleMake') || r.vehicleMake === url.searchParams.get('vehicleMake'))
      && (!url.searchParams.get('condition') || r.condition === url.searchParams.get('condition')));
    return { data: { items: rows, pagination: pagination(rows.length) } };
  }
  if (pathname === '/seller/offers') {
    let rows = offers;
    const requestId = url.searchParams.get('requestId');
    const status = url.searchParams.get('status');
    const search = (url.searchParams.get('search') || '').toLocaleLowerCase();
    if (requestId) rows = rows.filter(o => o.requestId === requestId);
    if (status) rows = rows.filter(o => o.status === status);
    if (search) rows = rows.filter(o => o.partName.toLocaleLowerCase().includes(search));
    return { data: rows, pagination: pagination(rows.length), statusCounts: { PENDING: 1, ACCEPTED: 1 } };
  }
  if (pathname === '/seller/orders') return { data: { items: orders, pagination: pagination(orders.length) } };
  const request = requests.find(r => pathname === '/seller/requests/' + r.id);
  if (request) return { data: request };
  const order = orders.find(o => pathname === '/seller/orders/' + o.id);
  if (order) return { data: order };
  throw new Error('Exemple indisponible.');
}
