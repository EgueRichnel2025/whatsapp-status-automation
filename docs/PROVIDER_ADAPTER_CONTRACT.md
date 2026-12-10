# WhatsApp provider adapter contract

**Status:** Draft v1 — provider-neutral<br>
**Purpose:** Keep product behavior independent from WAHA, Evolution API, or a future authorized provider.

## 1. Core concepts

- **Connection:** a tenant-owned link to one external WhatsApp account/session.
- **Provider instance:** provider-specific runtime identifier; internal only.
- **Publication:** one intended Status publication with a stable idempotency key.
- **Capability:** a provider feature verified by documentation and/or controlled tests.

A provider adapter is instantiated with server-side configuration for exactly one provider environment. Every operation receives an internal connection reference and resolves it to the correct provider instance server-side.

## 2. Interface

Illustrative language-neutral interface:

```text
getCapabilities() -> CapabilitySet

startConnection(connectionId)
  -> ConnectionChallenge

getConnectionStatus(connectionId)
  -> ConnectionStatus

disconnect(connectionId)
  -> DisconnectResult

publishStatus(connectionId, payload, idempotencyKey)
  -> PublishResult

getPublicationStatus(connectionId, providerOperationId)
  -> PublicationStatus
```

The connection-start operation is disabled for production use while the policy/legal gate is unresolved. A mock implementation may simulate the lifecycle.

## 3. Capability model

Capabilities are explicit booleans/limits, never inferred from provider name:

- text Status
- image Status
- video Status
- supported MIME types
- maximum upload size
- maximum video duration
- maximum caption/text length
- provider-side idempotency support
- publication status lookup
- signed callbacks
- connection health lookup

Unknown capability means unsupported until verified. Record evidence, provider version, test date, and limitations.

## 4. Normalized request

```json
{
  "publication_id": "uuid",
  "connection_id": "uuid",
  "idempotency_key": "uuid",
  "content": {
    "text": "Today's menu",
    "media": {
      "media_id": "uuid",
      "download_url": "short-lived-server-authorized-url",
      "mime_type": "image/jpeg",
      "size_bytes": 245000
    }
  },
  "correlation_id": "uuid"
}
```

Exactly one media item may be included in the first adapter contract. Multiple media/status sequencing is deferred until provider behavior and product UX are validated.

## 5. Normalized result

```json
{
  "state": "accepted",
  "provider": "mock",
  "provider_operation_id": "opaque-provider-reference",
  "confirmation_level": "provider_ack",
  "retryable": false,
  "error": null
}
```

Allowed states: `accepted`, `published`, `failed`, `unknown`.<br>
Confirmation levels: `none`, `provider_ack`, `confirmed`.

## 6. Normalized error codes

| Code | Meaning | Default retry policy |
|---|---|---|
| `CONNECTION_UNAVAILABLE` | Session offline/disconnected | Retry after reconnect; do not hot-loop |
| `AUTH_REQUIRED` | Re-authentication required | No automatic retry |
| `RATE_LIMITED` | Provider throttled request | Retry only after supplied/backoff delay |
| `UNSUPPORTED_MEDIA` | Format/size/duration not supported | No retry without content change |
| `INVALID_PAYLOAD` | Request invalid | No retry |
| `POLICY_RESTRICTED` | Provider/policy restriction | No automatic retry; escalate |
| `TRANSIENT_PROVIDER_ERROR` | Known temporary provider error | Bounded retry |
| `TIMEOUT_UNKNOWN` | Request timed out with ambiguous outcome | Reconcile; never blindly resend |
| `PROVIDER_CONFIGURATION_ERROR` | Connector/provider setup issue | Operator action |

## 7. Isolation and security

- One provider session/instance per tenant connection unless the provider's isolation model proves a stronger safe boundary.
- Provider global keys remain in server secret storage.
- Frontend receives neither provider keys nor session credentials.
- Do not log QR payloads, authentication tokens, session files, or raw provider bodies.
- Store provider session files outside source control, encrypted at rest, with restricted filesystem access and backup/deletion policy.
- Apply per-tenant quotas and concurrency limits.
- Validate that a provider instance belongs to the requested internal connection before every operation.

## 8. Adapter conformance requirements

Every adapter must pass the same suite:

1. Capabilities are explicit and stable.
2. Unknown connection is rejected.
3. Cross-tenant connection reference is rejected.
4. Disconnected session maps to `CONNECTION_UNAVAILABLE`.
5. Invalid media maps to `UNSUPPORTED_MEDIA` or `INVALID_PAYLOAD`.
6. Same idempotency key cannot create a second operation.
7. Ambiguous timeout maps to `unknown`.
8. Provider errors are normalized without leaking secrets.
9. Disconnect is idempotent.
10. Status lookup does not falsely promote acknowledgement to confirmation.

## 9. Provider gate

The adapter interface is not permission to deploy an unofficial WhatsApp Web integration. Before enabling a real adapter against customer accounts, obtain a documented policy/legal decision and verify the provider's current terms, security posture, and operational behavior. Until then, only mock/local test adapters are enabled.
