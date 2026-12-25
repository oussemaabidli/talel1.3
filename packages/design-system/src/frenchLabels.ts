// Display labels only. API values remain unchanged.
const labels: Record<string, string> = {
  draft: 'Brouillon', published: 'Publié', offers_received: 'Offres reçues',
  offer_accepted: 'Offre acceptée', cancelled: 'Annulé', canceled: 'Annulé',
  pending: 'En attente', accepted: 'Accepté', rejected: 'Refusé', expired: 'Expiré',
  withdrawn: 'Retiré', processing: 'En traitement', refunded: 'Remboursé', failed: 'Échec',
  in_progress: 'En cours', completed: 'Terminé', seller_confirmed: 'Confirmé par le vendeur',
  preparing: 'En préparation', ready: 'Prêt', dispatched: 'Expédié',
  not_submitted: 'Non soumis', pending_review: 'En attente d’examen', under_review: 'En cours d’examen',
  additional_information_required: 'Informations complémentaires requises', approved: 'Approuvé',
  revoked: 'Révoqué', pending_verification: 'En attente de vérification', verified: 'Vérifié',
  active: 'Actif', restricted: 'Restreint', suspended: 'Suspendu', closed: 'Fermé',
  open: 'Ouvert', resolved: 'Résolu', submitted: 'Soumis', blocked: 'Bloqué',
  pending_host_review: 'En attente d’examen par l’administration', sent: 'Envoyé',
  consumed: 'Utilisé', locked: 'Verrouillé', delivery_failed: 'Échec de livraison',
  new: 'Neuf', used: 'Occasion', either: 'Neuf ou occasion',
  delivery: 'Livraison', pickup: 'Retrait sur place', both: 'Livraison ou retrait',
  unknown: 'Non précisé', client: 'Client', seller: 'Vendeur', host: 'Administrateur',
  admin: 'Administrateur', marketplace: 'Plateforme', support: 'Assistance',
  rne_doc: 'Document RNE', tax_doc: 'Document fiscal', address_doc: 'Justificatif d’adresse',
  authorization_doc: 'Autorisation',
  email_verification_pending: 'Vérification de l’adresse e-mail en attente',
  approved_phone_pending: 'Approuvé, téléphone en attente', created: 'Créé',
  verify_email: 'Vérification de l’adresse e-mail', verify_phone: 'Vérification du téléphone',
  login_otp: 'Code de connexion', password_reset: 'Réinitialisation du mot de passe',
  sensitive_action: 'Opération sensible', contact_change: 'Modification des coordonnées',
  part_photo: 'Photo de la pièce', registration_photo: 'Photo de la carte grise',
  in_stock: 'En stock', 'in stock': 'En stock', '1-2 days': '1 à 2 jours', '3-5 days': '3 à 5 jours',
  '3 months': '3 mois', '6 months': '6 mois', '12 months': '12 mois', '24 months': '24 mois',
  '36 months': '36 mois', none: 'Sans garantie', available: 'Disponible',
  'not specified': 'Non précisé', request: 'Demande', offer: 'Offre', order: 'Commande',

};

export function frenchLabel(value: string): string {
  return labels[value.toLowerCase()] ?? value;
}

const catalog: Record<string, string> = {
  'Brake System': 'Système de freinage',
  'Engine Parts': 'Pièces moteur',
  'Filters': 'Filtres',
  'Suspension': 'Suspension',
  'Electrical': 'Électricité automobile',
  'Body Parts': 'Carrosserie',
  'Lighting': 'Éclairage',
  'Cooling System': 'Circuit de refroidissement',
  'Transmission': 'Transmission',
  'Exhaust System': 'Ligne d’échappement',
  'Interior Parts': 'Éléments d’habitacle',
  'Steering': 'Direction',
  'Brake pads, rotors, calipers, and lines': 'Plaquettes, disques, étriers et conduites de frein',
  'Engine components and accessories': 'Composants et accessoires moteur',
  'Air, oil, fuel, and cabin filters': 'Filtres à air, à huile, à carburant et d’habitacle',
  'Shocks, struts, springs, and bushings': 'Amortisseurs, jambes de force, ressorts et silentblocs',
  'Batteries, alternators, starters, sensors': 'Batteries, alternateurs, démarreurs et capteurs',
  'Bumpers, fenders, doors, mirrors': 'Pare-chocs, ailes, portes et rétroviseurs',
  'Headlights, taillights, signal lights': 'Phares, feux arrière et clignotants',
  'Radiators, water pumps, thermostats': 'Radiateurs, pompes à eau et thermostats',
  'Clutches, gears, transmission parts': 'Embrayages, engrenages et pièces de transmission',
  'Mufflers, catalytic converters, pipes': 'Silencieux, catalyseurs et conduits',
  'Seats, trim, dashboard components': 'Sièges, garnitures et éléments de tableau de bord',
  'Power steering, rack, tie rods': 'Direction assistée, crémaillères et biellettes',
};

