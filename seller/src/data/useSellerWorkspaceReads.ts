import { useMemo } from 'react';
import { useWorkspaceGuest } from '../../../packages/guest-exploration/src/WorkspaceGuest';
import { api } from '../api/client';
import { sellerExampleResponse } from './guestWorkspace';

export function useSellerWorkspaceReads() {
  const guest = useWorkspaceGuest();
  return useMemo(() => ({
    isExample: Boolean(guest),
    get: async <T,>(path: string): Promise<T> => guest ? sellerExampleResponse(path) as T : api.get<T>(path),
  }), [guest]);
}
