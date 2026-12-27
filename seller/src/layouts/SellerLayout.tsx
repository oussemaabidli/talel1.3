import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useStore } from '../store/useStore';
import { useWorkspaceGuest } from '../../../packages/guest-exploration/src/WorkspaceGuest';
import { api, API_BASE_URL } from '../api/client';
import { Avatar } from '../components/ui';
import { centralAuthApiBase, centralAuthUrl, signOutEverywhere } from '../../../shared/unifiedAuth';
import {
  LayoutDashboard, FileText, Tag, Package, Box, BarChart3,
  Bell, Store, ChevronDown, LogOut, Menu, X
} from 'lucide-react';

const authBase = import.meta.env.VITE_AUTH_BASE_URL || 'http://localhost:3004';

const navItems = [
  { to: '/seller/dashboard', icon: LayoutDashboard, label: "Vue d’ensemble" },
  { to: '/seller/requests', icon: FileText, label: "Demandes" },
  { to: '/seller/offers', icon: Tag, label: "Offres" },
  { to: '/seller/orders', icon: Package, label: "Commandes" },
  { to: '/seller/inventory', icon: Box, label: "Marques automobiles" },
  { to: '/seller/profile', icon: Store, label: "Boutique" },
];

export const SellerLayout: React.FC<React.PropsWithChildren> = ({ children }) => {
  const guest = useWorkspaceGuest();
  const { currentSeller, logout, addToast } = useStore();
  const navigate = useNavigate();
  const location = useLocation();
  const [unreadNotifs, setUnreadNotifs] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  useEffect(() => {
    if (guest) return;
    api.get<{ data: unknown[] }>('/seller/notifications?unread=true').then(({ data }) => setUnreadNotifs(data.length)).catch(() => setUnreadNotifs(0));
  }, [location.pathname, guest]);

  const handleLogout = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOutEverywhere(API_BASE_URL, 'SELLER', centralAuthApiBase(authBase));
      logout();
      window.location.replace(centralAuthUrl(authBase));
    } catch (error) {
      setSigningOut(false);
      addToast('error', error instanceof Error ? error.message : "Impossible de fermer votre session Talel. Réessayez avant de changer d’espace.");
    }
  };

  const handleLeaveWorkspace = () => {
    if (guest) {
      window.location.assign(new URL('/', new URL(authBase, window.location.origin)).toString());
      return;
    }
    void handleLogout();
  };

  return (
    <div className="tds-workspace tds-workspace--seller min-h-screen bg-surface-secondary">
      <header className="tds-site-header">
        <div className="tds-site-header__inner">
          <NavLink to="/seller/dashboard" className="tds-site-brand" aria-label={"Talel, accueil vendeur"}>TALEL</NavLink>
          <button type="button" onClick={() => setMobileMenuOpen(!mobileMenuOpen)} aria-label={mobileMenuOpen ? "Fermer le menu de navigation" : "Ouvrir le menu de navigation"} aria-expanded={mobileMenuOpen} aria-controls="seller-mobile-navigation" className="tds-site-menu sm:hidden">
            {mobileMenuOpen ? <X size={17} /> : <Menu size={17} />}<span>Menu</span>
          </button>
          <nav aria-label={"Navigation principale du vendeur"} className="tds-site-nav hidden sm:flex">
            {navItems.map((item, index) => <NavLink key={item.to} to={item.to} className={({ isActive }) => `tds-site-nav__link${isActive ? ' is-active' : ''}`}>
              <span className="tds-site-nav__index">{String(index + 1).padStart(2, '0')}</span>{item.label}
            </NavLink>)}
          </nav>
          <div className="tds-site-actions">
            <button type="button" onClick={() => navigate('/seller/notifications')} aria-label={`Notifications${unreadNotifs ? `, ${unreadNotifs} non lues` : ''}`} className="tds-site-icon-button relative">
              <Bell size={17} aria-hidden="true" />{unreadNotifs > 0 && <span className="tds-notification-count">{unreadNotifs}</span>}
            </button>
            <div className="relative">
              <button type="button" onClick={() => setProfileMenuOpen(!profileMenuOpen)} className="tds-site-profile" aria-expanded={profileMenuOpen}>
                <Avatar name={guest ? 'Atelier du Lac' : currentSeller.shopName} size="sm" /><span className="hidden lg:inline max-w-32 truncate">{guest ? 'Mode découverte' : currentSeller.shopName}</span><ChevronDown size={14} aria-hidden="true" />
              </button>
              {profileMenuOpen && <>
                <button type="button" className="fixed inset-0 z-40 cursor-default" aria-label={"Fermer le menu de la boutique"} onClick={() => setProfileMenuOpen(false)} />
                <div className="tds-site-popover">
                  <NavLink to="/seller/profile" onClick={() => setProfileMenuOpen(false)}><Store size={15} /> {"Profil de la boutique"}</NavLink>
                  <NavLink to="/seller/sales" onClick={() => setProfileMenuOpen(false)}><BarChart3 size={15} /> {"Rapports des ventes"}</NavLink>
                  {guest?.otherExplorer && <a href={guest.otherExplorer}>Explorer en tant que client</a>}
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
            <button type="button" onClick={() => navigate('/seller/requests')} className="tds-site-cta hidden sm:inline-flex">{"Créer une offre +"}</button>
          </div>
        </div>
        {mobileMenuOpen && <nav id="seller-mobile-navigation" aria-label={"Navigation vendeur"} className="tds-site-mobile-nav sm:hidden">
          {navItems.map((item, index) => <NavLink key={item.to} to={item.to} onClick={() => setMobileMenuOpen(false)} className={({ isActive }) => `tds-site-mobile-nav__link${isActive ? ' is-active' : ''}`}>
            <span className="tds-site-nav__index">{String(index + 1).padStart(2, '0')}</span>{item.label}
          </NavLink>)}
          <NavLink to="/seller/notifications" onClick={() => setMobileMenuOpen(false)} className="tds-site-mobile-nav__link">Notifications {unreadNotifs > 0 && <span className="tds-nav-count">{unreadNotifs}</span>}</NavLink>
          <NavLink to="/seller/sales" onClick={() => setMobileMenuOpen(false)} className="tds-site-mobile-nav__link">{"Rapports des ventes"}</NavLink>
          <NavLink to="/seller/requests" onClick={() => setMobileMenuOpen(false)} className="tds-site-cta">{"Créer une offre +"}</NavLink>
        </nav>}
      </header>
      <main className="tds-workspace__main min-h-[calc(100vh-4rem)]">
        <div className="page-enter">{children ?? <Outlet />}</div>
      </main>
    </div>
  );
};

