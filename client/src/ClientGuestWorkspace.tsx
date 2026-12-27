import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { WorkspaceGuestProvider } from '../../packages/guest-exploration/src/WorkspaceGuest';
import { discoveryBase } from '../../packages/guest-exploration/src/content';
import { Modal } from './components/ui';
import { ClientLayout } from './layouts/ClientLayout';
import ClientDashboard from './pages/client/ClientDashboard';
import ClientRequests from './pages/client/ClientRequests';
import ClientRequestDetail from './pages/client/ClientRequestDetail';
import ClientCreateRequest from './pages/client/ClientCreateRequest';
import ClientOffers from './pages/client/ClientOffers';
import ClientOfferDetail from './pages/client/ClientOfferDetail';
import ClientOrders from './pages/client/ClientOrders';
import ClientOrderDetail from './pages/client/ClientOrderDetail';
import ClientNotifications from './pages/client/ClientNotifications';
import ClientProfile from './pages/client/ClientProfile';
import ClientSupport from './pages/client/ClientSupport';
import ClientSearchResults from './pages/client/ClientSearchResults';

function PreviousDiscoveryLink() {
  const { pathname } = useLocation();
  const [, section, id] = pathname.split('/');
  const destinations: Record<string, string> = {
    dashboard: 'dashboard', demandes: 'requests', offres: 'offers', commandes: 'orders',
    notifications: 'notifications', profil: 'profile', assistance: 'support', 'nouvelle-demande': 'requests/new',
  };
  const destination = destinations[section];
  const examples: Record<string, string> = { freinage: 'EX-101', filtration: 'EX-102', suspension: 'EX-103' };
  const detailId = id && (section === 'offres' ? (id === 'freinage' ? 'EX-O1' : 'EX-O3') :
    section === 'commandes' ? 'EX-C1' : examples[id]);
  return <Navigate replace to={destination ? '/client/' + destination + (detailId ? '/' + detailId : '') : '/client/dashboard'} />;
}

export default function ClientGuestWorkspace({ appBase, authBase }: { appBase: string; authBase: string }) {
  const otherExplorer = import.meta.env.VITE_SELLER_EXPLORER_URL ||
    (appBase !== '/' ? '/seller/decouvrir' : window.location.port === '3001'
      ? `${window.location.protocol}//${window.location.hostname}:3002/decouvrir` : '/seller/decouvrir');
  return <BrowserRouter basename={discoveryBase(appBase)}>
    <WorkspaceGuestProvider role="client" authBase={authBase} otherExplorer={otherExplorer} Modal={Modal}>
      <Routes>
        <Route path="/client" element={<ClientLayout />}>
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<ClientDashboard />} />
          <Route path="requests" element={<ClientRequests />} />
          <Route path="requests/new" element={<ClientCreateRequest />} />
          <Route path="requests/:id" element={<ClientRequestDetail />} />
          <Route path="offers" element={<ClientOffers />} />
          <Route path="offers/:id" element={<ClientOfferDetail />} />
          <Route path="orders" element={<ClientOrders />} />
          <Route path="orders/:id" element={<ClientOrderDetail />} />
          <Route path="notifications" element={<ClientNotifications />} />
          <Route path="profile" element={<ClientProfile />} />
          <Route path="support" element={<ClientSupport />} />
          <Route path="search" element={<ClientSearchResults />} />
        </Route>
        <Route path="*" element={<PreviousDiscoveryLink />} />
      </Routes>
    </WorkspaceGuestProvider>
  </BrowserRouter>;
}
