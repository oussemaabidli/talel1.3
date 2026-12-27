import { TalelLogo } from '../components/Icons';
import workshopImage from '../assets/automotive-hero.jpg';
import './landing.css';

const loginUrl = '/?mode=login';
const registerUrl = '/?mode=register';
const standaloneAuth = window.location.port === '3004';
const clientExplore = import.meta.env.VITE_CLIENT_EXPLORER_URL ||
  (standaloneAuth ? `${window.location.protocol}//${window.location.hostname}:3001/decouvrir` : '/client/decouvrir');
const sellerExplore = import.meta.env.VITE_SELLER_EXPLORER_URL ||
  (standaloneAuth ? `${window.location.protocol}//${window.location.hostname}:3002/decouvrir` : '/seller/decouvrir');

function Arrow() {
  return <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 12h15m-6-6 6 6-6 6" /></svg>;
}

type Illustration = 'request' | 'offers' | 'part';

function StepIcon({ type }: { type: Illustration }) {
  return (
    <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
      {type === 'request' && <>
        <rect x="11" y="6" width="26" height="36" rx="2" />
        <path d="M17 15h14M17 22h14M17 29h9" />
      </>}
      {type === 'offers' && <>
        <path d="M7 13h25l8 8-8 8H7zM12 29v6h19l7-6" />
        <circle cx="29" cy="21" r="2" />
      </>}
      {type === 'part' && <>
        <path d="m24 6 16 9v18l-16 9-16-9V15zM8 15l16 9 16-9M24 24v18M16 10l16 9v7" />
      </>}
    </svg>
  );
}

const steps: { title: string; description: string; icon: Illustration }[] = [
  { title: 'Décrivez les besoins de votre véhicule.', description: 'Renseignez les informations sur votre véhicule et décrivez la pièce recherchée.', icon: 'request' },
  { title: 'Recevez des offres de vendeurs vérifiés.', description: 'Consultez au même endroit les offres des professionnels de la pièce automobile.', icon: 'offers' },
  { title: 'Choisissez votre offre et recevez votre pièce.', description: 'Comparez les offres, faites votre choix et suivez votre commande.', icon: 'part' },
];

const benefits = [
  ['Professionnels vérifiés', 'Échangez avec des vendeurs de pièces automobiles vérifiés.'],
  ['Offres transparentes', 'Comparez les détails de chaque offre avant de choisir.'],
  ['Une plateforme centralisée', 'Retrouvez vos demandes, vos offres et vos commandes au même endroit.'],
  ['Gestion sécurisée des commandes', 'Suivez vos commandes depuis votre compte Talel.'],
];

function Brand() {
  return (
    <a className="landing-brand" href="#home" aria-label="Talel, accueil">
      <span className="landing-brand__mark" aria-hidden="true"><TalelLogo compact /></span>
      <span>TALEL</span>
    </a>
  );
}

export function LandingPage() {
  return (
    <div className="talel-landing" id="home">
      <a className="landing-skip" href="#landing-main">Aller au contenu principal</a>
      <header className="landing-header">
        <div className="landing-header__inner">
          <Brand />
          <nav className="landing-nav" aria-label="Navigation principale">
            <a href="#home" aria-current="page">Accueil</a>
            <a href="#how-it-works">Fonctionnement</a>
            <a href="#about">À propos</a>
          </nav>
          <div className="landing-header__actions">
            <a className="landing-sign-in" href={loginUrl}>Se connecter</a>
            <a className="landing-button landing-button--red" href={registerUrl}>Créer un compte <Arrow /></a>
          </div>
        </div>
      </header>

      <main id="landing-main">
        <section className="landing-hero" aria-labelledby="landing-title">
          <div className="landing-hero__copy">
            <div className="landing-hero__content">
              <p className="landing-eyebrow"><span aria-hidden="true" />La nouvelle façon de trouver vos pièces auto</p>
              <h1 id="landing-title">Votre voiture en a besoin.<br />{' '}Nous les trouvons pour vous<span className="landing-period">.</span></h1>
              <p className="landing-hero__description">Trouvez les bonnes pièces automobiles auprès de professionnels vérifiés. Comparez les offres et commandez en toute confiance, sur une seule plateforme.</p>
              <div className="landing-explore">
                <p className="landing-explore__label">Découvrir Talel</p>
                <div className="landing-explore__choice">
                  <a className="landing-button landing-button--red" href={clientExplore}>Explorer en tant que client <Arrow /></a>
                  <p>Découvrez les pièces automobiles, explorez les demandes et comprenez comment trouver les bonnes pièces.</p>
                </div>
                <div className="landing-explore__choice">
                  <a className="landing-button landing-button--outline" href={sellerExplore}>Explorer en tant que vendeur <Arrow /></a>
                  <p>Découvrez votre espace professionnel et comment développer votre activité avec Talel.</p>
                </div>
                <a className="landing-explore__auth" href={loginUrl}>Se connecter / Créer un compte</a>
              </div>
            </div>
          </div>
          <figure className="landing-hero__visual">
            <img src={workshopImage} alt="Disque de frein, suspension et pièces de moteur sur un établi" fetchPriority="high" />
            <figcaption><span className="landing-caption__line" aria-hidden="true" />Détail d’atelier <span aria-hidden="true">/</span> Pièces automobiles</figcaption>
          </figure>
        </section>

        <section className="landing-steps landing-section" id="how-it-works" aria-labelledby="steps-title">
          <div className="landing-section__inner">
            <div className="landing-section__heading">
              <div>
                <p className="landing-kicker">Les étapes</p>
                <h2 id="steps-title">Comment ça marche ?</h2>
              </div>
              <p>De votre demande à la bonne pièce, en trois étapes.</p>
            </div>
            <ol className="landing-steps__grid">
              {steps.map((step, index) => (
                <li className="landing-step" key={step.icon}>
                  <div className="landing-step__top">
                    <span className="landing-step__number">0{index + 1}</span>
                    <StepIcon type={step.icon} />
                  </div>
                  <h3>{step.title}</h3>
                  <p>{step.description}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="landing-about landing-section" id="about" aria-labelledby="about-title">
          <div className="landing-section__inner landing-about__grid">
            <div className="landing-about__intro">
              <p className="landing-kicker">À propos de Talel</p>
              <h2 id="about-title">Trouvez vos pièces en toute confiance.</h2>
              <p>Talel rapproche les automobilistes et les professionnels de la pièce automobile en Tunisie sur une seule plateforme.</p>
            </div>
            <ul className="landing-benefits">
              {benefits.map(([title, description]) => (
                <li key={title}>
                  <span className="landing-benefit__check" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none"><path d="m5 12 4 4L19 6" /></svg>
                  </span>
                  <div><h3>{title}</h3><p>{description}</p></div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="landing-final landing-section" aria-labelledby="final-title">
          <div className="landing-section__inner landing-final__inner">
            <div><p className="landing-kicker">Pour commencer</p><h2 id="final-title">Prêt à trouver la bonne pièce ?</h2></div>
            <a className="landing-button landing-button--red" href={registerUrl}>Rejoindre Talel <Arrow /></a>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-section__inner landing-footer__inner">
          <span className="landing-footer__brand">TALEL</span>
          <span>La plateforme tunisienne de pièces automobiles</span>
          <a href="#home">Retour en haut ↑</a>
        </div>
      </footer>
    </div>
  );
}
