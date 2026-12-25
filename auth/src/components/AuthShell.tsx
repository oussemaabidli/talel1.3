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

export function AuthShell({
  children,
  heroEyebrow,
  heroTitle = 'Tout ce qu’il faut pour votre véhicule, sur une plateforme de confiance.',
  heroSubtitle = 'Trouvez les pièces dont vous avez besoin auprès de professionnels de l’automobile de confiance, sur une seule plateforme.',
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
          <a href="/" className="auth-back-link">
            <ArrowLeftIcon width={15} height={15} aria-hidden="true" />
            <span>{"Retour à l’accueil"}</span>
          </a>
        </div>
      </header>

      <main className="auth-split">
        <section className="auth-brand-panel" aria-label={"Présentation de la plateforme Talel"}>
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
              <span>{"Professionnels de confiance."}</span>
            </div>
            <div className="auth-trust-item">
              <span className="auth-trust-icon" aria-hidden="true">
                <BoltIcon width={16} height={16} />
              </span>
              <span>{"Des demandes simples."}</span>
            </div>
            <div className="auth-trust-item">
              <span className="auth-trust-icon" aria-hidden="true">
                <SlidersSearchIcon width={16} height={16} />
              </span>
              <span>{"Trouvez plus facilement vos pièces."}</span>
            </div>
          </div>
        </section>

        <section className="auth-form-panel">
          <div className="auth-card">{children}</div>
        </section>
      </main>

      <footer className="auth-footer">
        <div className="auth-footer-inner">
          <span className="auth-footer-copy">{"© 2025 Talel. Tous droits réservés."}</span>
          <nav className="auth-footer-links" aria-label={"Informations légales et assistance"}>
            <button type="button" className="auth-footer-link" onClick={() => setModal('privacy')}>
              {"Politique de confidentialité"}
            </button>
            <button type="button" className="auth-footer-link" onClick={() => setModal('terms')}>
              {"Conditions d’utilisation"}
            </button>
            <button type="button" className="auth-footer-link" onClick={() => setModal('support')}>
              {"Contacter l’assistance"}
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
              {modal === 'privacy' && "Politique de confidentialité"}
              {modal === 'terms' && "Conditions d’utilisation"}
              {modal === 'support' && "Contacter l’assistance"}
            </h2>
            <p className="auth-modal-body">
              {modal === 'privacy' &&
                'Talel traite les identifiants, les demandes de vérification et les jetons de session uniquement pour sécuriser l’authentification. Les mots de passe et les codes de vérification à usage unique ne sont jamais communiqués à des tiers.'}
              {modal === 'terms' &&
                "Chaque compte Talel possède un seul rôle permanent (client, vendeur ou administrateur). La vérification de l’entreprise vendeuse est examinée avant l’activation des fonctions commerciales."}
              {modal === 'support' &&
                "Vous avez des difficultés à accéder à votre compte ? Utilisez « Mot de passe oublié » pour le récupérer par e-mail ou contactez l’assistance Talel."}
            </p>
            <button type="button" className="btn-primary" onClick={() => setModal(null)}>
              {"Fermer"}
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
