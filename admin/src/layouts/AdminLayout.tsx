import React, { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useStore } from '../store/useStore';
import { API_BASE } from '../api/host';
import { centralAuthApiBase, centralAuthUrl, signOutEverywhere } from '../../../shared/unifiedAuth';

const authBase = import.meta.env.VITE_AUTH_BASE_URL || 'http://localhost:3004';
import { Avatar } from '../components/ui';
import {
  LayoutDashboard, Users, UserCheck, Store, FileText, Tag, Package,
  CreditCard, BarChart3, Layers, Activity, Settings, MessageSquare,
  ChevronDown, LogOut, Menu, X, ShieldAlert
} from 'lucide-react';

const navItems = [
  { to: '/admin/overview', icon: LayoutDashboard, label: 'Overview' },
  { to: '/admin/users', icon: Users, label: 'Users' },
  { to: '/admin/account-reviews', icon: ShieldAlert, label: 'Account closures' },
  { to: '/admin/clients', icon: UserCheck, label: 'Clients' },
  { to: '/admin/sellers', icon: Store, label: 'Sellers' },
  { to: '/admin/requests', icon: FileText, label: 'Requests' },
  { to: '/admin/offers', icon: Tag, label: 'Offers' },
  { to: '/admin/orders', icon: Package, label: 'Orders' },
  { to: '/admin/transactions', icon: CreditCard, label: 'Transactions' },
  { to: '/admin/reports', icon: BarChart3, label: 'Reports' },
  { to: '/admin/categories', icon: Layers, label: 'Categories' },
  { to: '/admin/activity', icon: Activity, label: 'Activity Logs' },
  { to: '/admin/support', icon: MessageSquare, label: 'Client Support' },
  { to: '/admin/settings', icon: Settings, label: 'Settings' },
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
      addToast('error', error instanceof Error ? `Could not end your server session: ${error.message}` : 'Could not end your server session. Please try again.');
    }
  };

  return (
    <div className="tds-workspace tds-workspace--admin min-h-screen bg-surface-secondary">
      <header className="tds-site-header">
        <div className="tds-site-header__inner">
          <NavLink to="/admin/overview" className="tds-site-brand" aria-label="Talel operations home">TALEL</NavLink>
          <button type="button" onClick={() => setMobileMenuOpen(!mobileMenuOpen)} aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'} aria-expanded={mobileMenuOpen} aria-controls="admin-mobile-navigation" className="tds-site-menu sm:hidden">
            {mobileMenuOpen ? <X size={17} /> : <Menu size={17} />}<span>Menu</span>
          </button>
          <nav aria-label="Admin primary navigation" className="tds-site-nav hidden sm:flex">
            <NavLink to="/admin/overview" className={({ isActive }) => `tds-site-nav__link${isActive ? ' is-active' : ''}`}><span className="tds-site-nav__index">01</span>Overview</NavLink>
            <details className={`tds-site-nav__group${location.pathname.startsWith('/admin/users') || location.pathname.startsWith('/admin/clients') || location.pathname.startsWith('/admin/sellers') || location.pathname.startsWith('/admin/account-reviews') ? ' is-active' : ''}`}>
              <summary><span className="tds-site-nav__index">02</span>Accounts<ChevronDown size={12} className="tds-site-nav__chevron" aria-hidden="true" /></summary>
              <div className="tds-site-submenu">{navItems.filter((item) => ['/admin/users','/admin/account-reviews','/admin/clients','/admin/sellers'].includes(item.to)).map((item) => <NavLink key={item.to} to={item.to}>{item.label}</NavLink>)}</div>
            </details>
            <details className={`tds-site-nav__group${['/admin/requests','/admin/offers','/admin/orders','/admin/transactions','/admin/reports'].some((path) => location.pathname.startsWith(path)) ? ' is-active' : ''}`}>
              <summary><span className="tds-site-nav__index">03</span>Marketplace<ChevronDown size={12} className="tds-site-nav__chevron" aria-hidden="true" /></summary>
              <div className="tds-site-submenu">{navItems.filter((item) => ['/admin/requests','/admin/offers','/admin/orders','/admin/transactions','/admin/reports'].includes(item.to)).map((item) => <NavLink key={item.to} to={item.to}>{item.label}</NavLink>)}</div>
            </details>
            <NavLink to="/admin/categories" className={({ isActive }) => `tds-site-nav__link${isActive ? ' is-active' : ''}`}><span className="tds-site-nav__index">04</span>Taxonomy</NavLink>
            <NavLink to="/admin/support" className={({ isActive }) => `tds-site-nav__link${isActive ? ' is-active' : ''}`}><span className="tds-site-nav__index">05</span>Support</NavLink>
            <NavLink to="/admin/activity" className={({ isActive }) => `tds-site-nav__link${isActive ? ' is-active' : ''}`}>Audit Logs</NavLink>
          </nav>
          <div className="tds-site-actions">
            <div className="relative">
              <button type="button" onClick={() => setProfileMenuOpen(!profileMenuOpen)} className="tds-site-profile" aria-expanded={profileMenuOpen}>
                <Avatar name="Super Admin" size="sm" /><span className="hidden lg:inline">Super Admin</span><ChevronDown size={14} aria-hidden="true" />
              </button>
              {profileMenuOpen && <>
                <button type="button" className="fixed inset-0 z-40 cursor-default" aria-label="Close admin menu" onClick={() => setProfileMenuOpen(false)} />
                <div className="tds-site-popover">
                  <NavLink to="/admin/settings" onClick={() => setProfileMenuOpen(false)}><Settings size={15} /> Platform settings</NavLink>
                  <button type="button" onClick={handleLogout} disabled={signingOut} aria-busy={signingOut}><LogOut size={15} /> {signingOut ? 'Signing out…' : 'Sign out'}</button>
                </div>
              </>}
            </div>
          </div>
        </div>
        {mobileMenuOpen && <nav id="admin-mobile-navigation" aria-label="Admin navigation" className="tds-site-mobile-nav sm:hidden">
          {navItems.map((item, index) => <NavLink key={item.to} to={item.to} onClick={() => setMobileMenuOpen(false)} className={({ isActive }) => `tds-site-mobile-nav__link${isActive ? ' is-active' : ''}`}>
            <span className="tds-site-nav__index">{String(index + 1).padStart(2, '0')}</span>{item.label}
          </NavLink>)}
        </nav>}
      </header>
      <main className="tds-workspace__main min-h-[calc(100vh-4rem)]"><div className="page-enter"><Outlet /></div></main>
    </div>
  );
};

