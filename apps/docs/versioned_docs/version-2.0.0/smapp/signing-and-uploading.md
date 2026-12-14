---
id: signing-and-uploading
title: Signing, Locking & Licensing
sidebar_position: 3
---

# Signing, Locking & Offline Licensing (`M8b`)

Paid or commercial `.smapp` applications can be cryptographically signed with **Ed25519** (`node:crypto`), locked against builder edits (`package_managed`), have their script source code sealed, and require an offline customer license token.

## 1. Generate an Ed25519 Publisher Keypair

```bash
pnpm --filter @erp/server package:keygen -- --out-dir ./keys
```

This creates a publisher keypair (e.g., `pub_xxxxxxxxxxxx.priv.pem` and `pub_xxxxxxxxxxxx.pub.pem`).

## 2. Sign, Lock & Seal a `.smapp` Package

```bash
pnpm --filter @erp/server package:sign -- \
  --in service_desk-1.0.0.smapp \
  --out service_desk-1.0.0.signed.smapp \
  --key-id pub_xxxxxxxxxxxx \
  --publisher "Your Company" \
  --private-key ./keys/pub_xxxxxxxxxxxx.priv.pem \
  --locked --seal-scripts --requires-license
```

- `--locked`: Marks the installed app as `package_managed` (preventing destructive edits in the customer's Builder while still allowing safe additive extensions).
- `--seal-scripts`: Strips readable source code from the distributed package while preserving compiled execution.
- `--requires-license`: Requires a valid offline license token in `_sys_app_licenses`.

## 3. Issue an Offline License Token

```bash
pnpm --filter @erp/server package:license -- \
  --app service_desk \
  --licensee "Customer Co." \
  --key-id pub_xxxxxxxxxxxx \
  --private-key ./keys/pub_xxxxxxxxxxxx.priv.pem \
  --expires-at 2027-12-31T23:59:59.000Z \
  --max-companies 5 \
  --out customer-license.json
```
