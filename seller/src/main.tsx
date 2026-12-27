import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import '@talel/design-system/styles.css'
import './index.css'
import App from './App.tsx'
import { isGuestRoute } from '../../packages/guest-exploration/src/content'

const SellerGuestWorkspace = lazy(() => import('./SellerGuestWorkspace'))
const appBase = import.meta.env.BASE_URL
const discovery = isGuestRoute(window.location.pathname, appBase)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {discovery ? <Suspense fallback={<p role="status" className="p-6">Chargement…</p>}>
      <SellerGuestWorkspace appBase={appBase}
        authBase={import.meta.env.VITE_AUTH_BASE_URL || 'http://localhost:3004'} />
    </Suspense> : <App />}
  </StrictMode>,
)

