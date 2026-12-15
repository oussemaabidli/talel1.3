import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useStore } from '../store/useStore';
import { CLIENT_API_BASE, clearClientApiGetCache } from '../api/client';
import { finishClientLogout } from '../utils/sessionLogout';
import { Avatar } from '../components/ui';
import { GlobalSearch } from '../components/GlobalSearch';
import { centralAuthApiBase, centralAuthUrl, signOutEverywhere } from '../../../shared/unifiedAuth';
import {
  LayoutDashboard, FileText, Tag, Package, MessageSquare,
  Bell, User, Search, ChevronDown, LogOut, Menu, X, LifeBuoy
} from 'lucide-react';

const authBase = import.meta.env.VITE_AUTH_BASE_URL || 'http://localhost:3004';

const navItems = [
  { to: '/client/dashboard', icon: LayoutDashboard, label: 'Overview' },
  { to: '/client/requests', icon: FileText, label: 'Requests' },
  { to: '/client/offers', icon: Tag, label: 'Offers' },
  { to: '/client/orders', icon: Package, label: 'Orders' },
  { to: '/client/messages', icon: MessageSquare, label: 'Messages' },
  { to: '/client/profile', icon: User, label: 'Garage' },
];

export const ClientLayout: React.FC = () => {
  const { currentClient, clientNotifications, conversations, logout, addToast } = useStore();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const unreadNotifs = clientNotifications.filter(n => !n.isRead).length;
  const unreadMessages = conversations.filter(c =>
    c.participants.some(p => p.id === currentClient.id) && c.unreadCount > 0
  ).length;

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

  return (
    <div className="tds-workspace tds-workspace--client min-h-screen bg-surface-secondary">
      <header className="tds-site-header">
        <div className="tds-site-header__inner">
          <NavLink to="/client/dashboard" className="tds-site-brand" aria-label="Talel home">TALEL</NavLink>
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="tds-site-menu sm:hidden"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            aria-controls="client-mobile-navigation"
          >
            {mobileMenuOpen ? <X size={17} /> : <Menu size={17} />}<span>Menu</span>
          </button>
          <nav aria-label="Client primary navigation" className="tds-site-nav hidden sm:flex">
            {navItems.map((item, index) => (
              <NavLink key={item.to} to={item.to} className={({ isActive }) => `tds-site-nav__link${isActive ? ' is-active' : ''}`}>
                <span className="tds-site-nav__index">{String(index + 1).padStart(2, '0')}</span>{item.label}
                {item.label === 'Messages' && unreadMessages > 0 && <span className="tds-nav-count">{unreadMessages}</span>}
              </NavLink>
            ))}
          </nav>
          <div className="tds-site-actions">
            <div className="hidden xl:block w-52"><GlobalSearch /></div>
            <button type="button" onClick={() => navigate('/client/search')} aria-label="Search your Talel activity" className="tds-site-icon-button hidden sm:inline-flex xl:hidden"><Search size={17} aria-hidden="true" /></button>
            <button type="button" onClick={() => navigate('/client/notifications')} aria-label={`Notifications${unreadNotifs ? `, ${unreadNotifs} unread` : ''}`} className="tds-site-icon-button relative">
              <Bell size={17} aria-hidden="true" />{unreadNotifs > 0 && <span className="tds-notification-count">{unreadNotifs}</span>}
            </button>
            <div className="relative">
              <button type="button" onClick={() => setProfileMenuOpen(!profileMenuOpen)} className="tds-site-profile" aria-expanded={profileMenuOpen}>
                <Avatar name={currentClient.name} size="sm" />
                <span className="hidden lg:inline max-w-32 truncate">{currentClient.name}</span><ChevronDown size={14} aria-hidden="true" />
              </button>
              {profileMenuOpen && <>
                <button type="button" className="fixed inset-0 z-40 cursor-default" aria-label="Close profile menu" onClick={() => setProfileMenuOpen(false)} />
                <div className="tds-site-popover">
                  <NavLink to="/client/profile" onClick={() => setProfileMenuOpen(false)}><User size={15} /> Profile &amp; garage</NavLink>
                  <NavLink to="/client/support" onClick={() => setProfileMenuOpen(false)}><LifeBuoy size={15} /> Talel support</NavLink>
                  <button type="button" onClick={handleLogout} disabled={signingOut} aria-busy={signingOut}><LogOut size={15} /> {signingOut ? 'Signing out…' : 'Sign out'}</button>
                </div>
              </>}
            </div>
            <button type="button" onClick={() => navigate('/client/requests/new')} className="tds-site-cta hidden sm:inline-flex">New Request +</button>
          </div>
        </div>
        {mobileMenuOpen && <nav id="client-mobile-navigation" aria-label="Client navigation" className="tds-site-mobile-nav sm:hidden">
          {navItems.map((item, index) => <NavLink key={item.to} to={item.to} onClick={() => setMobileMenuOpen(false)} className={({ isActive }) => `tds-site-mobile-nav__link${isActive ? ' is-active' : ''}`}>
            <span className="tds-site-nav__index">{String(index + 1).padStart(2, '0')}</span>{item.label}
          </NavLink>)}
          <NavLink to="/client/notifications" onClick={() => setMobileMenuOpen(false)} className="tds-site-mobile-nav__link"><span className="tds-site-nav__index">07</span>Notifications {unreadNotifs > 0 && <span className="tds-nav-count">{unreadNotifs}</span>}</NavLink>
          <NavLink to="/client/support" onClick={() => setMobileMenuOpen(false)} className="tds-site-mobile-nav__link"><span className="tds-site-nav__index">08</span>Support</NavLink>
          <NavLink to="/client/requests/new" onClick={() => setMobileMenuOpen(false)} className="tds-site-cta">New Request +</NavLink>
        </nav>}
      </header>
      <main className="tds-workspace__main min-h-[calc(100vh-4rem)]">
        <div className="page-enter"><Outlet /></div>
      </main>
    </div>
  );
};

