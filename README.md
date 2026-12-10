# WhatsApp Status Automation

A multi-tenant platform that helps businesses plan, schedule, and manage WhatsApp Status content from a simple workspace.

The initial target users are restaurants, retailers, and small businesses that repeatedly publish menus, products, promotions, and announcements.

> **Project status:** architecture and feasibility review. No WhatsApp publishing provider has been selected; live customer integration remains blocked pending the policy/legal gate.

## Product goals

- Let each business manage its own media and publication schedule.
- Support one or more WhatsApp accounts per business where technically and contractually possible.
- Execute scheduled publications reliably and prevent accidental duplicates.
- Track publication attempts and outcomes.
- Notify users when an action needs attention.
- Give the platform operator a central view of tenants and service health.

## MVP scope

1. Business accounts and authentication.
2. Content library for text and media.
3. One-time and recurring schedules.
4. WhatsApp connection lifecycle.
5. Publication orchestration and delivery status.
6. Publication history, retries, and user notifications.
7. Basic platform administration and tenant isolation.

Billing, advanced analytics, AI-generated content, and campaign optimization are out of the first MVP.

## Important technical constraint

WhatsApp Status publishing must be validated before the product architecture depends on a provider. The official WhatsApp Business Platform and third-party WhatsApp Web-based integrations have different capabilities, policies, and operational risks.

We will run a controlled proof of feasibility with a dedicated test account, review the applicable terms, and document reliability and security findings. We will not use customer accounts for early experiments.

## Repository map

- `docs/PRODUCT_BRIEF.md` — problem, users, scope, and product requirements.
- `docs/ROADMAP.md` — phases, deliverables, and acceptance gates.
- `docs/TECHNICAL_DECISIONS.md` — decisions, assumptions, and open questions.
- `docs/SERVICE_CONTRACTS.md` — boundaries and communication contracts between services.
- `docs/PROVIDER_ADAPTER_CONTRACT.md` — provider-neutral WhatsApp connector interface.
- `docs/CONTRACT_ACCEPTANCE_TESTS.md` — contract and security acceptance tests.
- `docs/DATA_MODEL.md` — entities, relationships, lifecycle rules, and tenant isolation.
- `contracts/` — versioned API and event contracts.
- `database/` — PostgreSQL migration and database operating notes.

## Working principles

- Validate risky assumptions before building on them.
- Keep tenant data and credentials isolated.
- Never store WhatsApp session secrets in source control.
- Make scheduled jobs idempotent and observable.
- Document tests, failures, fixes, and decisions.
- Prefer small, reviewable commits.

## Current next step

**Phase 2 — architecture and data model:** review the provider-neutral contracts and PostgreSQL migration. The WhatsApp policy/legal gate remains open; no real customer account may be connected until it is resolved.


## Backend API scaffold

The first independently deployable service lives in `backend/`. The implementation uses Python 3.14, FastAPI, Uvicorn, and Psycopg 3. Dependency versions are resolved into `backend/uv.lock`. The API starts with liveness and readiness probes only. Business endpoints remain deliberately absent until bearer-token verification and server-side tenant membership resolution are implemented.

See `backend/README.md` and DEC-007 in `docs/TECHNICAL_DECISIONS.md`.
