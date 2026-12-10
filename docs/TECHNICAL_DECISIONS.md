# Technical decisions and open questions

This file records decisions and assumptions. Update it when evidence changes the direction of the project.

## Decision log

### DEC-001 — Validate WhatsApp Status publishing before selecting the stack

**Status:** Accepted<br>
**Context:** The central product promise depends on publishing WhatsApp Status content. Provider capabilities and terms differ.<br>
**Decision:** Phase 1 is a proof of feasibility, not full platform development. Use a dedicated test account and do not experiment on customer accounts.<br>
**Consequences:** Backend and workflow design must remain provider-neutral until the integration has been validated.

### DEC-002 — Design for multiple businesses from the beginning

**Status:** Accepted<br>
**Context:** The service is intended for multiple independent businesses, even if the first pilot has one customer.<br>
**Decision:** Model business/tenant ownership explicitly and enforce tenant-scoped access in the backend.<br>
**Consequences:** Tenant isolation must be tested, not assumed. Credentials, media, schedules, and logs must be scoped to the correct tenant.

### DEC-003 — Treat n8n as an implementation option, not the product

**Status:** Provisional<br>
**Context:** n8n can orchestrate workflows, but customers should not need to interact with it.<br>
**Decision:** Keep automation behind the product interface. Evaluate whether n8n, application workers, or a combination is the best execution mechanism after requirements and scale are clearer.<br>
**Consequences:** Business rules and publication state must not exist only inside a visual workflow.

## Open technical questions

- Which integration can publish text, images, and videos as WhatsApp Status?
- What are the applicable terms and risks for each integration?
- Can multiple customer accounts be isolated reliably?
- How are sessions stored, encrypted, refreshed, and revoked?
- What media formats, sizes, and durations are supported?
- What are the rate limits and retry-safe error responses?
- Which backend, frontend, database, object storage, and queue fit the MVP?
- Which tasks belong in n8n and which belong in application code?
- What data retention and customer deletion rules are required?

## Evidence standard

For each technical claim, record the source, date checked, test environment, exact steps, observed result, limitations, and conclusion. Distinguish documented provider capability from behavior verified in our own test.

### DEC-004 — Use PostgreSQL as the relational source of truth

**Status:** Accepted for the MVP data model<br>
**Context:** Tenant membership, scheduling, publication history, idempotency, and transactional event delivery require relational constraints and durable transactions.<br>
**Decision:** Model the product's durable state in PostgreSQL. Store media bytes in object storage and provider session material in a secret store/provider runtime.<br>
**Consequences:** Tenant-owned rows carry `tenant_id`; composite foreign keys and forced Row-Level Security protect tenant boundaries. Deployment and managed database provider remain open.

### DEC-005 — Separate schedule definitions, publications, jobs, and attempts

**Status:** Accepted<br>
**Context:** One recurring schedule can produce many intended publications; each publication can have a durable dispatch job and multiple provider attempts.<br>
**Decision:** Keep these as separate records. Snapshot the content payload for each publication, use tenant-scoped idempotency keys, and retain append-only attempt history.<br>
**Consequences:** Retries do not overwrite history; ambiguous provider outcomes become `unknown` and must be reconciled before another send.

### DEC-006 — Enforce tenant isolation in PostgreSQL as well as the API

**Status:** Accepted in design; implementation requires role review<br>
**Context:** Application-only tenant filtering is too easy to omit in a query.<br>
**Decision:** Enable and force RLS on tenant-owned tables. Set transaction-local user and tenant context only after server-side membership verification.<br>
**Consequences:** Tenant provisioning and cross-tenant background workers require separate, narrowly scoped privileged paths. The general API role must not own tables or bypass RLS.

### DEC-007 — Use FastAPI and Psycopg for the product API

**Status:** Accepted for the first backend implementation

**Context:** The product API is a separate deployable stack. It needs typed HTTP request/response contracts, PostgreSQL access, health checks, and an implementation path that does not couple business rules to a WhatsApp provider.

**Decision:** Implement the API in Python 3.14 with FastAPI, Uvicorn, and Psycopg 3 connection pooling. Keep the existing SQL migration as the schema source of truth; do not create tables automatically during API startup. Use synchronous database endpoints with the Psycopg connection pool initially; FastAPI runs normal path operations in its worker threadpool. Add async handlers only where the called I/O library is genuinely awaitable.

**Consequences:**
- The backend lives in its own `backend/` directory, with its own environment, dependency lock, tests, and deployment configuration.
- PostgreSQL is accessed with a restricted login role that inherits the non-login `whatsapp_app` role.
- The API login must not own tables, be a superuser, or have `BYPASSRLS`.
- Tenant context will be set transaction-locally only after authentication and membership checks are implemented.
- The first implementation slice provides liveness/readiness endpoints only. No business route may be added before authentication and tenant context are enforced.
- FastAPI, Psycopg, and Uvicorn versions are pinned through the backend lockfile after local tests pass.

### DEC-008 — Use provider-neutral OIDC JWT verification for API authentication

**Status:** Accepted as the authentication interface; identity provider selection remains open.

**Context:** The API needs verifiable user identity without storing customer passwords or coupling business logic to a specific identity vendor. The existing users table stores an external subject, not credentials.

**Decision:** Verify bearer access tokens using the provider's JWKS endpoint. Pin the exact issuer and API audience in private configuration; require expiry, issued-at, issuer, audience and subject claims; allow only RS256 or ES256; use the issuer+subject pair as the stable local identity. Email is profile data, not the authentication key. Explicitly unverified email claims are rejected.

**Consequences:**
- No mock authentication or local bypass is enabled.
- No identity provider has been selected yet. Protected endpoints fail closed until OIDC settings are configured.
- The API never accepts a client-supplied tenant ID as proof of membership.
- User profile synchronization is constrained by RLS and column-level PostgreSQL grants.
- Tenant onboarding uses a narrow database function to atomically create the tenant and first owner membership.
- A compromised API database credential can forge custom PostgreSQL session settings; token verification, parameterized SQL, narrow application dependencies and secret protection remain part of the trusted computing boundary.