// Only known catalog labels are translated. Business and customer text stays intact.
export function frenchCatalogText(value: string): string {
  return catalog[value] ?? value;
}

// Retain the original catalog key in requests sent to the API.
export function catalogValue(value: string): string {
  return Object.entries(catalog).find(([, translated]) => translated === value)?.[0] ?? value;
}

const auditActions: Record<string, string> = {
  ACCOUNT_CLOSURE_REJECTED: 'Fermeture du compte refusée',
  ACCOUNT_CLOSURE_REQUESTED: 'Fermeture du compte demandée',
  CLOSED_ACCOUNT_IDENTIFIERS_RELEASED: 'Identifiants du compte fermé libérés',
  CONTACT_CHANGE_REQUESTED: 'Modification des coordonnées demandée',
  DEVICE_SESSION_EVICTED: 'Session d’appareil révoquée',
  EMAIL_CHANGED: 'Adresse e-mail modifiée', EMAIL_VERIFIED: 'Adresse e-mail vérifiée',
  GLOBAL_LOGOUT: 'Déconnexion de toutes les sessions',
  HOST_EMERGENCY_CHALLENGE_ISSUED: 'Demande de preuve de récupération administrateur',
  HOST_EMERGENCY_PROOF_REJECTED: 'Preuve de récupération administrateur refusée',
  HOST_EMERGENCY_RECOVERY_COMPLETED: 'Récupération administrateur terminée',
  IDENTITY_REGISTERED: 'Compte créé', IDENTITY_VERIFICATION_RESUMED: 'Vérification du compte reprise',
  LOGIN_BLOCKED: 'Connexion bloquée', LOGIN_SUCCEEDED: 'Connexion réussie',
  OTHER_SESSIONS_REVOKED: 'Autres sessions révoquées', PASSWORD_CHANGED: 'Mot de passe modifié',
  PASSWORD_RESET_COMPLETED: 'Mot de passe réinitialisé', PASSWORD_RESET_REQUESTED: 'Réinitialisation du mot de passe demandée',
  PENDING_REGISTRATION_EXPIRED: 'Inscription en attente expirée', PHONE_CHANGED: 'Téléphone modifié',
  PLATFORM_SETTING_UPDATED: 'Paramètre de la plateforme modifié', SELLER_ACCOUNT_CLOSED: 'Compte vendeur fermé',
  SELLER_CLOSURE_BLOCKED_BY_ACTIVE_OFFERS: 'Fermeture du vendeur bloquée par des offres actives',
  SELLER_CLOSURE_BLOCKERS_REFRESHED: 'Éléments bloquant la fermeture du vendeur actualisés',
  SENSITIVE_ACTION_CHALLENGE_ISSUED: 'Vérification d’une opération sensible demandée',
  SESSION_REVOKED: 'Session révoquée', SSO_SESSION_CREATED: 'Session d’authentification créée',
  CATEGORY_CREATED: 'Catégorie créée', CATEGORY_DEACTIVATED: 'Catégorie désactivée', CATEGORY_UPDATED: 'Catégorie modifiée',
};

const auditEntities: Record<string, string> = {
  AccountClosureRequest: 'Demande de fermeture de compte', AuthChallenge: 'Défi d’authentification',
  AuthenticationAttempt: 'Tentative d’authentification', Category: 'Catégorie', Device: 'Appareil',
  HostEmergencyChallenge: 'Défi de récupération administrateur', PlatformSetting: 'Paramètre de plateforme',
  SellerProfile: 'Profil vendeur', SsoSession: 'Session d’authentification', User: 'Utilisateur',
  MarketplaceRequest: 'Demande', Offer: 'Offre', Order: 'Commande',
};

export function frenchAuditAction(value: string): string {
  return auditActions[value] ?? value;
}

export function frenchAuditDetail(value: string): string {
  const match = /^(\S+) (.+)$/.exec(value);
  return match && auditEntities[match[1]] ? `${auditEntities[match[1]]} ${match[2]}` : value;
}
