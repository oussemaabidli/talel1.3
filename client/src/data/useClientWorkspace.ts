import { useWorkspaceGuest } from '../../../packages/guest-exploration/src/WorkspaceGuest';
import { useStore } from '../store/useStore';
import { exampleClient, exampleNotifications, exampleOffers, exampleOrders, exampleRequests } from './guestWorkspace';

// Supply display data to the existing pages without changing the application session.
const exampleView: ReturnType<typeof useStore.getState> = {
  ...useStore.getInitialState(),
  currentClient: exampleClient, requests: exampleRequests, offers: exampleOffers, orders: exampleOrders,
  clientNotifications: exampleNotifications,
  clientDataLoadState: { requests: 'ready', offers: 'ready', orders: 'ready', notifications: 'ready' } as const,
  clientDataLoadErrors: {},
};

export function useClientWorkspace() {
  const guest = useWorkspaceGuest();
  const state = useStore();
  return guest ? exampleView : state;
}
