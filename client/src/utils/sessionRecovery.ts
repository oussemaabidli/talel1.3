export type SessionRestoreResult =
  | { kind: 'authenticated'; user: any }
  | { kind: 'unauthenticated' }
  | { kind: 'error'; message: string };

export async function restoreClientSession(readSession: () => Promise<any>, clearLocalSession: () => void): Promise<SessionRestoreResult> {
  try {
    const user = await readSession();
    if (!user?.id) return { kind: 'error', message: "La réponse de session est incomplète. Réessayez de vérifier votre session." };
    return { kind: 'authenticated', user };
  } catch (error) {
    const status = (error as { status?: number })?.status;
    if (status === 401) {
      clearLocalSession();
      return { kind: 'unauthenticated' };
    }
    if (status === 403) return { kind: 'error', message: "Ce compte n’a pas accès à l’espace client." };
    return {
      kind: 'error',
      message: error instanceof Error && error.message
        ? error.message
        : 'Impossible de vérifier votre session. Vérifiez votre connexion et réessayez.',
    };
  }
}
