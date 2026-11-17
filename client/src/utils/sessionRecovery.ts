export type SessionRestoreResult =
  | { kind: 'authenticated'; user: any }
  | { kind: 'unauthenticated' }
  | { kind: 'error'; message: string };

export async function restoreClientSession(readSession: () => Promise<any>, clearLocalSession: () => void): Promise<SessionRestoreResult> {
  try {
    const user = await readSession();
    if (!user?.id) return { kind: 'error', message: 'The session response was incomplete. Retry to check your session again.' };
    return { kind: 'authenticated', user };
  } catch (error) {
    const status = (error as { status?: number })?.status;
    if (status === 401) {
      clearLocalSession();
      return { kind: 'unauthenticated' };
    }
    if (status === 403) return { kind: 'error', message: 'This account does not have access to the Client portal.' };
    return {
      kind: 'error',
      message: error instanceof Error && error.message
        ? error.message
        : 'Could not verify your session. Check your connection and retry.',
    };
  }
}
