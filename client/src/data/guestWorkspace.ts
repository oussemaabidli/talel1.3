import type { Client, Notification, Offer, Order, SparePartRequest } from '../types';

// Display-only examples. No account or session is created for these records.
export const exampleClient: Client = {
  id: 'example-client', name: 'Visiteur', email: '', phone: '', avatar: '', role: 'client',
  isVerified: false, isActive: false, address: '', city: 'Tunis', totalRequests: 3, totalOrders: 1,
  createdAt: '2026-01-01T09:00:00Z', lastActive: '2026-12-20T09:00:00Z', savedVehicles: [],
};
const date = '2026-12-20T09:00:00Z';
export const exampleRequests: SparePartRequest[] = [
  ['EX-101', 'Peugeot', '208', 2018, 'Plaquettes de frein avant', 'Freinage', '145', '220'],
  ['EX-102', 'Renault', 'Clio', 2020, 'Kit de filtres', 'Filtration', '90', '150'],
  ['EX-103', 'Volkswagen', 'Golf', 2017, 'Amortisseurs arrière', 'Suspension', '280', '400'],
].map(([id, brand, model, year, partName, category, minBudget, maxBudget], index) => ({
  id: String(id), clientId: exampleClient.id, clientName: exampleClient.name,
  vehicle: { id: 'example-vehicle-' + index, brand: String(brand), model: String(model), year: Number(year), engine: '' },
  partName: String(partName), category: String(category), quantity: 1, condition: 'new',
  description: 'Recherche de cette pièce pour entretien du véhicule.', images: [],
  minBudget: String(minBudget), maxBudget: String(maxBudget), deliveryMethod: 'delivery',
  location: 'Tunis', status: index === 0 ? 'offers_received' : index === 1 ? 'published' : 'offer_accepted',
  offersCount: index === 0 ? 2 : index === 2 ? 1 : 0, createdAt: date, updatedAt: date,
}));
export const exampleOffers: Offer[] = [0, 0, 2].map((requestIndex, index) => ({
  id: 'EX-O' + (index + 1), requestId: exampleRequests[requestIndex].id,
  sellerId: 'example-seller-' + index, sellerName: 'Professionnel exemple',
  sellerShop: ['Atelier du Lac', 'Comptoir Auto', 'Pièces du Centre'][index],
  sellerRating: 4.5, sellerReviews: 18, sellerVerified: true, sellerAvatar: '',
  partName: exampleRequests[requestIndex].partName, partBrand: 'Adaptable',
  referenceNumber: 'EX-REF-' + (index + 1), condition: 'new', price: [145, 158, 320][index],
  quantity: 1, availability: 'En stock', warranty: '12 mois', deliveryMethod: 'delivery',
  deliveryCost: 10, deliveryTime: '2 jours', description: 'Pièce neuve disponible sur commande.',
  images: [], status: index === 2 ? 'accepted' : 'pending', createdAt: date, expiresAt: '2027-12-20T09:00:00Z',
}));
export const exampleOrders: Order[] = [{
  id: 'EX-C1', requestId: exampleRequests[2].id, offerId: exampleOffers[2].id,
  clientId: exampleClient.id, clientName: exampleClient.name, sellerId: exampleOffers[2].sellerId,
  sellerName: exampleOffers[2].sellerName, sellerShop: exampleOffers[2].sellerShop,
  partName: exampleOffers[2].partName, partBrand: 'Adaptable', referenceNumber: 'EX-REF-3',
  condition: 'new', quantity: 1, price: 320, deliveryCost: 10, totalAmount: 330,
  deliveryMethod: 'delivery', location: 'Tunis', createdAt: date,
}];
export const exampleNotifications: Notification[] = [{
  id: 'EX-N1', userId: exampleClient.id, type: 'offer_received', title: 'Nouvelle offre reçue',
  message: 'Une offre est disponible pour les plaquettes de frein avant.',
  link: '/client/offers/EX-O1', isRead: false, createdAt: date,
}];
