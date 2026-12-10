# Project roadmap

This roadmap is a sequence of phases with explicit exit criteria. A phase is not complete merely because code has been written.

## Phase 0 — Product framing

**Deliverables**
- Product brief and MVP scope.
- Initial user journey.
- Functional and non-functional requirements.
- List of assumptions and risks.

**Exit criteria**
- MVP scope is agreed.
- Critical unknowns are recorded.
- No implementation depends on an unverified WhatsApp capability.

**Status:** Initial draft prepared.

## Phase 1 — Technical feasibility

**Work**
- Compare official and third-party WhatsApp integration options.
- Verify Status publication for text and media.
- Investigate multi-account/session isolation.
- Review terms, security model, media limits, rate limits, and operational risks.
- Test with a dedicated account only.
- Record reproducible evidence and provider limitations.

**Exit criteria**
- A provider or integration strategy is selected with documented reasons, or the project is re-scoped if the core use case is not viable.
- A proof of feasibility demonstrates the required publication flow.
- Known risks and recovery procedures are documented.

**Status:** Research and legal/policy validation remain open. Live customer publishing is not authorized by this implementation.

## Phase 2 — Architecture and UX design

**Work**
- Select backend, frontend, database, storage, queue, and deployment approach.
- Define tenant and permission boundaries.
- Design the content, schedule, connection, job, and publication-history data models.
- Sketch the client and administrator journeys.

**Exit criteria**
- Architecture decision record reviewed.
- Data model and API boundaries documented.
- Security and operational design reviewed.

**Status:** Initial service boundaries, PostgreSQL model, API contracts, and PWA-first client strategy are documented. Additional review is still needed before declaring this phase closed.

## Phase 3 — Backend foundation

**Work**
- Authentication and business accounts.
- Tenant-scoped data access.
- Content and media metadata.
- Schedule and publication-job lifecycle.
- Audit-friendly logs and configuration management.

**Exit criteria**
- Automated tests prove tenant isolation and core data rules.
- Secrets are externalized from source code.
- API behavior is documented.

**Implemented locally**
- Python 3.14 / FastAPI / Uvicorn / Psycopg service with a dependency lock.
- PostgreSQL 18.7 migration 0001 and migration 0002 applied to the local development database.
- Restricted API database login with no SUPERUSER or BYPASSRLS privileges.
- Rollback-only tenant and authentication database tests pass.
- Supabase Auth selected for project `qauwpofihzkvsyjlbbdy`; ES256 signing key verified through the public JWKS endpoint.
- JWT verifier uses an explicit RS256/ES256 allowlist and validates issuer, audience, expiration, issued-at and subject.
- `GET /v1/me`, `GET /v1/tenants`, and `POST /v1/tenants` are implemented.
- Backend suite currently passes 30 tests; Ruff lint and formatting pass.

**Exit criteria still outstanding**
- Complete a real browser signup, email confirmation and login with a dedicated test account.
- Verify the real Supabase access token end-to-end against `/v1/me` and tenant onboarding.
- Add tenant-scoped database dependencies before exposing content, media or schedule CRUD.
- Implement and test membership invitations and role changes.

## Phase 4 — Client and administrator interfaces

**Work**
- Client dashboard.
- Content library and editor.
- Calendar/scheduling interface.
- WhatsApp connection status.
- Publication history and notifications.
- Basic administrator workspace.

**First client slice implemented locally**
- React 19 / TypeScript / Vite 8 application in `frontend/`.
- Supabase Auth sign-up, email confirmation redirect, password sign-in, persisted session and sign-out.
- User-profile synchronization and business-workspace onboarding against the current FastAPI endpoints.
- Responsive application shell and dashboard.
- Installable PWA manifest, 192/512 app icons, standalone display mode and service worker.
- Service worker precaches only the application shell; Supabase Auth and product API traffic are excluded from the cache.
- Production build passes; Oxlint reports zero warnings and zero errors.
- Production preview serves the app shell, manifest, service worker and icons with HTTP 200.

**Exit criteria still outstanding**
- Test real signup and email confirmation after adding local redirect URLs in Supabase Auth.
- Validate login, session restoration, workspace creation and repeat login with a real test account.
- Test PWA installation and launch on Android/mobile and desktop browsers.
- Build the content, scheduling, connections and publication-history screens when their backend contracts and tenant-scoped routes are ready.
- Decide on native Android packaging after the PWA journey is proven.

## Phase 5 — Automation and provider integration

**Work**
- Scheduler and job queue.
- Provider adapter.
- Idempotency and retry policy.
- Connection monitoring.
- Failure notifications and operational metrics.

**Exit criteria**
- End-to-end tests cover success, failure, retry, duplicate prevention, and expired connections.

**Gate:** Live WhatsApp Status publishing remains blocked pending provider capability checks, applicable terms review, and written authorization/legal validation.

## Phase 6 — Pilot

**Work**
- Run with a small number of consenting pilot businesses.
- Monitor reliability and support burden.
- Gather usability feedback.
- Fix critical issues before expanding.

**Exit criteria**
- Pilot businesses can use the service safely and understand its limitations.
- Reliability and support findings are documented.

## Phase 7 — Commercial readiness

**Work**
- Hosting, backups, monitoring, and incident procedures.
- Terms, privacy notice, customer onboarding, and support process.
- Pricing and payment workflow.
- Production release checklist.

**Exit criteria**
- Operations, security, support, and commercial processes are ready for paying customers.

## Delivery workflow

Backlog → Ready → In progress → Review → Testing → Done

Every task should have an observable acceptance criterion. Keep commits small and descriptive; do not mark a feature Done until it has been tested.

## Latest implementation status — 2026-12-10

- PostgreSQL 18.7 local foundation, migrations 0001/0002 and rollback-only tenant-isolation tests are operational.
- Supabase Auth is configured on its dedicated project with an active ECC P-256 / ES256 signing key. The previous HS256 key remains trusted for older still-valid JWTs.
- FastAPI is configured with the private OIDC settings and serves the user/tenant onboarding routes.
- A malformed JWT regression was found during HTTP smoke testing: PyJWT's JWKS client raised before signature validation and the API returned 500. The verifier now maps PyJWT parsing errors to an invalid-token response; the regression test passes and live HTTP now returns 401.
- The first installable React PWA client builds successfully and passes lint. Its production preview serves the app, manifest, service worker and icons successfully.
- Real browser signup/email confirmation and device installation tests remain pending. Supabase Auth redirect allow-list entries are required for the local development and preview origins.
- Content CRUD, tenant-scoped scheduling, media storage, WhatsApp connectors and publication workers are not yet implemented.
- Live WhatsApp publishing remains blocked pending the separate policy/legal gate.

**Current phase:** Phase 4 — installable client foundation, while backend onboarding validation and Phase 3 tenant-scoped routes continue.
