export const clearedClientProfile = {
  id: '', name: '', email: '', phone: '', avatar: '', role: 'client' as const, isVerified: false, isActive: false,
  address: '', city: '', savedVehicles: [], totalRequests: 0, totalOrders: 0, createdAt: '', lastActive: '',
};

export function clearedClientState() {
  return {
    currentRole: 'client' as const,
    isAuthenticated: false,
    currentClient: clearedClientProfile,
    requests: [], offers: [], orders: [], transactions: [], conversations: [],
    clientNotifications: [], sellerNotifications: [], activityLogs: [],
  };
}

export const clientPersistenceOptions = {
  version: 1,
  migrate: () => ({}),
  partialize: () => ({}),
};
