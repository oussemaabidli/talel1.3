import { createRoot } from 'react-dom/client';
import './style.css';
import { AuthPage } from './page';
import { HostEmergencyRecoveryPage } from './hostEmergencyRecovery';
import { installTalelActivityHeartbeat } from '../../shared/unifiedAuth';

installTalelActivityHeartbeat(import.meta.env.VITE_API_BASE_URL || '/api/v1', '/central/activity');
createRoot(document.getElementById('root')!).render(window.location.pathname === '/host-emergency-recovery' ? <HostEmergencyRecoveryPage /> : <AuthPage />);
