import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { WorkspaceGuestProvider } from '../../packages/guest-exploration/src/WorkspaceGuest';
import { discoveryBase } from '../../packages/guest-exploration/src/content';
import { Modal } from './components/ui';
import { SellerLayout } from './layouts/SellerLayout';
import SellerDashboard from './pages/seller/SellerDashboard';
import SellerRequests from './pages/seller/SellerRequests';
import SellerRequestDetail from './pages/seller/SellerRequestDetail';
import SellerCreateOffer from './pages/seller/SellerCreateOffer';
import SellerOffers from './pages/seller/SellerOffers';
import SellerOrders from './pages/seller/SellerOrders';
import SellerOrderDetail from './pages/seller/SellerOrderDetail';
import SellerInventory from './pages/seller/SellerInventory';
import SellerSales from './pages/seller/SellerSales';
import SellerNotifications from './pages/seller/SellerNotifications';
import SellerProfile from './pages/seller/SellerProfile';

function PreviousDiscoveryLink() {
  const { pathname } = useLocation();
  const [, section, id] = pathname.split('/');
  const destinations: Record<string, string> = {
    dashboard: 'dashboard', demandes: 'requests', offres: 'offers', commandes: 'orders',
    notifications: 'notifications', profil: 'profile', stock: 'inventory', documents: 'profile', parametres: 'profile',
  };
  const destination = destinations[section];
  const examples: Record<string, string> = { freinage: 'EX-101', filtration: 'EX-102', suspension: 'EX-103' };
  const detail = id && section === 'demandes' ? examples[id] : id && section === 'commandes' ? 'EX-C1' : '';
  return <Navigate replace to={destination ? '/seller/' + destination + (detail ? '/' + detail : '') : '/seller/dashboard'} />;
}

export default function SellerGuestWorkspace({ appBase, authBase }: { appBase: string; authBase: string }) {
  const otherExplorer = import.meta.env.VITE_CLIENT_EXPLORER_URL ||
    (appBase !== '/' ? '/client/decouvrir' : window.location.port === '3002'
      ? `${window.location.protocol}//${window.location.hostname}:3001/decouvrir` : '/client/decouvrir');
  return <BrowserRouter basename={discoveryBase(appBase)}>
    <WorkspaceGuestProvider role="seller" authBase={authBase} otherExplorer={otherExplorer} Modal={Modal}>
      <Routes>
        <Route path="/seller" element={<SellerLayout />}>
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<SellerDashboard />} />
          <Route path="requests" element={<SellerRequests />} />
          <Route path="requests/:id" element={<SellerRequestDetail />} />
          <Route path="requests/:id/offer" element={<SellerCreateOffer />} />
          <Route path="offers" element={<SellerOffers />} />
          <Route path="orders" element={<SellerOrders />} />
          <Route path="orders/:id" element={<SellerOrderDetail />} />
          <Route path="inventory" element={<SellerInventory />} />
          <Route path="sales" element={<SellerSales />} />
          <Route path="notifications" element={<SellerNotifications />} />
          <Route path="profile" element={<SellerProfile />} />
        </Route>
        <Route path="*" element={<PreviousDiscoveryLink />} />
      </Routes>
    </WorkspaceGuestProvider>
  </BrowserRouter>;
}
