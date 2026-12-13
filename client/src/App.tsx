import React, { Suspense, lazy, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useStore } from './store/useStore';
import { ToastContainer } from './components/ui';
import { ClientLayout } from './layouts/ClientLayout';
import { CLIENT_API_BASE, clientAuth, clearClientApiGetCache } from './api/client';
import { clientResourcesForPath } from './utils/clientDataLoading';
import { clientResourceLoader } from './utils/clientDataRuntime';
import { restoreClientSession } from './utils/sessionRecovery';
import { beginTalelSso, completeTalelSso, installTalelActivityHeartbeat, talelSsoCallbackPath } from '../../shared/unifiedAuth';

const authBase = import.meta.env.VITE_AUTH_BASE_URL || 'http://localhost:3004';
const appBasePath = import.meta.env.BASE_URL;
const ssoCallbackPath = talelSsoCallbackPath(appBasePath);

function CentralAuthRedirect({ mode = 'login' }: { mode?: 'login' | 'register' }) {
  const started = useRef(false);
  useEffect(() => { if (started.current) return; started.current = true; void beginTalelSso('CLIENT', authBase, { mode, role: 'CLIENT' }, appBasePath); }, [mode]);
  return <PageLoader />;
}

// Lazy load pages
const ClientDashboard = lazy(() => import('./pages/client/ClientDashboard'));
const ClientRequests = lazy(() => import('./pages/client/ClientRequests'));
const ClientRequestDetail = lazy(() => import('./pages/client/ClientRequestDetail'));
const ClientCreateRequest = lazy(() => import('./pages/client/ClientCreateRequest'));
const ClientOffers = lazy(() => import('./pages/client/ClientOffers'));
const ClientOfferDetail = lazy(() => import('./pages/client/ClientOfferDetail'));
const ClientOrders = lazy(() => import('./pages/client/ClientOrders'));
const ClientOrderDetail = lazy(() => import('./pages/client/ClientOrderDetail'));
const ClientMessages = lazy(() => import('./pages/client/ClientMessages'));
const ClientNotifications = lazy(() => import('./pages/client/ClientNotifications'));
const ClientProfile = lazy(() => import('./pages/client/ClientProfile'));
const ClientSupport = lazy(() => import('./pages/client/ClientSupport'));
const ClientSearchResults = lazy(() => import('./pages/client/ClientSearchResults'));

const PageLoader = () => (
  <div className="flex items-center justify-center h-64">
    <div className="flex flex-col items-center gap-3">
      <div className="w-8 h-8 border-3 border-accent border-t-transparent rounded-full animate-spin" />
      <p className="text-sm text-text-secondary">Loading...</p>
    </div>
  </div>
);

function ClientDataGate({ children }: { children: ReactNode }) {
  const location = useLocation();
  const authenticated = useStore((state) => state.isAuthenticated);
  const userId = useStore((state) => state.currentClient.id);
  const generation = useStore((state) => state.clientSessionGeneration);
  useEffect(() => {
    if (!authenticated || !userId) return;
    clientResourcesForPath(location.pathname).forEach((resource) => { void clientResourceLoader.load(resource); });
  }, [authenticated, userId, generation, location.pathname]);
  return <>{children}</>;
}

const App: React.FC = () => {
  const isAuthenticated = useStore((state) => state.isAuthenticated);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [sessionError, setSessionError] = useState('');
  const [checkingSession, setCheckingSession] = useState(false);
  const callbackStarted = useRef(false);
  useEffect(() => installTalelActivityHeartbeat(CLIENT_API_BASE, '/sessions/activity'), []);

  const restoreSession = useCallback(async () => {
    setCheckingSession(true);
    setSessionError('');
    setSessionChecked(false);
    const result = await restoreClientSession(() => clientAuth.me(), () => { clearClientApiGetCache(); useStore.getState().logout(); });
    if (result.kind === 'authenticated') {
      const { id, email, clientProfile }: any = result.user;
      clearClientApiGetCache();
      useStore.getState().beginClientDataLoad();
      useStore.getState().updateClient({ id, email, name: clientProfile?.name ?? '', phone: clientProfile?.phone ?? '', city: clientProfile?.city ?? '', address: clientProfile?.address ?? '', savedVehicles: clientProfile?.vehicles ?? [] });
      useStore.getState().login('client');
    } else if (result.kind === 'error') {
      setSessionError(result.message);
    }
    setSessionChecked(true);
    setCheckingSession(false);
  }, []);

  useEffect(() => {
    if (window.location.pathname === ssoCallbackPath) {
      if (callbackStarted.current) return;
      callbackStarted.current = true;
      void completeTalelSso('CLIENT', CLIENT_API_BASE).then(() => window.location.replace(appBasePath)).catch((error: unknown) => {
        setSessionError(error instanceof Error ? error.message : 'Sign-in could not be completed.');
        setSessionChecked(true);
      });
      return;
    }
    void restoreSession();
  }, [restoreSession]);

  if (sessionError) return <main className="min-h-screen grid place-items-center bg-slate-50 p-6"><section className="card max-w-lg p-6 text-center"><h1 className="text-lg font-bold">Unable to verify your session</h1><p role="alert" className="mt-2 text-sm text-text-secondary">{sessionError}</p><button className="btn-primary mt-5" disabled={checkingSession} onClick={() => void restoreSession()}>{checkingSession ? 'Checking…' : 'Retry session check'}</button></section></main>;

  return (
    <BrowserRouter>
      <ToastContainer />
      <Suspense fallback={<PageLoader />}>
        {!sessionChecked ? <PageLoader /> : <Routes>
          <Route path="/" element={isAuthenticated ? <Navigate to="/client/dashboard" /> : <CentralAuthRedirect />} />
          <Route path="/register" element={isAuthenticated ? <Navigate to="/client/dashboard" replace /> : <CentralAuthRedirect mode="register" />} />

          <Route path="/client" element={isAuthenticated ? <ClientDataGate><ClientLayout /></ClientDataGate> : <CentralAuthRedirect />}>
            <Route index element={<Navigate to="dashboard" />} />
            <Route path="dashboard" element={<ClientDashboard />} />
            <Route path="requests" element={<ClientRequests />} />
            <Route path="requests/new" element={<ClientCreateRequest />} />
            <Route path="requests/:id" element={<ClientRequestDetail />} />
            <Route path="offers" element={<ClientOffers />} />
            <Route path="offers/:id" element={<ClientOfferDetail />} />
            <Route path="orders" element={<ClientOrders />} />
            <Route path="orders/:id" element={<ClientOrderDetail />} />
            <Route path="messages" element={<ClientMessages />} />
            <Route path="notifications" element={<ClientNotifications />} />
            <Route path="profile" element={<ClientProfile />} />
            <Route path="support" element={<ClientSupport />} />
            <Route path="search" element={<ClientSearchResults />} />
          </Route>

          <Route path="*" element={<Navigate to="/" />} />
        </Routes>}
      </Suspense>
    </BrowserRouter>
  );
};

export default App;

