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

**Status:** Data model and initial PostgreSQL migration drafted; contract and security review still required before Phase 2 is closed.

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

## Phase 4 — Client and administrator interfaces

**Work**
- Client dashboard.
- Content library and editor.
- Calendar/scheduling interface.
- WhatsApp connection status.
- Publication history and notifications.
- Basic administrator workspace.

**Exit criteria**
- A user can complete the main journey without editing workflows or server configuration.

## Phase 5 — Automation and provider integration

**Work**
- Scheduler and job queue.
- Provider adapter.
- Idempotency and retry policy.
- Connection monitoring.
- Failure notifications and operational metrics.

**Exit criteria**
- End-to-end tests cover success, failure, retry, duplicate prevention, and expired connections.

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

- PostgreSQL 18.7 is installed locally.
- Migration 0001 was applied successfully to whatsapp_status_dev: 13 tables, all 13 with RLS enabled and forced, and 16 policies.
- The rollback-only tenant integration test passed: row visibility, cross-tenant insert rejection, composite tenant foreign-key rejection, and duplicate idempotency-key rejection.
- Backend foundation has started in the independent backend/ stack: FastAPI, Uvicorn, Psycopg 3, dependency lock, liveness/readiness endpoints, and automated tests.
- Backend automated checks currently pass. The actual API-to-PostgreSQL readiness check still requires creation of the restricted local login and configuration of backend/.env.
- Authentication, trusted tenant membership resolution, business CRUD routes, scheduling workers, and provider integration are not implemented. The WhatsApp policy/legal gate remains open.

**Current phase:** Phase 3 — backend foundation, initial infrastructure slice.


## Phase 3 — Backend foundation (current)

**Implemented locally**
- Python 3.14 / FastAPI / Uvicorn / Psycopg service with a dependency lock.
- PostgreSQL 18.7 migration 0001 and rollback-only tenant-isolation tests.
- Restricted API database login with no SUPERUSER or BYPASSRLS privileges.
- OIDC/JWKS JWT verifier scaffold (RS256/ES256 allowlist, issuer, audience, expiry and subject validation).
- `GET /v1/me`, `GET /v1/tenants`, and `POST /v1/tenants` implementation.
- Migration 0002 written for identity RLS policies, column-level profile grants, migration ledger and atomic tenant/owner provisioning.
- Backend unit tests pass; real identity-provider configuration and migration 0002 application remain pending.

**Exit criteria still outstanding**
- Choose and configure an OIDC identity provider.
- Apply migration 0002 and pass the extended PostgreSQL integration tests.
- Exercise a real signed access token against `/v1/me` and tenant onboarding.
- Add a tenant-scoped database dependency before exposing content, media or schedule CRUD.
