import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useStore } from './store/useStore';
import { ToastContainer } from './components/ui';
import HostStepUpPrompt from './components/HostStepUpPrompt';
import { AdminLayout } from './layouts/AdminLayout';
import { HostApiError, hostApi, hydrateHostStore } from './api/host';
import { API_BASE } from './api/host';
import { beginTalelSso, completeTalelSso, installTalelActivityHeartbeat, talelSsoCallbackPath } from '../../shared/unifiedAuth';

const authBase = import.meta.env.VITE_AUTH_BASE_URL || 'http://localhost:3004';
const appBasePath = import.meta.env.BASE_URL;
const ssoCallbackPath = talelSsoCallbackPath(appBasePath);

// Lazy load pages
const HostOverview = lazy(() => import('./pages/admin/HostOverview'));
const HostUsers = lazy(() => import('./pages/admin/HostUsers'));
const HostAccountReviews = lazy(() => import('./pages/admin/HostAccountReviews'));
const HostClients = lazy(() => import('./pages/admin/HostClients'));
const HostSellers = lazy(() => import('./pages/admin/HostSellers'));
const HostRequests = lazy(() => import('./pages/admin/HostRequests'));
const HostOffers = lazy(() => import('./pages/admin/HostOffers'));
const HostOrders = lazy(() => import('./pages/admin/HostOrders'));
const HostTransactions = lazy(() => import('./pages/admin/HostTransactions'));
const HostReports = lazy(() => import('./pages/admin/HostReports'));
const HostCategories = lazy(() => import('./pages/admin/HostCategories'));
const HostActivity = lazy(() => import('./pages/admin/HostActivity'));
const HostSettings = lazy(() => import('./pages/admin/HostSettings'));
const HostSupport = lazy(() => import('./pages/admin/HostSupport'));

const PageLoader = () => (
  <div className="flex items-center justify-center h-64">
    <div className="flex flex-col items-center gap-3">
      <div className="w-8 h-8 border-3 border-accent border-t-transparent rounded-full animate-spin" />
      <p className="text-sm text-text-secondary">Loading...</p>
    </div>
  </div>
);

function CentralAuthRedirect() {
  const started = useRef(false);
  useEffect(() => { if (started.current) return; started.current = true; void beginTalelSso('ADMIN', authBase, {}, appBasePath); }, []);
  return <PageLoader />;
}

const App: React.FC = () => {
  const { isAuthenticated } = useStore();
  const [authReady, setAuthReady] = useState(false);
  const [sessionError, setSessionError] = useState('');
  const [sessionCheckAttempt, setSessionCheckAttempt] = useState(0);
  const [ssoError, setSsoError] = useState('');
  const callbackStarted = useRef(false);
  useEffect(() => installTalelActivityHeartbeat(API_BASE, '/sessions/activity'), []);

  useEffect(() => {
    if (window.location.pathname === ssoCallbackPath) {
      if (callbackStarted.current) return;
      callbackStarted.current = true;
      void completeTalelSso('ADMIN', API_BASE).then(() => window.location.replace(appBasePath))
        .catch((error: unknown) => { setSsoError(error instanceof Error ? error.message : 'Sign-in could not be completed.'); setAuthReady(true); });
      return;
    }
    let mounted = true;
    hostApi('/host/auth/me').then(async () => {
      await hydrateHostStore();
      if (mounted) useStore.getState().login('host');
    }).catch((error: unknown) => {
      if (!mounted) return;
      if (error instanceof HostApiError && error.status === 401) {
        useStore.getState().logout();
        setSessionError('');
      } else {
        setSessionError('Talel could not check your Host session. Check your connection and try again.');
      }
    }).finally(() => { if (mounted) setAuthReady(true); });
    return () => { mounted = false; };
  }, [sessionCheckAttempt]);

  if (ssoError) return <main className="grid min-h-screen place-items-center p-6"><section role="alert" className="max-w-md rounded-xl border border-border bg-white p-6 text-center shadow-sm"><h1 className="text-lg font-semibold">Host sign-in could not be completed</h1><p className="mt-2 text-sm text-slate-600">{ssoError}</p><button className="btn-primary mt-5" onClick={() => window.location.assign('/')}>Try again</button></section></main>;

  return (
    <BrowserRouter>
      <ToastContainer />
      <HostStepUpPrompt />
      <Suspense fallback={<PageLoader />}>
        {!authReady ? <PageLoader /> : null}
        {authReady && sessionError ? (
          <main className="grid min-h-screen place-items-center p-6">
            <section role="alert" className="max-w-md rounded-xl border border-border bg-white p-6 text-center shadow-sm">
              <h1 className="text-lg font-semibold text-slate-900">Host session unavailable</h1>
              <p className="mt-2 text-sm text-slate-600">{sessionError}</p>
              <button
                type="button"
                className="btn-primary mt-5"
                onClick={() => {
                  setAuthReady(false);
                  setSessionError('');
                  setSessionCheckAttempt((attempt) => attempt + 1);
                }}
              >
                Try again
              </button>
            </section>
          </main>
        ) : null}
        {authReady && !sessionError && <Routes>
          <Route path="/" element={
            isAuthenticated ? <Navigate to="/admin/overview" /> : <CentralAuthRedirect />
          } />

          <Route path="/admin" element={isAuthenticated ? <AdminLayout /> : <CentralAuthRedirect />}>
            <Route index element={<Navigate to="overview" />} />
            <Route path="overview" element={<HostOverview />} />
            <Route path="users" element={<HostUsers />} />
            <Route path="account-reviews" element={<HostAccountReviews />} />
            <Route path="clients" element={<HostClients />} />
            <Route path="sellers" element={<HostSellers />} />
            <Route path="requests" element={<HostRequests />} />
            <Route path="offers" element={<HostOffers />} />
            <Route path="orders" element={<HostOrders />} />
            <Route path="transactions" element={<HostTransactions />} />
            <Route path="reports" element={<HostReports />} />
            <Route path="categories" element={<HostCategories />} />
            <Route path="activity" element={<HostActivity />} />
            <Route path="settings" element={<HostSettings />} />
            <Route path="support" element={<HostSupport />} />
          </Route>

          <Route path="*" element={<Navigate to="/" />} />
        </Routes>}
      </Suspense>
    </BrowserRouter>
  );
};

export default App;

