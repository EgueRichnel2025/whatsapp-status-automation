# Status — application client

Client React / TypeScript pour WhatsApp Status Automation. Le frontend est une Progressive Web App (PWA) installable, pas encore une application native distribuée sur un store.

## Stack

- React 19
- TypeScript 7
- Vite 8
- Supabase JS Auth
- Manifest PWA et service worker natifs

## Local development

1. Start FastAPI from `../backend` on `127.0.0.1:8000` using the private environment file.
2. Install dependencies with `npm ci`.
3. Start the frontend using `npm run dev`.
4. Open `http://127.0.0.1:5173`.

The Vite dev and preview servers proxy `/api/*` to FastAPI. The Supabase project URL and publishable key are read from `.env.local`; never put a Supabase secret key or a database credential in the frontend.

## Production checks

- `npm run build` — TypeScript project build and Vite production bundle.
- `npm run lint` — Oxlint.
- `npm run preview` — serve the production bundle at `http://127.0.0.1:4173`.

For email-confirmation tests, allow both local app origins in Supabase Auth URL Configuration:

- `http://127.0.0.1:5173/**`
- `http://127.0.0.1:4173/**`

## Interface direction

The interface has a deliberately editorial identity: warm paper, ink-black navigation, vermilion accents, serif display headlines, monospaced metadata, thin dividers, and an example vertical status composition. It avoids generic gradient hero sections and interchangeable rounded dashboard cards.

## PWA behavior

The service worker precaches only the app shell and same-origin static assets. It does not cache Supabase requests, auth routes, product API responses, tokens, or private workspace data.

Android/Chromium browsers can show the install prompt when the browser's installability checks pass. On iPhone/iPad, open the Share menu in Safari and choose “Add to Home Screen”.

## Current scope

Sign-up, email confirmation redirect, password sign-in, session restoration, sign-out, profile sync and business-space onboarding are included. Content management, scheduling, WhatsApp connection and publication history are not active until their backend services exist and the WhatsApp provider/legal gate is cleared.
