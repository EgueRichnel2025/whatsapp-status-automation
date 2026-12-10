# Contract acceptance tests

**Status:** Draft v1 — Phase 2<br>
These tests are release gates for the service contracts. They can initially run against mocks and a local database.

## Product API and tenant security

- [ ] A user from tenant A cannot read, update, delete, or schedule tenant B content by changing an ID.
- [ ] A client-supplied `tenant_id` cannot override the tenant derived from authentication.
- [ ] Media download authorization is tenant-scoped and expires.
- [ ] Provider credentials and session material never appear in API responses or logs.

## Content and media

- [ ] Text-only content is accepted when within configured limits.
- [ ] Unsupported MIME type is rejected before scheduling.
- [ ] File size and duration limits are validated against the active capability set.
- [ ] Missing or expired media object is detected before dispatch.
- [ ] Deleting/archiving content with future schedules follows an explicit product rule.

## Scheduling

- [ ] One-time schedule stores UTC execution time and original IANA timezone.
- [ ] Recurring schedule respects daylight-saving transitions where applicable.
- [ ] `Africa/Porto-Novo` local-time schedule resolves to the intended UTC instant.
- [ ] Paused schedules do not enqueue work.
- [ ] Cancellation before dispatch prevents publication.
- [ ] Concurrent scheduler instances do not create duplicate jobs.

## Idempotency and execution

- [ ] Same tenant + same idempotency key + same payload returns the original publication.
- [ ] Same tenant + same key + different payload returns `409 IDEMPOTENCY_CONFLICT`.
- [ ] Different tenants may independently use the same idempotency key.
- [ ] Expired worker lease can be recovered safely.
- [ ] Retryable provider failure follows bounded backoff.
- [ ] Non-retryable validation/auth/policy failure is not retried automatically.
- [ ] Ambiguous timeout becomes `unknown` and is not blindly resent.
- [ ] Provider acknowledgement is not represented as confirmed publication.

## Connector conformance

- [ ] Mock and each future provider adapter pass the same conformance suite.
- [ ] Unknown provider connection is rejected.
- [ ] Cross-tenant connection mapping is rejected.
- [ ] Callback signature and timestamp are verified where supported.
- [ ] Duplicate callback event is processed once.
- [ ] Callback for disabled/unknown connection is rejected.
- [ ] Provider error details are normalized and secrets redacted.

## Observability and operations

- [ ] Correlation ID is present from API request through worker and connector.
- [ ] Each attempt records start/end time, attempt number, outcome, and normalized error.
- [ ] Logs do not contain access tokens, QR codes, session files, raw phone numbers, or signed media URLs.
- [ ] Queue backlog, expired leases, failed jobs, and disconnected connections are measurable.
- [ ] Backup, retention, and deletion behavior is documented before production.

## Gate

No real customer account is eligible for pilot until the WhatsApp policy/legal gate in Phase 1 is resolved, even if all mock contract tests pass.
