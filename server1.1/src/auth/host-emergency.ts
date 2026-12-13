import { createPublicKey, verify } from 'node:crypto';
import type { AppConfig } from '../config/env.js';

export const HOST_RECOVERY_KEY_IDS = ['OWNER_KEY_1', 'OWNER_KEY_2'] as const;
export type HostRecoveryKeyId = typeof HOST_RECOVERY_KEY_IDS[number];

export type HostRecoverySignature = {
  keyId: HostRecoveryKeyId;
  signature: string;
};

export function hostEmergencySigningMessage(challengeId: string, nonce: string, expiresAt: Date): string {
  return `TALEL_HOST_EMERGENCY_RECOVERY_V1\n${challengeId}\n${nonce}\n${expiresAt.toISOString()}`;
}

function configuredPublicKey(config: AppConfig, keyId: HostRecoveryKeyId) {
  const encoded = keyId === 'OWNER_KEY_1' ? config.HOST_EMERGENCY_PUBLIC_KEY_1 : config.HOST_EMERGENCY_PUBLIC_KEY_2;
  if (!encoded) throw new Error('HOST_EMERGENCY_RECOVERY_NOT_CONFIGURED');
  return createPublicKey({ key: Buffer.from(encoded, 'base64url'), format: 'der', type: 'spki' });
}

export function verifyHostEmergencySignatures(config: AppConfig, message: string, signatures: HostRecoverySignature[]): boolean {
  if (signatures.length !== 2 || new Set(signatures.map(({ keyId }) => keyId)).size !== 2) return false;
  try {
    const bytes = Buffer.from(message, 'utf8');
    return HOST_RECOVERY_KEY_IDS.every((keyId) => {
      const item = signatures.find((signature) => signature.keyId === keyId);
      if (!item || !/^[A-Za-z0-9_-]{86}$/.test(item.signature)) return false;
      const signature = Buffer.from(item.signature, 'base64url');
      return signature.length === 64 && verify(null, bytes, configuredPublicKey(config, keyId), signature);
    });
  } catch {
    return false;
  }
}
