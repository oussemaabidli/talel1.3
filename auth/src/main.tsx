import { createRoot } from 'react-dom/client';
import './style.css';
import { AuthPage } from './page';
import { HostEmergencyRecoveryPage } from './hostEmergencyRecovery';
import { LandingPage } from './landing/LandingPage';
import { installTalelActivityHeartbeat } from '../../shared/unifiedAuth';

const isLanding = window.location.pathname === '/' && !window.location.search;

if (isLanding) {
  document.documentElement.lang = 'fr';
  document.title = 'Talel · Plateforme tunisienne de pièces automobiles';
} else {
  installTalelActivityHeartbeat(import.meta.env.VITE_API_BASE_URL || '/api/v1', '/central/activity');
}

createRoot(document.getElementById('root')!).render(
  isLanding ? <LandingPage /> :
    window.location.pathname === '/host-emergency-recovery' ? <HostEmergencyRecoveryPage /> : <AuthPage />,
);
