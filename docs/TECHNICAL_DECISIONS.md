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
