# OpenWA 82-requirement compliance

Baseline commit: 8feadb97af11bf17d88c7e924dc14c0d27293969 on main.

Working tree contains unpublished multi-tenancy work. MULTITENANCY_ENABLED stays false. Statuses below judge the releasable tree plus that unpublished work, and do not treat unpublished code as production-complete.

| ID | Pri | Status | Remaining gap |
|---|---|---|---|
| WA-001 | P0 | PARTIALLY IMPLEMENTED | Dashboard builds and production UI loads. Acceptance requires official Cloud pages without a Web session; Cloud page is admin status/test only. |
| WA-002 | P0 | PARTIALLY IMPLEMENTED | NestJS API is the production server. Not booted this session in a Cloud-only configuration. |
| WA-003 | P0 | PARTIALLY IMPLEMENTED | TypeORM supports Postgres and SQLite. Main/auth DB can remain SQLite while messaging uses Postgres. Rollback drill not run. Production DB type not reconfirmed this session. |
| WA-004 | P0 | PARTIALLY IMPLEMENTED | BullMQ/Redis exists for webhooks and ingress and is optional. No Cloud campaign queue. Worker-restart preservation for Cloud sends is absent. |
| WA-005 | P0 | PARTIALLY IMPLEMENTED | Local and S3-compatible storage exist. Tenant-scoped retention acceptance is not met. |
| WA-006 | P0 | IMPLEMENTED – TESTING REQUIRED | Dockerfile, compose, and Render deploy exist. This session did not rebuild the QA image. |
| WA-007 | P1 | PARTIALLY IMPLEMENTED | Socket.IO gateway exists. Events are not proven tenant-scoped while MULTITENANCY_ENABLED is false. |
| WA-008 | P0 | IMPLEMENTED – TESTING REQUIRED | Env Cloud config fails closed when disabled. Runtime credentials were not printed or validated against Graph. |
| WA-009 | P0 | BLOCKED BY EXTERNAL DEPENDENCY | Connection-test route exists. No Graph response for the production phone was captured. |
| WA-010 | P0 | BLOCKED BY EXTERNAL DEPENDENCY | Template send API exists. No opted-in recipient delivery evidence. |
| WA-011 | P0 | PARTIALLY IMPLEMENTED | Text send API exists. No 24-hour window gate. |
| WA-012 | P0 | BLOCKED BY EXTERNAL DEPENDENCY | Media send API exists. No delivered media evidence. |
| WA-013 | P0 | COMPLETED AND TESTED | GET challenge and POST HMAC rejection are unit-tested. |
| WA-014 | P0 | COMPLETED AND TESTED | Unique eventKey ledger skips duplicate processing. |
| WA-015 | P0 | IMPLEMENTED – TESTING REQUIRED | Working tree awaits ledger insert before HTTP 200 and returns 500 if insert throws. Not released: the same files contain unpublished tenant routing and a tenantId column without... |
| WA-016 | P0 | PARTIALLY IMPLEMENTED | Graph version is pinned (default v22.0). No contract test against current Meta changelog. |
| WA-017 | P0 | NOT IMPLEMENTED | No sender quality rating reader or Cloud limit halt scheduler. |
| WA-018 | P0 | BLOCKED BY EXTERNAL DEPENDENCY | No retained QA evidence of connection, send, delivery, and reply. |
| WA-019 | P0 | PARTIALLY IMPLEMENTED | Session-scoped contact code is not a tenant Cloud contact record with custom attributes. |
| WA-020 | P0 | PARTIALLY IMPLEMENTED | Message Tester CSV is a Web bulk composer, not a mapped consent import with error export. |
| WA-021 | P1 | NOT IMPLEMENTED | No Cloud contact tag model meeting the acceptance criteria. |
| WA-022 | P0 | NOT IMPLEMENTED | No consent registry with scope, source, time, and evidence. |
| WA-023 | P0 | NOT IMPLEMENTED | No STOP/opt-out suppression that blocks queued Cloud sends. |
| WA-024 | P1 | NOT IMPLEMENTED | No Cloud audience segments. |
| WA-025 | P1 | NOT IMPLEMENTED | No contact history and merge for Cloud contacts. |
| WA-026 | P0 | NOT IMPLEMENTED | Internal template store is not a Meta WABA template sync. |
| WA-027 | P1 | NOT IMPLEMENTED | No create/submit flow to Meta template review. |
| WA-028 | P0 | PARTIALLY IMPLEMENTED | Web personalization preview exists. Cloud template DTO does not block missing variables per recipient. |
| WA-029 | P0 | NOT IMPLEMENTED | No sync that blocks paused or rejected Meta templates at dispatch. |
| WA-030 | P0 | NOT IMPLEMENTED | Bulk campaigns still use Web engines. No official Cloud campaign and recipient persistence. |
| WA-031 | P0 | NOT IMPLEMENTED | No Cloud scheduler with client timezone. |
| WA-032 | P0 | NOT IMPLEMENTED | No Cloud campaign draft and approval. |
| WA-033 | P0 | PARTIALLY IMPLEMENTED | Pause/resume/cancel exist for Web bulk batches only. |
| WA-034 | P0 | PARTIALLY IMPLEMENTED | Graph client retries some transient errors. No ambiguous-send hold or Cloud campaign classification. |
| WA-035 | P0 | NOT IMPLEMENTED | No persistent campaign-recipient-step idempotency ledger. |
| WA-036 | P0 | NOT IMPLEMENTED | No frequency cap or quiet-hours gate before Cloud dispatch. |
| WA-037 | P0 | NOT IMPLEMENTED | No budget cap reservation. |
| WA-038 | P0 | PARTIALLY IMPLEMENTED | Single Cloud send routes can be used as a manual test. No consented pre-launch test-send workflow. |
| WA-039 | P1 | NOT IMPLEMENTED | No retargeting audience from prior Cloud results. |
| WA-040 | P0 | NOT IMPLEMENTED | Inbound content is not persisted to an inbox. Ledger stores hash and metadata only. |
| WA-041 | P0 | PARTIALLY IMPLEMENTED | Chats UI is the Web-engine inbox, not Cloud threads. |
| WA-042 | P0 | NOT IMPLEMENTED | Free-form Cloud text is not rejected outside the customer-service window. |
| WA-043 | P1 | NOT IMPLEMENTED | No Cloud assignment or round-robin. |
| WA-044 | P1 | NOT IMPLEMENTED | No Cloud private notes or canned replies. |
| WA-045 | P1 | NOT IMPLEMENTED | No Cloud conversation state machine. |
| WA-046 | P1 | NOT IMPLEMENTED | No Cloud agent collision lock. |
| WA-047 | P1 | NOT IMPLEMENTED | No lead pipeline. |
| WA-048 | P1 | NOT IMPLEMENTED | No tasks and reminders. |
| WA-049 | P1 | NOT IMPLEMENTED | No lead source attribution. |
| WA-050 | P1 | NOT IMPLEMENTED | No custom deal fields. |
| WA-051 | P1 | PARTIALLY IMPLEMENTED | Keyword rules run on Web-engine inbound, not as a Cloud campaign auto-reply product. |
| WA-052 | P0 | NOT IMPLEMENTED | No lead-created Cloud acknowledgement trigger. |
| WA-053 | P1 | NOT IMPLEMENTED | No visual workflow builder. |
| WA-054 | P1 | NOT IMPLEMENTED | No drip sequences with stop conditions. |
| WA-055 | P1 | PARTIALLY IMPLEMENTED | Gemini has business-hours and handover concepts. Not a Cloud opt-out handoff product. |
| WA-056 | P2 | NOT IMPLEMENTED | No WhatsApp Flows. |
| WA-057 | P2 | PARTIALLY IMPLEMENTED | Gemini assistant exists and can see a Cloud text hook. It does not enforce consent, template, and window rules as a product gate. |
| WA-058 | P1 | PARTIALLY IMPLEMENTED | Signed outbound webhooks, retries, and redrive exist for the gateway. Not proven against Cloud campaign events. |
| WA-059 | P0 | PARTIALLY IMPLEMENTED | Signed ingress exists. No Cloud CRM field-mapping product test. |
| WA-060 | P1 | PARTIALLY IMPLEMENTED | n8n documentation/integration exists. Google Sheets is not a tested product connector. |
| WA-061 | P2 | NOT IMPLEMENTED | No Shopify connector. |
| WA-062 | P2 | NOT IMPLEMENTED | No click-to-WhatsApp attribution store. |
| WA-063 | P0 | PARTIALLY IMPLEMENTED | Status webhooks are deduped and audited. They are not linked to campaign recipient rows. |
| WA-064 | P0 | NOT IMPLEMENTED | No Cloud campaign dashboard or export. |
| WA-065 | P1 | NOT IMPLEMENTED | No agent SLA dashboard. |
| WA-066 | P1 | NOT IMPLEMENTED | No conversion analytics. |
| WA-067 | P1 | NOT IMPLEMENTED | No Meta cost versus subscription reconciliation. |
| WA-068 | P0 | PARTIALLY IMPLEMENTED | Uncommitted tenancy modules and two-tenant tests exist. MULTITENANCY_ENABLED remains false. Not production-enabled and not in this release. |
| WA-069 | P0 | PARTIALLY IMPLEMENTED | Uncommitted per-tenant Cloud config entity exists. Production still uses one env connection. Flag remains false. |
| WA-070 | P0 | PARTIALLY IMPLEMENTED | API key roles ADMIN/OPERATOR/VIEWER exist. Workspace owner/admin/manager/agent/viewer is only in unpublished platform code. |
| WA-071 | P0 | PARTIALLY IMPLEMENTED | Uncommitted crypto helper and tenant Cloud secret fields exist. Production credentials remain environment variables. No rotation test in this release. |
| WA-072 | P1 | NOT IMPLEMENTED | No Meta Embedded Signup. |
| WA-073 | P1 | PARTIALLY IMPLEMENTED | Uncommitted plan and quota entities exist. No billing gateway. Flag remains false. |
| WA-074 | P0 | PARTIALLY IMPLEMENTED | Audit log service exists. Tenant-scoped redacted audit is unpublished and not enforced in production. |
| WA-075 | P0 | NOT IMPLEMENTED | No tenant export, deletion, and retention product. |
| WA-076 | P0 | NOT IMPLEMENTED | Web engines remain available. No official-only commercial kill switch. |
| WA-077 | P0 | PARTIALLY IMPLEMENTED | Liveness endpoint works. No alert on Cloud send failure, queue lag, or webhook failure. |
| WA-078 | P0 | PARTIALLY IMPLEMENTED | Backup scripts exist. No restore drill with RPO/RTO evidence. |
| WA-079 | P0 | NOT IMPLEMENTED | No synthetic 3000/day Cloud queue test. Live bulk send was not performed. |
| WA-080 | P0 | BLOCKED BY EXTERNAL DEPENDENCY | End-to-end campaign UAT cannot pass until contacts, consent, templates, and Cloud campaigns exist, and until Meta credentials are available. |
| WA-081 | P0 | PARTIALLY IMPLEMENTED | HMAC rejection is tested. Full cross-tenant production UAT is not done. Isolation flag is off. |
| WA-082 | P0 | PARTIALLY IMPLEMENTED | Repository license is MIT. No signed commercial-obligation or dependency-security release review. |

## Counts

- PARTIALLY IMPLEMENTED: 32
- IMPLEMENTED – TESTING REQUIRED: 3
- BLOCKED BY EXTERNAL DEPENDENCY: 5
- COMPLETED AND TESTED: 2
- NOT IMPLEMENTED: 40
- Total: 82
