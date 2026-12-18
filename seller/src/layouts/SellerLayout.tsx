import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useStore } from '../store/useStore';
import { api, API_BASE_URL } from '../api/client';
import { Avatar } from '../components/ui';
import { centralAuthApiBase, centralAuthUrl, signOutEverywhere } from '../../../shared/unifiedAuth';
import {
  LayoutDashboard, FileText, Tag, Package, Box, BarChart3,
  Bell, Store, ChevronDown, LogOut, Menu, X, ShieldCheck
} from 'lucide-react';

const authBase = import.meta.env.VITE_AUTH_BASE_URL || 'http://localhost:3004';

const navItems = [
  { to: '/seller/dashboard', icon: LayoutDashboard, label: 'Overview' },
  { to: '/seller/requests', icon: FileText, label: 'Requests' },
  { to: '/seller/offers', icon: Tag, label: 'Offers' },
  { to: '/seller/orders', icon: Package, label: 'Orders' },
  { to: '/seller/inventory', icon: Box, label: 'Vehicle Makes' },
  { to: '/seller/profile', icon: Store, label: 'Shop' },
];

export const SellerLayout: React.FC<React.PropsWithChildren> = ({ children }) => {
  const { currentSeller, logout, addToast, isSellerVerified } = useStore();
  const navigate = useNavigate();
  const location = useLocation();
  const [unreadNotifs, setUnreadNotifs] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const visibleNavItems = isSellerVerified ? navItems : [
    { to: '/seller/profile', icon: Store, label: 'Profile' },
    { to: '/seller/status', icon: ShieldCheck, label: 'Verification' },
  ];
  useEffect(() => {
    api.get<{ data: unknown[] }>('/seller/notifications?unread=true').then(({ data }) => setUnreadNotifs(data.length)).catch(() => setUnreadNotifs(0));
  }, [location.pathname]);

  const handleLogout = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOutEverywhere(API_BASE_URL, 'SELLER', centralAuthApiBase(authBase));
      logout();
      window.location.replace(centralAuthUrl(authBase));
    } catch (error) {
      setSigningOut(false);
      addToast('error', error instanceof Error ? error.message : 'Could not end your Talel session. Please retry before switching workspaces.');
    }
  };

  return (
    <div className="tds-workspace tds-workspace--seller min-h-screen bg-surface-secondary">
      <header className="tds-site-header">
        <div className="tds-site-header__inner">
          <NavLink to="/seller/dashboard" className="tds-site-brand" aria-label="Talel seller home">TALEL</NavLink>
          <button type="button" onClick={() => setMobileMenuOpen(!mobileMenuOpen)} aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'} aria-expanded={mobileMenuOpen} aria-controls="seller-mobile-navigation" className="tds-site-menu sm:hidden">
            {mobileMenuOpen ? <X size={17} /> : <Menu size={17} />}<span>Menu</span>
          </button>
          <nav aria-label="Seller primary navigation" className="tds-site-nav hidden sm:flex">
            {visibleNavItems.map((item, index) => <NavLink key={item.to} to={item.to} className={({ isActive }) => `tds-site-nav__link${isActive ? ' is-active' : ''}`}>
              <span className="tds-site-nav__index">{String(index + 1).padStart(2, '0')}</span>{item.label}
            </NavLink>)}
          </nav>
          <div className="tds-site-actions">
            {isSellerVerified && <button type="button" onClick={() => navigate('/seller/notifications')} aria-label={`Notifications${unreadNotifs ? `, ${unreadNotifs} unread` : ''}`} className="tds-site-icon-button relative">
              <Bell size={17} aria-hidden="true" />{unreadNotifs > 0 && <span className="tds-notification-count">{unreadNotifs}</span>}
            </button>}
            <div className="relative">
              <button type="button" onClick={() => setProfileMenuOpen(!profileMenuOpen)} className="tds-site-profile" aria-expanded={profileMenuOpen}>
                <Avatar name={currentSeller.shopName} size="sm" /><span className="hidden lg:inline max-w-32 truncate">{currentSeller.shopName}</span><ChevronDown size={14} aria-hidden="true" />
              </button>
              {profileMenuOpen && <>
                <button type="button" className="fixed inset-0 z-40 cursor-default" aria-label="Close shop menu" onClick={() => setProfileMenuOpen(false)} />
                <div className="tds-site-popover">
                  <NavLink to="/seller/profile" onClick={() => setProfileMenuOpen(false)}><Store size={15} /> Shop profile</NavLink>
                  {isSellerVerified && <NavLink to="/seller/sales" onClick={() => setProfileMenuOpen(false)}><BarChart3 size={15} /> Sales reports</NavLink>}
                  <button type="button" onClick={handleLogout} disabled={signingOut} aria-busy={signingOut}><LogOut size={15} /> {signingOut ? 'Signing out…' : 'Sign out'}</button>
                </div>
              </>}
            </div>
            {isSellerVerified && <button type="button" onClick={() => navigate('/seller/requests')} className="tds-site-cta hidden sm:inline-flex">Create Offer +</button>}
          </div>
        </div>
        {mobileMenuOpen && <nav id="seller-mobile-navigation" aria-label="Seller navigation" className="tds-site-mobile-nav sm:hidden">
          {visibleNavItems.map((item, index) => <NavLink key={item.to} to={item.to} onClick={() => setMobileMenuOpen(false)} className={({ isActive }) => `tds-site-mobile-nav__link${isActive ? ' is-active' : ''}`}>
            <span className="tds-site-nav__index">{String(index + 1).padStart(2, '0')}</span>{item.label}
          </NavLink>)}
          {isSellerVerified && <>
            <NavLink to="/seller/notifications" onClick={() => setMobileMenuOpen(false)} className="tds-site-mobile-nav__link">Notifications {unreadNotifs > 0 && <span className="tds-nav-count">{unreadNotifs}</span>}</NavLink>
            <NavLink to="/seller/sales" onClick={() => setMobileMenuOpen(false)} className="tds-site-mobile-nav__link">Sales reports</NavLink>
            <NavLink to="/seller/requests" onClick={() => setMobileMenuOpen(false)} className="tds-site-cta">Create Offer +</NavLink>
          </>}
        </nav>}
      </header>
      <main className="tds-workspace__main min-h-[calc(100vh-4rem)]">
        <div className="page-enter">{children ?? <Outlet />}</div>
      </main>
    </div>
  );
};

