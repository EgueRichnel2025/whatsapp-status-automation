# Frontend application strategy

**Decision:** Build an installable Progressive Web App (PWA) first, with a path to native Android packaging after the core experience is validated.

## Why this approach

The product should behave like an application, not merely a page that customers revisit through a bookmark. The PWA can be installed from a supported browser, launched from a device icon in a standalone window, and use the same React/TypeScript client on phones and desktop computers.

A PWA is not the same as an application distributed through Google Play or the Apple App Store. Native packaging is a later distribution step, not a claim about the current build.

## Visual direction

The client uses an editorial workbench language rather than a generic SaaS dashboard template: warm paper background, ink-black navigation, vermilion as a focused signal color, display typography with a restrained serif/sans contrast, thin rules, square geometry, and a real 9:16 sample composition. No remote font dependency, gradients, soft pastel feature cards, or decorative rounded-card grid. The visual sample is explicitly marked as fictitious; it does not imply that content publishing is already implemented.

## First client scope

- Supabase Auth registration, email confirmation, sign-in, session persistence, and sign-out.
- Synchronize the authenticated profile through the FastAPI `/v1/me` endpoint.
- Create and list business workspaces through `/v1/tenants`.
- Responsive app shell and dashboard for small mobile screens and desktop.
- PWA manifest, app icons, standalone display mode, and service-worker precache of the static application shell.
- No offline caching of authenticated API responses, Supabase sessions, tokens, or customer data.
- Clear inactive states for content, scheduling, WhatsApp connection, and publication history until those backend capabilities are implemented.

## Architecture

- `frontend/`: React, TypeScript, Vite, Supabase JS client, PWA service worker.
- `backend/`: existing independent FastAPI product API.
- Supabase Auth: identity provider only.
- Local PostgreSQL: user profile mirror, tenants, memberships, and future product data.

The browser uses only the Supabase publishable API key. It sends the user's short-lived Supabase access token to the FastAPI API as a bearer token. No Supabase secret key or database credential is included in the frontend.

In development, Vite proxies `/api` to the local FastAPI service. Production will require an HTTPS deployment and an explicit API origin/proxy configuration.

## Local development

1. Start FastAPI on `127.0.0.1:8000` using the private backend environment file.
2. From `frontend/`, run `npm ci` and `npm run dev`.
3. Open `http://127.0.0.1:5173`.
4. Add `http://127.0.0.1:5173/**` and `http://127.0.0.1:4173/**` to the Supabase Auth redirect URL allow list before testing email confirmation.
5. Keep the FastAPI service running on `127.0.0.1:8000`; both Vite dev and preview servers proxy `/api/*` to it.
6. Use a dedicated test email account; do not test with a customer's account.

## Acceptance criteria

- The PWA builds with a committed npm lockfile.
- Registration, email confirmation, sign-in, session restoration, sign-out, and API profile synchronization work with a real Supabase user.
- The first business workspace can be created and then loaded on a later session.
- Mobile and desktop layouts render without horizontal overflow.
- The PWA manifest and service worker are served by Vite preview/build.
- No access token, refresh token, secret API key, or authenticated API payload is precached.
- The app clearly communicates that WhatsApp publishing and not-yet-built modules are unavailable.
