import type { UserRole } from '@prisma/client';

declare global {
  namespace Express {
    interface Request {
      auth?: {
        userId: string;
        roles: UserRole[];
        sellerVerificationStatus?: string;
      };
    }
  }
}

export {};
