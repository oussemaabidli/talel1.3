import React, { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useStore } from '../store/useStore';
import { API_BASE } from '../api/host';
import { centralAuthApiBase, centralAuthUrl, signOutEverywhere } from '../../../shared/unifiedAuth';

const authBase = import.meta.env.VITE_AUTH_BASE_URL || 'http://localhost:3004';
import { Avatar } from '../components/ui';
import {
  LayoutDashboard, Users, UserCheck, Store, FileText, Tag, Package,
  BarChart3, Layers, Activity, Settings, MessageSquare,
  ChevronDown, LogOut, Menu, X
} from 'lucide-react';

const navItems = [
  { to: '/admin/overview', icon: LayoutDashboard, label: "Vue d’ensemble" },
  { to: '/admin/users', icon: Users, label: "Utilisateurs" },
  { to: '/admin/clients', icon: UserCheck, label: 'Clients' },
  { to: '/admin/sellers', icon: Store, label: "Vendeurs" },
  { to: '/admin/requests', icon: FileText, label: "Demandes" },
  { to: '/admin/offers', icon: Tag, label: "Offres" },
  { to: '/admin/orders', icon: Package, label: "Commandes" },
  { to: '/admin/reports', icon: BarChart3, label: "Rapports" },
  { to: '/admin/categories', icon: Layers, label: "Catégories" },
  { to: '/admin/activity', icon: Activity, label: "Journal des vendeurs" },
  { to: '/admin/support', icon: MessageSquare, label: "Assistance client" },
  { to: '/admin/settings', icon: Settings, label: "Paramètres" },
];

export const AdminLayout: React.FC = () => {
  const { logout, addToast } = useStore();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const handleLogout = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOutEverywhere(API_BASE, 'ADMIN', centralAuthApiBase(authBase));
      logout();
      window.location.replace(centralAuthUrl(authBase));
    }
    catch (error) {
      setSigningOut(false);
      addToast('error', error instanceof Error ? `Impossible de fermer votre session sur le serveur : ${error.message}` : "Impossible de fermer votre session sur le serveur. Réessayez.");
    }
  };

  return (
    <div className="tds-workspace tds-workspace--admin min-h-screen bg-surface-secondary">
      <header className="tds-site-header">
        <div className="tds-site-header__inner">
          <NavLink to="/admin/overview" className="tds-site-brand" aria-label={"Talel, accueil de l’administration"}>TALEL</NavLink>
          <button type="button" onClick={() => setMobileMenuOpen(!mobileMenuOpen)} aria-label={mobileMenuOpen ? "Fermer le menu de navigation" : "Ouvrir le menu de navigation"} aria-expanded={mobileMenuOpen} aria-controls="admin-mobile-navigation" className="tds-site-menu sm:hidden">
            {mobileMenuOpen ? <X size={17} /> : <Menu size={17} />}<span>Menu</span>
          </button>
          <nav aria-label={"Navigation principale de l’administration"} className="tds-site-nav hidden sm:flex">
            <NavLink to="/admin/overview" className={({ isActive }) => `tds-site-nav__link${isActive ? ' is-active' : ''}`}><span className="tds-site-nav__index">01</span>{"Vue d’ensemble"}</NavLink>
            <details className={`tds-site-nav__group${location.pathname.startsWith('/admin/users') || location.pathname.startsWith('/admin/clients') || location.pathname.startsWith('/admin/sellers') ? ' is-active' : ''}`}>
              <summary><span className="tds-site-nav__index">02</span>{"Comptes"}<ChevronDown size={12} className="tds-site-nav__chevron" aria-hidden="true" /></summary>
              <div className="tds-site-submenu">{navItems.filter((item) => ['/admin/users','/admin/clients','/admin/sellers'].includes(item.to)).map((item) => <NavLink key={item.to} to={item.to}>{item.label}</NavLink>)}</div>
            </details>
            <details className={`tds-site-nav__group${['/admin/requests','/admin/offers','/admin/orders','/admin/reports'].some((path) => location.pathname.startsWith(path)) ? ' is-active' : ''}`}>
              <summary><span className="tds-site-nav__index">03</span>{"Plateforme"}<ChevronDown size={12} className="tds-site-nav__chevron" aria-hidden="true" /></summary>
              <div className="tds-site-submenu">{navItems.filter((item) => ['/admin/requests','/admin/offers','/admin/orders','/admin/reports'].includes(item.to)).map((item) => <NavLink key={item.to} to={item.to}>{item.label}</NavLink>)}</div>
            </details>
            <NavLink to="/admin/categories" className={({ isActive }) => `tds-site-nav__link${isActive ? ' is-active' : ''}`}><span className="tds-site-nav__index">04</span>{"Classification"}</NavLink>
            <NavLink to="/admin/support" className={({ isActive }) => `tds-site-nav__link${isActive ? ' is-active' : ''}`}><span className="tds-site-nav__index">05</span>{"Assistance"}</NavLink>
            <NavLink to="/admin/activity" className={({ isActive }) => `tds-site-nav__link${isActive ? ' is-active' : ''}`}>{"Journal des vendeurs"}</NavLink>
          </nav>
          <div className="tds-site-actions">
            <div className="relative">
              <button type="button" onClick={() => setProfileMenuOpen(!profileMenuOpen)} className="tds-site-profile" aria-expanded={profileMenuOpen}>
                <Avatar name="Super Admin" size="sm" /><span className="hidden lg:inline">{"Super administrateur"}</span><ChevronDown size={14} aria-hidden="true" />
              </button>
              {profileMenuOpen && <>
                <button type="button" className="fixed inset-0 z-40 cursor-default" aria-label={"Fermer le menu d’administration"} onClick={() => setProfileMenuOpen(false)} />
                <div className="tds-site-popover">
                  <NavLink to="/admin/settings" onClick={() => setProfileMenuOpen(false)}><Settings size={15} /> {"Paramètres de la plateforme"}</NavLink>
                  <button type="button" onClick={handleLogout} disabled={signingOut} aria-busy={signingOut}><LogOut size={15} /> {signingOut ? "Déconnexion…" : "Se déconnecter"}</button>
                </div>
              </>}
            </div>
          </div>
        </div>
        {mobileMenuOpen && <nav id="admin-mobile-navigation" aria-label={"Navigation d’administration"} className="tds-site-mobile-nav sm:hidden">
          {navItems.map((item, index) => <NavLink key={item.to} to={item.to} onClick={() => setMobileMenuOpen(false)} className={({ isActive }) => `tds-site-mobile-nav__link${isActive ? ' is-active' : ''}`}>
            <span className="tds-site-nav__index">{String(index + 1).padStart(2, '0')}</span>{item.label}
          </NavLink>)}
        </nav>}
      </header>
      <main className="tds-workspace__main min-h-[calc(100vh-4rem)]"><div className="page-enter"><Outlet /></div></main>
    </div>
  );
};

