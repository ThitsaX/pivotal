# web-outbound

`web-outbound` is the payer-facing API. It starts the send-money flow, calls Mojaloop Hub services, waits for correlated callbacks from `web-inbound`, and stores temporary transfer state in Redis.

## Responsibilities

- Exposes `POST /secured/sendmoney` to start party lookup.
- Exposes `PUT /secured/sendmoney/{transferId}` for `acceptParty` and `acceptQuote`.
- Exposes `GET /secured/transferStatus/{transferId}` to payer/payee DFSPs for audited transfer recovery.
- Exposes `GET /secured/rates?baseCurrency=USD&quoteCurrency=LRD` as an authenticated pass-through to Catalyst's current-rate API.
- Calls Hub `GET /parties`, `POST /quotes`, and `POST /transfers`.
- Subscribes to the FSPIOP response stream published by `web-inbound`.
- Uses Redis for in-flight transfer state and callback timeout tracking.
- Validates optional payer JWT access tokens when `ACCESS_JWT_ENABLED=true`.
- On a government-to-person transfer, fills a blank payer name from the sending DFSP's government payer display name. That name is read and set through web-pivotal `GET` and `PUT /participant/government-payer-display-name`.

## Run Locally

```bash
cp packages/apps/web-outbound/.env.example packages/apps/web-outbound/.env
npm run start:apps-web-outbound:dev
```

Default port: `3200`.

Swagger docs: `http://localhost:3200/v1.0.0/api-docs`.

For a transfer-status or current-rate GET, sign an empty `{}` payload with RS256. The protected
header must contain the exact request `uri`, `method: GET`, the byte-identical
RFC 7231 `date` header, and a fresh unique `nonce`. Pivotal rejects dates outside
the five-minute clock window and rejects nonce reuse through Redis. This stronger
check is mandatory for these endpoints even when `ACCESS_JWT_ENABLED=false`. For
the current-rate endpoint, `uri` includes the exact query string as sent.

The `fspiop-source` must match the transfer's payer or payee FSP. Status is read
from the MySQL `transactions` table, not the TTL-bound Redis transfer cache.

## Required Dependencies

- MySQL database with Pivotal tables.
- Redis for transfer state.
- NATS JetStream for callback correlation.
- Mojaloop Hub endpoints: ALS, quoting-service, ml-api-adapter, and central-ledger.
- Participant/key data in Pivotal DB when JWS or participant validation is enabled.

## Important Env Groups

- `WEB_OUTBOUND_PORT`: HTTP listen port.
- `DB_WRITE_*`, `DB_READ_*`: Pivotal MySQL connections.
- `NATS_URL`: response stream connection.
- `NATS_MAX_RECONNECT_ATTEMPTS`: NATS reconnect cap (`-1` = unlimited, default). Set e.g. `30` or `40` to stop after that many tries.
- `NATS_RECONNECT_TIME_WAIT_MS`: delay between reconnect attempts (default `2000`).
- `REDIS_URL`, `REDIS_CACHE_ITEM_TIMEOUT_MS`: temporary transfer state.
- `FSPIOP_*_URL`: Hub parties, quotes, and transfers endpoints.
- `FSPIOP_SWITCH_ID`: Hub FSP ID expected in FSPIOP headers.
- `CATALYST_URL`, `CATALYST_SOCKET_TIMEOUT_MS`, `CATALYST_CONNECTION_TIMEOUT_MS`: Catalyst current-rate API connection.
- `FSPIOP_USE_JWS`, `FSPIOP_USE_MUTUAL_TLS`: outbound Hub security switches.
- `FSPIOP_OAUTH_TOKEN_URL`, `FSPIOP_OAUTH_CLIENT_ID`, `FSPIOP_OAUTH_CLIENT_SECRET`: optional, all three or none. When set, every Hub request carries a client-credentials bearer token, as the Hub's API gateway requires.
- `PIVOTAL_FSPIOP_RESPONSE_STREAM_NAME`: must match `web-inbound`.
- `ACCESS_JWT_ENABLED`: protects send-money API with payer JWTs.
- `DECIMAL_PLACES`: amount scale validation.
- `CHECK_PAYER_FEE_AS_MANDATORY`: requires the exact `payerProvidedSchemeFee` and `payerProvidedPayerFee` extension keys when accepting a party; their string or number values are normalized and checked against `DECIMAL_PLACES`; defaults to `false`.
- `SUSPICIOUS_TRANSACTION_MONITORING_ENABLED`: master switch for repetitive-pattern checks on acceptParty before Hub quote; defaults to `true`.
- `SUSPICIOUS_TRANSACTION_MONITORING_DURATION_MINUTES`: Redis counter window (TTL) in minutes; `0` disables; defaults to `3`.
- `SUSPICIOUS_TRANSACTION_THRESHOLD`: matching attempts allowed in the window before rejection; `0` disables; defaults to `10`.
- `SUSPICIOUS_TRANSACTION_MATCHING_FIELDS`: comma-separated allowlisted fields for the Redis pattern key (`payerFspId`, `payerIdValue`, `payeeFspId`, `payeeIdValue`, `amount`, optional `currency`).
- `PARTICIPANT_GROUPS`, `PARTICIPANT_GROUP_DEFAULT`, `PARTICIPANT_GROUP_VISIBILITY`: optional DFSP list filtering by participant group. The caller's group comes from the optional `fspiop-source` header; a missing header or unlisted DFSP uses the default group. Unset `PARTICIPANT_GROUPS` returns the full list to everyone. See `docs/operations/dfsp-list-visibility.md`.
- `TEST_ACCEPT_QUOTE_DELAY_MS`, `TEST_ACCEPT_QUOTE_DELAY_PARTICIPANTS`: **test environments only.** Holds back the acceptQuote response by the given milliseconds (max `120000`) for the comma-separated payer DFSP IDs, after the transfer has finished, so a DFSP can test its timeout and GetStatus handling. Off unless both are set; an empty list delays no one; defaults to `0` and empty. A warning is logged at startup while it is on.

## Debug Checklist

- If a request times out with "Callback not received", check `web-inbound` is running and both services use the same `PIVOTAL_FSPIOP_RESPONSE_STREAM_NAME`.
- If lookup is fast but quote/transfer is slow, check Hub quoting and ml-api-adapter logs first.
- If authorization succeeds with the wrong DFSP, verify `FSPIOP-Source` and JWT key ownership in participant records.
- If amounts are rejected, check `DECIMAL_PLACES` and whether the request sends number or string amount values.
- If callbacks arrive but the API still times out, inspect Redis keys and NATS durable/stream state.
