# Authentication and tenant onboarding

**Status:** Supabase Auth is selected and configured for the dedicated project `qauwpofihzkvsyjlbbdy`; client onboarding is being integrated.

## Identity model

The product API accepts bearer access tokens issued by an OpenID Connect (OIDC) provider. The API does not store passwords, provider refresh tokens, or login sessions.

The stable identity key is the exact pair **(issuer, subject)**, stored as:

`<issuer>|<subject>`

Email is mutable profile data and is never used as the authentication key. The email claim is required because the current `users.email` column is non-null. A token with `email_verified: false` is rejected.

## JWT verification

The verifier:

1. Reads the signing key identified by the token's `kid` from the configured JWKS endpoint.
2. Verifies the signature with an explicit asymmetric algorithm allowlist: RS256 or ES256.
3. Checks the exact configured `iss` and `aud`.
4. Requires `exp`, `iat`, `sub`, `iss` and `aud`; verifies expiry and not-before claims.
5. Rejects empty subjects, invalid email claims, explicitly unverified email claims, and oversized tokens.
6. Uses a small, configured clock-skew allowance (30 seconds by default, maximum 300).

The algorithm is never selected from an untrusted token header. The JWKS endpoint and production issuer must use HTTPS.

## Required private configuration

The local environment file is outside the repository:

`~/.config/whatsapp-status-automation/backend.env`

Configure these values from the identity provider's OIDC discovery metadata:

- `AUTH_ISSUER`: exact issuer value.
- `AUTH_AUDIENCE`: API audience expected in access tokens.
- `AUTH_JWKS_URL`: HTTPS signing-key endpoint.
- `AUTH_CLOCK_SKEW_SECONDS`: optional, default 30.

The selected provider is Supabase Auth. Its current signing key is ECC P-256 (JWT algorithm ES256); the legacy HS256 key remains trusted for still-valid older tokens and must not be revoked prematurely. The local private environment file is configured. No mock token or local bypass is enabled.

## Current endpoints

- `GET /v1/me`: verifies the token, synchronizes the user's profile under RLS, and returns the local user record.
- `GET /v1/tenants`: lists active tenant memberships for the authenticated user.
- `POST /v1/tenants`: creates a tenant and its initial active owner membership atomically.

The API never accepts a tenant ID as proof of authorization. Future tenant-scoped routes must verify membership on the server, then set the tenant context transaction-locally.

## Database security

Migration `0002_authentication_and_tenant_provisioning.sql` adds a transaction-local `app.auth_subject` identity context and restricts user profile writes:

- INSERT can set only auth_subject, email and display_name.
- UPDATE can change only email and display_name.
- The database role cannot edit auth_subject, status, user ID or timestamps.
- The user RLS policies bind profile synchronization to the verified issuer+subject context.

Tenant creation is a narrow SECURITY DEFINER function. It checks that the current user ID and auth subject identify the same active user, validates the slug/name/timezone, and creates the tenant and its owner membership in one transaction. PUBLIC execution is revoked; the function is executable only through the application role.

The database trusts the API to set custom transaction-local context only after token verification. A fully compromised API database credential could forge custom session settings; parameterized SQL, careful dependency boundaries and API credential protection remain essential.

## Not implemented yet

- Real-user end-to-end test from browser sign-up through Supabase email confirmation to `GET /v1/me`.
- Password recovery, MFA and account lifecycle flows.
- Invitations and membership role changes.
- Tenant-scoped CRUD routes for content, media, schedules and publications.
- Rate limits and onboarding abuse controls.

The local PWA sign-up flow redirects email confirmation to the current app origin. Add both local origins to the Supabase Auth redirect URL allow list before testing email confirmation:

- `http://127.0.0.1:5173/**` — Vite development client.
- `http://127.0.0.1:4173/**` — production build preview.

The Vite development and preview servers proxy `/api/*` to the independent FastAPI service at `127.0.0.1:8000`.
