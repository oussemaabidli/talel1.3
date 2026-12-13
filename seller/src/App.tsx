import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useStore } from './store/useStore';
import { ToastContainer } from './components/ui';
import { SellerLayout } from './layouts/SellerLayout';
import { api, API_BASE_URL } from './api/client';
import { beginTalelSso, completeTalelSso, installTalelActivityHeartbeat, talelSsoCallbackPath } from '../../shared/unifiedAuth';

const authBase = import.meta.env.VITE_AUTH_BASE_URL || 'http://localhost:3004';
const appBasePath = import.meta.env.BASE_URL;
const ssoCallbackPath = talelSsoCallbackPath(appBasePath);

// Lazy load pages
const SellerStatusPage = lazy(() => import('./pages/SellerStatusPage'));
const SellerDashboard = lazy(() => import('./pages/seller/SellerDashboard'));
const SellerRequests = lazy(() => import('./pages/seller/SellerRequests'));
const SellerRequestDetail = lazy(() => import('./pages/seller/SellerRequestDetail'));
const SellerCreateOffer = lazy(() => import('./pages/seller/SellerCreateOffer'));
const SellerOffers = lazy(() => import('./pages/seller/SellerOffers'));
const SellerOrders = lazy(() => import('./pages/seller/SellerOrders'));
const SellerOrderDetail = lazy(() => import('./pages/seller/SellerOrderDetail'));
const SellerInventory = lazy(() => import('./pages/seller/SellerInventory'));
const SellerSales = lazy(() => import('./pages/seller/SellerSales'));
const SellerMessages = lazy(() => import('./pages/seller/SellerMessages'));
const SellerNotifications = lazy(() => import('./pages/seller/SellerNotifications'));
const SellerProfile = lazy(() => import('./pages/seller/SellerProfile'));

const PageLoader = () => (
  <div className="flex items-center justify-center h-64">
    <div className="flex flex-col items-center gap-3">
      <div className="w-8 h-8 border-3 border-accent border-t-transparent rounded-full animate-spin" />
      <p className="text-sm text-text-secondary">Loading...</p>
    </div>
  </div>
);

function CentralAuthRedirect({ mode = 'login' }: { mode?: 'login' | 'register' }) {
  const started = useRef(false);
  useEffect(() => { if (started.current) return; started.current = true; void beginTalelSso('SELLER', authBase, { mode, role: 'SELLER' }, appBasePath); }, [mode]);
  return <PageLoader />;
}

const AppRoutes: React.FC = () => {
  const { isAuthenticated, isSellerVerified, login, logout, updateSeller } = useStore();
  const [authChecked, setAuthChecked] = useState(false);
  const [ssoError, setSsoError] = useState('');
  const callbackStarted = useRef(false);
  useEffect(() => installTalelActivityHeartbeat(API_BASE_URL, '/sessions/activity'), []);

  useEffect(() => {
    if (window.location.pathname === ssoCallbackPath) {
      if (callbackStarted.current) return;
      callbackStarted.current = true;
      void completeTalelSso('SELLER', API_BASE_URL).then(() => window.location.replace(appBasePath))
        .catch((error: unknown) => { setSsoError(error instanceof Error ? error.message : 'Sign-in could not be completed.'); setAuthChecked(true); });
      return;
    }
    let active = true;
    api.get<{ data: { id: string; email: string; profile?: { name: string; shopName: string; description: string; address: string | null; city: string | null; specialties: string[]; verificationStatus?: string } | null } }>('/auth/me')
      .then(({ data }) => {
        if (active) {
          login('seller', data.profile?.verificationStatus === 'approved' || data.profile?.verificationStatus === 'verified');
          if (data.profile) {
            updateSeller({
              id: data.id,
              name: data.profile.name,
              email: data.email,
              shopName: data.profile.shopName,
              shopDescription: data.profile.description,
              address: data.profile.address || '',
              city: data.profile.city || '',
              specialties: data.profile.specialties,
              isVerified: data.profile.verificationStatus === 'approved' || data.profile.verificationStatus === 'verified'
            });
          }
        }
      })
      .catch((error: unknown) => {
        // Only logout on 401 (invalid/expired session). Any other error (500, network down)
        // should not force a logout — the session may still be valid.
        if (active && (error as { status?: number })?.status === 401) logout();
      })
      .finally(() => {
        if (active) setAuthChecked(true);
      });
    return () => { active = false; };
  }, [login, logout, updateSeller]);

  if (ssoError) return <main className="grid min-h-screen place-items-center p-6"><section role="alert" className="max-w-md rounded-xl border border-border bg-white p-6 text-center shadow-sm"><h1 className="text-lg font-semibold">Sign-in could not be completed</h1><p className="mt-2 text-sm text-slate-600">{ssoError}</p><button className="btn-primary mt-5" onClick={() => window.location.assign('/')}>Try again</button></section></main>;

  if (!authChecked) return <PageLoader />;

  return (
    <Routes>
      <Route path="/" element={
        isAuthenticated ? <Navigate to={isSellerVerified ? '/seller/dashboard' : '/seller/status'} replace /> : <CentralAuthRedirect />
      } />
      <Route path="/register" element={isAuthenticated ? <Navigate to={isSellerVerified ? '/seller/dashboard' : '/seller/status'} replace /> : <CentralAuthRedirect mode="register" />} />
      <Route path="/seller/status" element={<SellerStatusPage />} />

      <Route path="/seller" element={isAuthenticated ? isSellerVerified ? <SellerLayout /> : <Navigate to="/seller/status" replace /> : <CentralAuthRedirect />}>
        <Route index element={<Navigate to="dashboard" />} />
        <Route path="dashboard" element={<SellerDashboard />} />
        <Route path="requests" element={<SellerRequests />} />
        <Route path="requests/:id" element={<SellerRequestDetail />} />
        <Route path="requests/:id/offer" element={<SellerCreateOffer />} />
        <Route path="offers" element={<SellerOffers />} />
        <Route path="orders" element={<SellerOrders />} />
        <Route path="orders/:id" element={<SellerOrderDetail />} />
        <Route path="inventory" element={<SellerInventory />} />
        <Route path="sales" element={<SellerSales />} />
        <Route path="messages" element={<SellerMessages />} />
        <Route path="notifications" element={<SellerNotifications />} />
        <Route path="profile" element={<SellerProfile />} />
      </Route>

      <Route path="*" element={<Navigate to="/" />} />
    </Routes>
  );
};

const App: React.FC = () => (
  <BrowserRouter>
    <ToastContainer />
    <Suspense fallback={<PageLoader />}><AppRoutes /></Suspense>
  </BrowserRouter>
);

export default App;

