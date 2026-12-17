# web-pivotal

`web-pivotal` is the portal and administration API. It owns IAM, participant setup, audit search, transaction details, and the authenticated report download API.

## Responsibilities

- Runs audit, auth, and participant database migrations at startup.
- Seeds IAM roles, permissions, menus, and the configured admin user.
- Exposes login, refresh, logout, password change, and current-user APIs.
- Exposes participant onboarding, endpoint, currency, and signing-key APIs.
- Exposes participant access-key rotation to replace the public key `web-outbound` uses to verify a DFSP's signed requests (HUB-scoped, never available to DFSP roles or the Hub participant).
- Exposes Activity Audit, Find Transactions, transaction detail, count, and report download APIs.
- Streams generated report ZIP files to authenticated users through the API; it must not expose direct S3 URLs to the portal.

## Run Locally

```bash
cp packages/apps/web-pivotal/.env.example packages/apps/web-pivotal/.env
npm run start:apps-web-pivotal:dev
```

Default port: `3202`.

Health endpoints:

```text
GET /healthz
GET /readyz
```

## Main Route Groups

- `/auth/*`: login, refresh, logout, password change.
- `/auth/me/*`: current user and menu.
- `/admin/*`: IAM users, roles, menus, and permissions.
- `/participant/*`: onboarding, endpoints, currencies, participant signing keys, and access-key rotation (`PUT /participant/access-key`).
- `/hub/*`: Hub currency and signing-key setup.
- `/audit/activity` and `/audit/activity/:id` provide portal activity history.
- `/audit/transactions`: Find Transactions, count, and detail.
- `/audit/transactions/reports`: report request, status, download URL, and download stream.

## Required Dependencies

- MySQL database with Pivotal audit, auth, and participant schemas.
- Central Ledger API for participant-related Hub operations.
- S3 or MinIO for report download proxy reads.
- `report-worker` for asynchronous report generation in normal deployments.

## Important Env Groups

- `WEB_PIVOTAL_PORT`: HTTP listen port.
- `DB_WRITE_*`, `DB_READ_*`: Pivotal MySQL connections.
- `CENTRAL_LEDGER_URL`: Hub participant/admin API base URL.
- `PIVOTAL_IAM_JWT_SECRET`: signing secret for portal JWTs.
- `PIVOTAL_IAM_ADMIN_SEED_EMAIL`, `PIVOTAL_IAM_ADMIN_SEED_TEMP_PASSWORD`: initial admin user.
- `PIVOTAL_IAM_CORS_ALLOWED_ORIGINS`: allowed portal origins.
- `AUDIT_MAX_RESULT_ROWS`: Find Transactions search/count cap.
- `REPORT_DOWNLOAD_WORKER_ENABLED`: keep `false` when a dedicated `report-worker` is running.
- `REPORT_S3_*`: bucket, region, credentials, endpoint, path-style flag, and key prefix.

## Activity Audit

System Hub and DFSP administrators receive `audit.activity.view` by default. Hub viewers can read all events. DFSP viewers can read approved actions affecting their own FSP, where the actor belongs to that FSP or to the Hub. Role and Hub configuration changes, account lockouts, reports, and FSP reassignments are Hub-only. The editor email reflects the current user record. The organisation fields on the event reflect the time of the action.

The list accepts `from` and `to` in UTC with a maximum span of 31 days. The default is the last 24 hours. Filters include `actionCode`, `outcome`, `resourceType`, `resourceId`, `actorUserId`, `targetFspId`, and `transferId`. The page size defaults to 20 with a maximum of 100. Pass the returned `nextCursor` with the same filters for the next page. Event and editor IDs are strings.

Local mutations and their success events commit together. The API classifies a partial or unconfirmed remote outcome as `UNKNOWN`. Hub and Vault operations have a crash window between the remote change and the audit insert. A confirmed remote result is preserved if the audit insert fails, and the API logs an audit-write error for monitoring. Report URL issuance and serving the file are distinct events. The API records the download after it retrieves the file and before it sends the response.

Before deploying, check that the exact identifier `HUB` is unused as a DFSP ID.

```sql
SELECT name FROM participant WHERE name COLLATE utf8mb4_0900_bin = 'HUB'
UNION ALL
SELECT fsp_id FROM participant_key WHERE fsp_id COLLATE utf8mb4_0900_bin = 'HUB'
UNION ALL
SELECT fsp_id FROM users WHERE fsp_id COLLATE utf8mb4_0900_bin = 'HUB';
```

Use one controlled migrator for audit migration `V1_11` and auth migration `V16` before starting the upgraded replicas. Viewers may need to sign in again to receive the new permission. Retain `activity_audit_events` if rolling back the application.

Run `npm run test:activity-audit` to validate the audit model. Set `AUDIT_TEST_MYSQL_URL` to a disposable MySQL server with permission to create and drop a test schema to include the database tests.

## Report Download Notes

`web-pivotal` creates queued report requests and serves download streams. The heavy XLSX/ZIP generation should run in `report-worker`, not inside this HTTP process.

For local MinIO, use:

```text
REPORT_S3_ENDPOINT=http://127.0.0.1:9000
REPORT_S3_FORCE_PATH_STYLE=true
```

For AWS S3, leave `REPORT_S3_ENDPOINT` empty and set the real bucket, region, access key, and secret key through deployment secrets.

## Participant Access-Key Rotation

`PUT /participant/access-key` replaces `participant.accessPublicKey` (the PEM public key `web-outbound` uses to verify a participant's signed requests) for the named participant.

- Guarded by the HUB-scoped permission `participant.access-key.update`. It is never grantable to DFSP-scoped roles, and the Hub participant is rejected.
- The pasted key is validated as a structurally valid PEM public key before it is saved.
- No restart is needed: `web-outbound` refreshes its participant key store from the DB every `PARTICIPANT_KEY_STORE_REFRESH_INTERVAL_SECONDS`, so the new key takes effect on the next refresh and the old key stops being accepted.

## Portal session timeouts

Set `PIVOTAL_IAM_SESSION_IDLE_TIMEOUT_MINUTES` (default `30`) and `PIVOTAL_IAM_SESSION_ABSOLUTE_TIMEOUT_HOURS` (default `12`) on web-pivotal. Both require positive integers; startup rejects idle limits at or below the access-token TTL and absolute limits below the idle limit.

## Debug Checklist

- If login works but refresh fails in browser, check `PIVOTAL_IAM_CORS_ALLOWED_ORIGINS` and the portal API base URL.
- If reports stay `PENDING`, check that `report-worker` is running and `REPORT_DOWNLOAD_WORKER_ENABLED=true` there.
- If reports fail with `SignatureDoesNotMatch`, compare S3 secret key, bucket region, endpoint, and path-style settings.
- If downloads fail after status is `READY`, verify `web-pivotal` has the same S3 read credentials as `report-worker`.
- If Find Transactions misses records, check `app-auditor` and audit table data before changing portal filters.
