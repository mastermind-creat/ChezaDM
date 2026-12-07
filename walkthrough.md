# Security Summary

ChezaDM has been hardened across client, API, WebSocket, media, and storage layers, with End-to-End Encryption (E2EE) enabled for direct friend-to-friend (`1:1`) chats.

## P2P End-to-End Encryption (Direct Chats)
- **Key Exchange & Key Derivation**: Each device generates a non-extractable or JWK-backed ECDH `P-256` identity key pair using the Web Crypto API (`utils/e2ee.ts`), publishing only the public JWK and its SHA-256 fingerprint to the server (`PUT /api/users/me/e2ee-key`). Direct peers derive a per-room symmetric `AES-256-GCM` key via ECDH + `HKDF-SHA-256` bound to the room identifier.
- **Message Confidentiality**: Direct-chat text messages, captions, quick replies, peek previews, message edits, and forwards are encrypted client-side into authenticated envelopes (`e2ee:v1:...`) with fresh 96-bit random IVs before leaving the browser. The server stores only ciphertext for encrypted direct messages.
- **Encrypted Media & Files**: Direct-chat photos, videos, voice notes, and documents are encrypted client-side with a random per-file `AES-256-GCM` key and uploaded as opaque ciphertext (`X-File-Encrypted: 1` -> `.enc` payload on `/api/uploads/local`). The file key, IV, filename, MIME type, size, and caption are sealed inside `meta.e2ee.encMeta` using the shared room key. Decryption into short-lived `blob:` URLs happens strictly on-device via `hooks/useDecryptedMediaUrl.ts`.
- **Key Verification & Encrypted Key Backup**: Direct chat profiles and the in-chat verification modal compute a 60-digit Safety Number from both identity keys (`computeSafetyNumber`). Users can back up and restore their private key across devices using a passphrase encrypted with `PBKDF2-SHA-256` (310,000 iterations) + `AES-256-GCM` (`Settings -> Account -> End-to-End Encryption`).

## System-Wide Security Hardening
- **Security Headers & CSP**: Express sets `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-DNS-Prefetch-Control`, HSTS in production, and an iframe-compatible Content Security Policy without `X-Frame-Options` so preview embedding works safely.
- **Session, Origin, and Rate Controls**: Sliding-window rate limiters protect auth/password endpoints, uploads, API mutations, and WebSocket message/signaling bursts. Expired sessions are purged on startup and hourly (`purgeExpiredSessions`). Non-GET/HEAD requests enforce origin consistency checks when an `Origin` header is present.
- **Upload & SSRF Protection**: Local upload files (`/api/uploads/files/:id`) require either a valid authenticated session or a valid HMAC-SHA256 signature (`?s=`) verified with timing-safe comparison. Non-encrypted uploads validate actual file magic bytes against declared MIME types, force safe `Content-Disposition` headers for non-inline file types, and block inline SVG avatars/uploads. Outbound webhook, resource, and link-preview fetches validate URL schemes (`http:`/`https:`), reject localhost/private/link-local IP ranges and metadata endpoints, and disable automatic unsafe redirects.
- **Secret Handling & Payment Link Checks**: Saved WhatsApp webhook bearer secrets are redacted from user profile payloads (`hasApiKey` boolean only), with explicit blank-preservation and `__CLEAR__` semantics. Paystack checkout URLs are validated against official Paystack domains (`isPaystackCheckoutUrl`) on both backend and client before rendering.
- **WebSocket & Client Link Safety**: WebSocket frames enforce `maxPayload`, handshake origin validation, per-socket rate limiting, and explicit auth-token matching on room joins. Rendered external links (`ChatRoom`, `LinkPreviewCard`, `ResourceVaultModal`) pass through `sanitizeExternalUrl` (`http:`/`https:` only).

---

## PoC Verification

All checks below were executed against the compiled TypeScript codebase, server endpoints, and Web Crypto primitives:

1. **TypeScript & Production Build Verification**: `npx tsc --noEmit --skipLibCheck` and Vite production compilation (`compile_applet`) completed cleanly with zero errors.
2. **HTTP Security Headers & CORS/Frame Policy**: Verified server responses include `Content-Security-Policy` (`frame-ancestors *`), `X-Content-Type-Options: nosniff`, and omit blocking `X-Frame-Options`.
3. **Upload Authorization, Signature & Magic-Byte Enforcement**: Verified unauthenticated access to `/api/uploads/files/:id` without a valid HMAC signature returns `401`, spoofed extension/MIME uploads (non-matching magic bytes) are rejected with `400`, and encrypted `.enc` uploads succeed and serve `application/octet-stream` with `nosniff`.
4. **SSRF, SVG Avatar & Secret Masking**: Verified private/loopback webhook URLs and `data:image/svg+xml` avatars are rejected (`400`), and `GET /api/auth/me` masks `whatsappBot.apiKey` while exposing `hasApiKey: true`.
5. **E2EE Round-Trip Verification**: Verified Web Crypto `ECDH P-256` key derivation, `AES-256-GCM` text envelope encryption/decryption (`e2ee:v1:...`), tampered-ciphertext rejection, encrypted media file round-trip, PBKDF2 passphrase backup/restore, and deterministic 60-digit Safety Number generation.
6. **Paystack URL Guard**: Verified `isPaystackCheckoutUrl` accepts `https://checkout.paystack.com/...` and rejects spoofed or non-HTTPS URLs.
