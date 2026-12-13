# Project-owner Host emergency recovery

The emergency flow uses two distinct Ed25519 signing keys. Both signatures are required for one short-lived challenge. The backend stores only the two public keys and never receives or persists either private key. This flow resets the existing Host password, revokes sessions and outstanding challenges, records append-only audit events, and establishes no session. The Host must sign in again with the new password.

## Key custody and configuration

1. Generate two Ed25519 key pairs on separate offline, hardware-backed owner devices. Assign distinct custodians; neither key alone can authorize recovery.
2. Keep private keys outside this repository, the API host, backups, and connected operator workstations. Make protected offline recovery copies under the project owner's key-custody procedure.
3. Export each public key as DER SubjectPublicKeyInfo and base64url encode it without padding.
4. Configure `HOST_EMERGENCY_PUBLIC_KEY_1` and `HOST_EMERGENCY_PUBLIC_KEY_2` in production secret management. The API refuses production startup if either is missing, malformed, or identical to the other.
5. Set `TRUST_PROXY_HOPS=1` when the API is reachable only through the configured direct reverse proxy. Restrict the API listener so clients cannot bypass that proxy.

Example offline key generation and public-key export with OpenSSL and PowerShell:

```powershell
openssl genpkey -algorithm ED25519 -out owner-key-1-private.pem
openssl pkey -in owner-key-1-private.pem -pubout -outform DER -out owner-key-1-public.der
$bytes = [IO.File]::ReadAllBytes('owner-key-1-public.der')
[Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
```

Repeat on the second custodian's offline device. Never copy private-key files to the API server. The public-key output is not secret; configure it through the deployment secret/configuration channel.

## Recovery ceremony

1. On the Auth origin, POST `{}` to `/api/v1/central/host-emergency/challenge` over HTTPS. The response includes `challengeId`, `nonce`, `expiresAt`, and the exact UTF-8 `signingMessage`.
2. Transfer the signing message to both custodians through the owner's approved out-of-band channel. Each custodian independently verifies that the request is expected and signs the exact bytes of `signingMessage` with their private key. The canonical form is:

   ```text
   TALEL_HOST_EMERGENCY_RECOVERY_V1
   <challengeId value>
   <nonce value>
   <expiresAt ISO-8601 value>
   ```

   The literal separators are newline bytes; do not include angle brackets or add a final newline.

3. Submit `challengeId`, `nonce`, both `{keyId, signature}` values, and a new password of 12–128 characters to `/api/v1/central/host-emergency/complete`. Signatures are 64-byte Ed25519 signatures encoded as base64url without padding.
4. The API verifies both configured keys, consumes the challenge once, checks password history, changes the existing Host credential, revokes all app and SSO sessions, revokes devices and outstanding authentication challenges, records the recovery event, and queues owner notifications when configured.
5. The Host then signs in with the new password. Recovery never creates a second Host or an authenticated session.

Challenges expire after 10 minutes, permit at most five proof attempts, and are rate-limited by source IP. Failed proofs are audited; they do not suspend the Host account. Expired or consumed challenges cannot be replayed.

The production ceremony still requires the project owner to provision the two public keys and establish protected, independent offline custody. No key pair has been generated or installed in this workspace.
