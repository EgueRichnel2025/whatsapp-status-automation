# WhatsApp Status Automation

A multi-tenant platform that helps businesses plan, schedule, and manage WhatsApp Status content from a simple workspace.

The initial target users are restaurants, retailers, and small businesses that repeatedly publish menus, products, promotions, and announcements.

> **Project status:** Phase 3 — backend foundation. PostgreSQL and tenant-isolation tests are operational. The API now has OIDC/JWKS authentication scaffolding and tenant onboarding routes; an identity provider still needs to be selected and configured. Live WhatsApp publishing remains blocked pending the policy/legal gate.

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
- `docs/AUTHENTICATION.md` — OIDC/JWKS verification and tenant onboarding.
- `docs/ENGINEERING_LOG.md` — dated implementation evidence, failures, fixes, and known limitations.
- `contracts/` — versioned API and event contracts.
- `database/` — PostgreSQL migrations and local database scripts.
- `backend/` — independently configured FastAPI product API service.

## Working principles

- Validate risky assumptions before building on them.
- Keep tenant data and credentials isolated.
- Never store WhatsApp session secrets in source control.
- Make scheduled jobs idempotent and observable.
- Document tests, failures, fixes, decisions, and limitations.
- Prefer small, reviewable commits.

## Current next step

**Phase 3 — backend foundation:** select an OIDC identity provider, configure its issuer/audience/JWKS values in the private environment file, apply migration 0002, and validate the real authenticated user + tenant onboarding flow. After that, implement tenant-scoped content and schedule routes.
