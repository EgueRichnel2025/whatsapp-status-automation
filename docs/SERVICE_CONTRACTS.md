# Service contracts

**Status:** Draft v1 — Phase 2<br>
**Scope:** Provider-neutral contracts for the WhatsApp Status Automation platform.

## 1. Service boundaries

| Component | Owns | Must not own |
|---|---|---|
| Web client | User interaction, local form state, upload initiation | Tenant authorization, publication truth, provider secrets |
| Product API | Authentication, tenant authorization, business rules, content metadata, schedules, publication records | WhatsApp session files, provider-specific behavior |
| Database | Durable product state and transactional outbox | Media bytes, provider runtime |
| Media storage | Original media objects and derived assets | Scheduling and publication state |
| Scheduler / worker | Finding due work, leasing jobs, bounded retries | Declaring provider success without connector evidence |
| WhatsApp connector | Provider adapter, connection mapping, request normalization, callback verification | Product user authentication, customer-facing UI |
| Provider runtime | Provider-specific session and transport | Cross-tenant product data |
| Notification service | Delivery of product notifications | Changing publication outcomes |

A component may initially be deployed in the same process as another component, but its ownership and interface remain separate.

## 2. Communication paths

1. Browser → Product API: HTTPS JSON API; authenticated user context.
2. Product API → database: transactional writes.
3. Product API → media storage: short-lived upload/download authorization; bytes do not pass through the database.
4. Product API → outbox → worker: durable publication-job request.
5. Worker → WhatsApp connector: private authenticated API.
6. Provider → connector callback: signed webhook where supported; otherwise connector-side status polling.
7. Connector → Product API: normalized publication result.
8. Product API → notification service: notification event after durable state update.

The scheduler must not call a provider directly. The connector must not trust tenant identifiers supplied by a browser.

## 3. Shared conventions

- Identifiers: UUID strings.
- Timestamps: RFC 3339 UTC, e.g. `2026-12-10T12:00:00Z`.
- User-selected recurrence timezone: IANA identifier, e.g. `Africa/Porto-Novo`.
- Tenant scope: derived from authenticated server-side identity. A client-supplied `tenant_id` is never authorization.
- Correlation: accept or create `X-Correlation-ID`; propagate it across services.
- Idempotency: mutating requests that can create work accept `Idempotency-Key`.
- Internal service calls: private network plus service authentication; never expose provider admin keys to browsers.
- Errors: stable machine-readable code, safe message, retryability, and correlation ID.
- Logs: redact credentials, session material, message content, phone numbers, and signed URLs.

## 4. Error envelope

```json
{
  "error": {
    "code": "CONNECTION_UNAVAILABLE",
    "message": "The connected WhatsApp account is not available.",
    "retryable": true,
    "correlation_id": "8b7d7f2e-..."
  }
}
```

HTTP status and error code must be consistent. Clients must branch on `code`, not parse human-readable messages.

## 5. Publication lifecycle

Canonical product states:

- `scheduled`: publication is planned and not yet due.
- `queued`: due work is durably enqueued.
- `leased`: a worker owns a time-limited lease.
- `processing`: connector attempt is in progress.
- `accepted`: provider acknowledged receipt, but publication is not independently confirmed.
- `published`: the strongest available evidence confirms publication.
- `failed`: terminal failure for this attempt or job according to retry policy.
- `unknown`: outcome cannot safely be determined (for example, timeout after provider may have accepted the request).
- `needs_attention`: user or operator action is required.
- `cancelled`: cancelled before an irreversible provider action.

Do not translate provider HTTP 200 or message acceptance automatically into `published`. Persist the evidence level and provider operation identifier.

## 6. Delivery semantics and duplicate prevention

The system provides **at-least-once job processing**, not magical exactly-once external delivery.

- A unique idempotency key is created for each intended publication.
- Enforce uniqueness on `(tenant_id, idempotency_key)`.
- Repeating the same key and same payload returns the existing publication.
- Reusing the same key with a different payload returns `409 IDEMPOTENCY_CONFLICT`.
- Worker leases expire and can be recovered.
- A retry is allowed only when the connector reports a retryable failure or confirms no provider operation was accepted.
- A timeout with an ambiguous provider outcome becomes `unknown`; do not blindly resend. Reconcile by provider operation ID/status if possible, otherwise request operator/user review.
- Store attempt number, timestamps, normalized error, and correlation ID.

## 7. Webhook and callback security

When a provider supports callbacks:

- Verify HMAC/signature against the raw request body before parsing.
- Enforce timestamp tolerance and reject stale signatures.
- Deduplicate by provider event ID.
- Map provider session/instance IDs to a server-owned connection record.
- Reject callbacks for unknown or disabled connections.
- Never trust a callback tenant ID as the source of tenant authorization.
- Apply TLS, request size limits, rate limits, and secret redaction.

If the provider cannot sign callbacks, callbacks must not be treated as trusted proof. Use authenticated polling or a documented compensating verification strategy.

## 8. Tenant isolation

- Every tenant-owned record carries `tenant_id`.
- API queries and mutations are tenant-scoped on the server.
- Media object keys are tenant-scoped and access-controlled.
- Connection IDs are opaque references; never expose provider session tokens.
- Connector credentials and session data are isolated per connection.
- Cross-tenant access tests are release blockers.

## 9. Contract evolution

- Public routes are versioned under `/v1`.
- Events include `event_version`.
- Additive optional fields are backward-compatible.
- Renaming/removing fields or changing semantics requires a new version and migration plan.
- Unknown event types must be safely ignored or dead-lettered, not misinterpreted.

## 10. Explicit non-goals

These contracts do not authorize WhatsApp automation or resolve provider terms. Live customer-account integration remains blocked until the applicable policy/legal gate is resolved. Mock connector and provider-neutral workflows may be developed and tested meanwhile.
