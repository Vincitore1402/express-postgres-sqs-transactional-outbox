# Express + PostgreSQL + AWS SQS Transactional Outbox (TypeScript)

This sample shows the **Transactional Outbox** pattern with:
- Express endpoint that writes business data + outbox record in the same DB transaction
- Worker that reads pending outbox events and publishes to AWS SQS
- Tests: unit, DB component, integration, and smoke E2E

## Prerequisites
- Node.js (18+ recommended)
- Docker (running locally)

## Install
```bash
npm install
```

## Run tests
```bash
npm test
```

## Optional: Build
```bash
npm run build
```

## Transactional Outbox (brief)
The transactional outbox pattern guarantees that database state changes and emitted events stay consistent by storing events in an `outbox` table in the same DB transaction as the business update. A separate worker publishes pending outbox rows to a broker (SQS here), then marks each row as `sent` or `failed`.
