import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useClientWorkspace as useStore } from '../data/useClientWorkspace';
import { useWorkspaceGuest } from '../../../packages/guest-exploration/src/WorkspaceGuest';
import { CLIENT_API_BASE, clearClientApiGetCache } from '../api/client';
import { finishClientLogout } from '../utils/sessionLogout';
import { Avatar } from '../components/ui';
import { GlobalSearch } from '../components/GlobalSearch';
import { centralAuthApiBase, centralAuthUrl, signOutEverywhere } from '../../../shared/unifiedAuth';
import {
  LayoutDashboard, FileText, Tag, Package,
  Bell, User, Search, ChevronDown, LogOut, Menu, X, LifeBuoy
} from 'lucide-react';

const authBase = import.meta.env.VITE_AUTH_BASE_URL || 'http://localhost:3004';

const navItems = [
  { to: '/client/dashboard', icon: LayoutDashboard, label: "Vue d’ensemble" },
  { to: '/client/requests', icon: FileText, label: "Demandes" },
  { to: '/client/offers', icon: Tag, label: "Offres" },
  { to: '/client/orders', icon: Package, label: "Commandes" },
  { to: '/client/profile', icon: User, label: 'Garage' },
];

export const ClientLayout: React.FC = () => {
  const guest = useWorkspaceGuest();
  const { currentClient, clientNotifications, logout, addToast } = useStore();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const unreadNotifs = clientNotifications.filter(n => !n.isRead).length;

  const handleLogout = async () => {
    if (signingOut) return;
    setSigningOut(true);
    await finishClientLogout(
      () => signOutEverywhere(CLIENT_API_BASE, 'CLIENT', centralAuthApiBase(authBase)),
      () => { clearClientApiGetCache(); logout(); },
      () => window.location.replace(centralAuthUrl(authBase)),
      (message) => { setSigningOut(false); addToast('error', message); },
    );
  };

  const handleLeaveWorkspace = () => {
    if (guest) {
      window.location.assign(new URL('/', new URL(authBase, window.location.origin)).toString());
      return;
    }
    void handleLogout();
  };

  return (
    <div className="tds-workspace tds-workspace--client min-h-screen bg-surface-secondary">
      <header className="tds-site-header">
        <div className="tds-site-header__inner">
          <NavLink to="/client/dashboard" className="tds-site-brand" aria-label={"Talel, accueil"}>TALEL</NavLink>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="tds-site-menu sm:hidden"
            aria-label={mobileMenuOpen ? "Fermer le menu de navigation" : "Ouvrir le menu de navigation"}
            aria-expanded={mobileMenuOpen}
            aria-controls="client-mobile-navigation"
          >
            {mobileMenuOpen ? <X size={17} /> : <Menu size={17} />}<span>Menu</span>
          </button>
          <nav aria-label={"Navigation principale du client"} className="tds-site-nav hidden sm:flex">
            {navItems.map((item, index) => (
              <NavLink key={item.to} to={item.to} className={({ isActive }) => `tds-site-nav__link${isActive ? ' is-active' : ''}`}>
                <span className="tds-site-nav__index">{String(index + 1).padStart(2, '0')}</span>{item.label}
              </NavLink>
            ))}
          </nav>
          <div className="tds-site-actions">
            <div className="hidden xl:block w-52"><GlobalSearch /></div>
            <button type="button" onClick={() => navigate('/client/search')} aria-label={"Rechercher dans votre activité Talel"} className="tds-site-icon-button hidden sm:inline-flex xl:hidden"><Search size={17} aria-hidden="true" /></button>
            <button type="button" onClick={() => navigate('/client/notifications')} aria-label={`Notifications${unreadNotifs ? `, ${unreadNotifs} non lues` : ''}`} className="tds-site-icon-button relative">
              <Bell size={17} aria-hidden="true" />{unreadNotifs > 0 && <span className="tds-notification-count">{unreadNotifs}</span>}
            </button>
            <div className="relative">
              <button type="button" onClick={() => setProfileMenuOpen(!profileMenuOpen)} className="tds-site-profile" aria-expanded={profileMenuOpen}>
                <Avatar name={currentClient.name} size="sm" />
                <span className="hidden lg:inline max-w-32 truncate">{guest ? 'Mode découverte' : currentClient.name}</span><ChevronDown size={14} aria-hidden="true" />
              </button>
              {profileMenuOpen && <>
                <button type="button" className="fixed inset-0 z-40 cursor-default" aria-label={"Fermer le menu du profil"} onClick={() => setProfileMenuOpen(false)} />
                <div className="tds-site-popover">
                  <NavLink to="/client/profile" onClick={() => setProfileMenuOpen(false)}><User size={15} /> {"Profil et garage"}</NavLink>
                  <NavLink to="/client/support" onClick={() => setProfileMenuOpen(false)}><LifeBuoy size={15} /> {"Assistance Talel"}</NavLink>
                  {guest?.otherExplorer && <a href={guest.otherExplorer}>Explorer en tant que vendeur</a>}
                  {guest ? <button type="button" onClick={() => guest.ask('general')}><LogOut size={15} /> Se connecter</button> :
                    <button type="button" onClick={handleLogout} disabled={signingOut} aria-busy={signingOut}><LogOut size={15} /> {signingOut ? "Déconnexion…" : "Se déconnecter"}</button>}
                </div>
              </>}
            </div>
            <button type="button" onClick={handleLeaveWorkspace} disabled={signingOut} aria-busy={signingOut}
              aria-label={signingOut ? 'Déconnexion en cours' : 'Se déconnecter et revenir à l’accueil'}
              title="Se déconnecter et revenir à l’accueil" className="tds-site-icon-button">
              <LogOut size={17} aria-hidden="true" /><span className="hidden xl:inline">{signingOut ? 'Déconnexion…' : 'Se déconnecter'}</span>
            </button>
            <button type="button" onClick={() => navigate('/client/requests/new')} className="tds-site-cta hidden sm:inline-flex">{"Nouvelle demande +"}</button>
          </div>
        </div>
        {mobileMenuOpen && <nav id="client-mobile-navigation" aria-label={"Navigation client"} className="tds-site-mobile-nav sm:hidden">
          {navItems.map((item, index) => <NavLink key={item.to} to={item.to} onClick={() => setMobileMenuOpen(false)} className={({ isActive }) => `tds-site-mobile-nav__link${isActive ? ' is-active' : ''}`}>
            <span className="tds-site-nav__index">{String(index + 1).padStart(2, '0')}</span>{item.label}
          </NavLink>)}
          <NavLink to="/client/notifications" onClick={() => setMobileMenuOpen(false)} className="tds-site-mobile-nav__link"><span className="tds-site-nav__index">06</span>Notifications {unreadNotifs > 0 && <span className="tds-nav-count">{unreadNotifs}</span>}</NavLink>
          <NavLink to="/client/support" onClick={() => setMobileMenuOpen(false)} className="tds-site-mobile-nav__link"><span className="tds-site-nav__index">07</span>{"Assistance"}</NavLink>
          <NavLink to="/client/requests/new" onClick={() => setMobileMenuOpen(false)} className="tds-site-cta">{"Nouvelle demande +"}</NavLink>
        </nav>}
      </header>
      <main className="tds-workspace__main min-h-[calc(100vh-4rem)]">
        <div className="page-enter"><Outlet /></div>
      </main>
    </div>
  );
};

