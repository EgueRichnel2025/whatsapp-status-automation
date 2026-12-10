# Product brief

**Product:** WhatsApp Status Automation<br>
**Repository:** `whatsapp-status-automation`<br>
**Status:** Draft — discovery phase

## 1. Problem

Restaurants, shops, and small businesses often use WhatsApp Status to promote daily menus, new arrivals, products, and offers. Repeating these publications manually takes time and makes consistent communication harder.

## 2. Product vision

Provide a simple service through which a business prepares content once, chooses when it should appear, and monitors the result. The business owner should not need to understand n8n, APIs, servers, or workflow configuration.

We are selling a business outcome — simpler and more consistent publishing — not access to an automation tool.

## 3. Target users

- Restaurants publishing daily or weekly menus.
- Retailers sharing products, new arrivals, and promotions.
- Small businesses publishing announcements and recurring offers.

## 4. Main user journey

1. A business owner creates an account.
2. The owner connects a WhatsApp account through a supported and validated integration.
3. The owner uploads media and writes publication text.
4. The owner chooses a date, time, and optional recurrence.
5. The platform validates and stores the schedule.
6. The scheduler triggers a publication job at the appropriate time.
7. The integration attempts publication and returns a result.
8. The owner can inspect the history and receive an alert if action is required.

## 5. MVP functional requirements

- **Accounts:** registration, login, business profile, and tenant isolation.
- **Content:** create, edit, archive, and delete text/image/video content, subject to provider capabilities and media limits.
- **Scheduling:** one-time and recurring schedules, timezone-aware execution, pause/resume, and cancellation.
- **WhatsApp connection:** connect, inspect connection state, reconnect, and disconnect.
- **Execution:** queue publication jobs, validate inputs, record attempts, and prevent duplicate execution.
- **History:** show scheduled, processing, published, failed, cancelled, and needs-attention states.
- **Notifications:** inform the owner about failures or expired connections.
- **Administration:** inspect tenants, connections, jobs, and service health without exposing customer secrets.

## 6. Non-functional requirements

- Tenant isolation must be enforced server-side.
- Credentials and session material must never be committed to Git.
- All dates must be stored consistently and executed using the business timezone.
- Jobs must be idempotent; retries must not create duplicate publications.
- Logs must support troubleshooting without leaking tokens, phone numbers, or private media.
- The system must expose clear operational errors and connection health.
- Backups, retention, and deletion policies must be defined before production.

## 7. Out of scope for the first MVP

- Separate native mobile applications in the initial MVP. The first client will be an installable Progressive Web App (PWA), with native packaging considered after validating the app experience.
- Subscription billing and Mobile Money integration.
- Advanced analytics and engagement measurement.
- AI copywriting and automatic media generation.
- Bulk campaigns and audience messaging.
- Multi-channel publishing beyond the validated WhatsApp Status use case.

## 8. Product success criteria

The pilot can be considered successful when a test business can prepare content, schedule it, observe a single correct execution, inspect its outcome, and understand how to recover from a connection or publication failure.

## 9. Critical assumptions to validate

- A suitable integration can publish the required Status formats.
- The integration can support multiple isolated customer accounts.
- Its operating model is compatible with applicable WhatsApp terms and customer expectations.
- Connection persistence, media constraints, rate limits, and failure responses are understood.
- The service can be operated securely without asking customers to share passwords or verification codes.
