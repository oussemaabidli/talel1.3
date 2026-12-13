import { useState, type ReactNode } from 'react';
import { ArrowLeftIcon, BoltIcon, ShieldCheckIcon, SlidersSearchIcon, TalelLogo } from './Icons';

type InfoModalKind = 'privacy' | 'terms' | 'support' | null;

type AuthShellProps = {
  children: ReactNode;
  heroEyebrow?: string;
  heroTitle?: string;
  heroSubtitle?: string;
  onBrandClick?: () => void;
  centered?: boolean;
};

const marketplaceUrl = import.meta.env.VITE_MARKETPLACE_URL || '/client/';

export function AuthShell({
  children,
  heroEyebrow,
  heroTitle = 'Everything your vehicle needs. One trusted marketplace.',
  heroSubtitle = 'Connect with trusted automotive businesses and find the parts you need, all in one place.',
  onBrandClick,
  centered = false,
}: AuthShellProps) {
  const [modal, setModal] = useState<InfoModalKind>(null);

  return (
    <div className={`auth-layout${centered ? ' auth-layout-centered' : ''}`}>
      <header className="auth-header">
        <div className="auth-header-inner">
          {onBrandClick ? (
            <button type="button" className="auth-header-brand" onClick={onBrandClick}>
              Talel
            </button>
          ) : (
            <a href="/" className="auth-header-brand">
              Talel
            </a>
          )}
          <a href={marketplaceUrl} className="auth-back-link">
            <ArrowLeftIcon width={15} height={15} aria-hidden="true" />
            <span>Back to Marketplace</span>
          </a>
        </div>
      </header>

      <main className="auth-split">
        <section className="auth-brand-panel" aria-label="Talel marketplace overview">
          <div className="auth-brand-top">
            <TalelLogo />
          </div>

          <div className="auth-brand-body">
            {heroEyebrow && <p className="auth-brand-eyebrow">{heroEyebrow}</p>}
            <h1 className="auth-brand-title">{heroTitle}</h1>
            <p className="auth-brand-subtitle">{heroSubtitle}</p>

          </div>

          <div className="auth-trust-row">
            <div className="auth-trust-item">
              <span className="auth-trust-icon" aria-hidden="true">
                <ShieldCheckIcon width={16} height={16} />
              </span>
              <span>Trusted businesses.</span>
            </div>
            <div className="auth-trust-item">
              <span className="auth-trust-icon" aria-hidden="true">
                <BoltIcon width={16} height={16} />
              </span>
              <span>Easy requests.</span>
            </div>
            <div className="auth-trust-item">
              <span className="auth-trust-icon" aria-hidden="true">
                <SlidersSearchIcon width={16} height={16} />
              </span>
              <span>A better way to find parts.</span>
            </div>
          </div>
        </section>

        <section className="auth-form-panel">
          <div className="auth-card">{children}</div>
        </section>
      </main>

      <footer className="auth-footer">
        <div className="auth-footer-inner">
          <span className="auth-footer-copy">&copy; 2025 Talel. All rights reserved.</span>
          <nav className="auth-footer-links" aria-label="Legal and support">
            <button type="button" className="auth-footer-link" onClick={() => setModal('privacy')}>
              Privacy Policy
            </button>
            <button type="button" className="auth-footer-link" onClick={() => setModal('terms')}>
              Terms of Service
            </button>
            <button type="button" className="auth-footer-link" onClick={() => setModal('support')}>
              Contact Support
            </button>
          </nav>
        </div>
      </footer>

      {modal && (
        <div className="auth-modal-backdrop" role="presentation" onClick={() => setModal(null)}>
          <section
            className="auth-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="auth-info-modal-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="auth-info-modal-title" className="auth-modal-title">
              {modal === 'privacy' && 'Privacy Policy'}
              {modal === 'terms' && 'Terms of Service'}
              {modal === 'support' && 'Contact Support'}
            </h2>
            <p className="auth-modal-body">
              {modal === 'privacy' &&
                'Talel processes account credentials, verification challenges, and session tokens strictly for secure workspace authentication. Passwords and one-time verification codes are never shared with third parties.'}
              {modal === 'terms' &&
                'Each Talel account carries a single permanent workspace role (Client, Seller, or Host). Seller business verification is reviewed before commercial marketplace actions are enabled.'}
              {modal === 'support' &&
                'Need help accessing your account? Use Forgot password for email recovery, or use the restricted-account appeal and lost-phone recovery links on the sign-in screen.'}
            </p>
            <button type="button" className="btn-primary" onClick={() => setModal(null)}>
              Close
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
