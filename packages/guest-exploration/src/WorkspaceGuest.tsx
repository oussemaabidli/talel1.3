import { createContext, useContext, useMemo, useState, type ComponentType, type ReactNode, type MouseEvent } from 'react';

export type GuestRole = 'client' | 'seller';
export type GuestAction = 'request' | 'offer' | 'message' | 'document' | 'inventory' | 'general';
type ModalProps = { isOpen: boolean; onClose: () => void; title: string; children: ReactNode };
type GuestContextValue = { role: GuestRole; ask: (action: GuestAction) => void; authBase: string; otherExplorer?: string };
const GuestContext = createContext<GuestContextValue | null>(null);
export const useWorkspaceGuest = () => useContext(GuestContext);

const copy: Record<GuestAction, [string, string]> = {
  request: ['Publier votre demande', 'Créez un compte client pour publier votre demande et recevoir des offres.'],
  offer: ['Envoyer une offre', 'Créez votre compte professionnel pour répondre aux demandes.'],
  message: ['Contacter un professionnel', 'La messagerie Talel est réservée aux utilisateurs connectés.'],
  document: ['Compléter votre dossier', 'Connectez-vous à votre compte vendeur pour transmettre vos justificatifs.'],
  inventory: ['Gérer votre stock', 'Un compte vendeur est nécessaire pour modifier votre stock.'],
  general: ['Inscription requise', 'Connectez-vous pour effectuer cette action dans votre espace.'],
};

export function WorkspaceGuestProvider({ role, authBase, otherExplorer, Modal, children }: {
  role: GuestRole; authBase: string; otherExplorer?: string; Modal: ComponentType<ModalProps>; children: ReactNode;
}) {
  const [action, setAction] = useState<GuestAction | null>(null);
  const context = useMemo(() => ({ role, authBase, otherExplorer, ask: setAction }), [role, authBase, otherExplorer]);
  function capture(event: MouseEvent<HTMLDivElement>) {
    const control = (event.target as HTMLElement).closest<HTMLElement>('button, a, input[type="file"], input[type="checkbox"], [role="button"]');
    const target = control?.closest<HTMLElement>('[data-guest-action]');
    if (!target || target instanceof HTMLFormElement || !event.currentTarget.contains(target)) return;
    const kind = target.dataset.guestAction as GuestAction;
    if (!(kind in copy)) return;
    event.preventDefault();
    event.stopPropagation();
    setAction(kind);
  }
  function authUrl(mode: 'login' | 'register') {
    const url = new URL(authBase, window.location.origin);
    url.search = new URLSearchParams({ mode, role: role === 'client' ? 'CLIENT' : 'SELLER' }).toString();
    return url.toString();
  }
  return <GuestContext.Provider value={context}>
    <div className="contents" onClickCapture={capture} onSubmitCapture={event => {
      const form = event.target as HTMLFormElement;
      const kind = form.dataset.guestAction as GuestAction | undefined;
      if (!kind || !(kind in copy)) return;
      event.preventDefault();
      event.stopPropagation();
      setAction(kind);
    }}>
      {children}
      {action && <Modal isOpen onClose={() => setAction(null)} title={copy[action][0]}>
        <p className="mb-5 text-sm text-text-secondary">{copy[action][1]}</p>
        <div className="flex flex-wrap gap-3">
          <a className="btn-primary" href={authUrl('register')}>{role === 'seller' ? 'Créer un compte vendeur' : 'Créer un compte'}</a>
          <a className="btn-secondary" href={authUrl('login')}>Se connecter</a>
          <button type="button" className="btn-secondary" onClick={() => setAction(null)}>Continuer à explorer</button>
        </div>
      </Modal>}
    </div>
  </GuestContext.Provider>;
}
