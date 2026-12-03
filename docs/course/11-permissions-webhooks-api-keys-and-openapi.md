# Lesson 11: Permissions, Webhooks, API Keys & OpenAPI

## Learning Objectives

- Configure the role permission matrix (`admin` vs `user`) for `service_desk`.
- Create scoped `smk_` API keys and HMAC-SHA256 Webhooks.
- Verify webhook signatures in Node.js and inspect generated OpenAPI 3.1.0 docs.

---

## Concept Explanation

Silver & Moon exposes every app you build as a first-class REST API:

- **Role Permissions:** Stored per `(role, model_id)` for `read`, `create`, `update`, `delete`.
- **Scoped API Keys (`smk_...`):** Issued in `/settings/integrations`, hashed at rest, and scoped to specific roles/companies.
- **Webhooks (Transactional Outbox + SSRF Guard):** Triggered on record events (`create`, `update`, `delete`), delivered asynchronously with an `X-SilverMoon-Signature` HMAC-SHA256 header (`t=<timestamp>,v1=<hex>`).
- **Generated OpenAPI 3.1.0:** `GET /meta/openapi.json` and `GET /data/openapi.json` dynamically reflect your live models and fields.

---

## Hands-On Lab: Permissions, API Key & Webhook

1. **Role Matrix:** Open **Settings → Roles & Permissions** (`/settings/roles`) and verify:
   - `admin`: `read`, `create`, `update`, `delete` = `true` on `customer_asset`, `technician`, `service_ticket`.
   - `user`: `read`, `create`, `update` = `true`, `delete` = `false` on all 3 models.

2. **Create a Scoped API Key:** Open **Settings → Integrations** (`/settings/integrations`) → **API Keys** → create a key scoped to `service_desk` read/write and copy the `smk_...` token (shown once).

3. **Create a Webhook & Verify HMAC-SHA256:**
   Register a webhook on `service_desk.service_ticket` (`events: ["create", "update"]`) with a signing secret. On your receiver (Node.js):

   ```ts
   import { createHmac, timingSafeEqual } from "node:crypto";

   export function verifyWebhookSignature(
     rawBody: string,
     signatureHeader: string,
     secret: string,
   ): boolean {
     const parts = Object.fromEntries(
       signatureHeader.split(",").map((p) => p.split("=") as [string, string]),
     );
     const timestamp = parts.t;
     const v1 = parts.v1;
     if (!timestamp || !v1) return false;
     const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
     return timingSafeEqual(Buffer.from(v1, "hex"), Buffer.from(expected, "hex"));
   }
   ```

4. **Inspect OpenAPI 3.1.0:** Fetch `/data/openapi.json` and confirm `service_desk.service_ticket` paths and schemas are present.

---

## Check Your Work

- A `user` role can create/update tickets but receives `403 PERMISSION_DENIED` on `DELETE`.
- Calling `GET /data/service_desk/service_ticket` with `Authorization: Bearer smk_...` and `X-Company-Id` returns records.

---

## Common Pitfalls

- **Raw body for HMAC:** Always compute the HMAC over the **exact raw request body string**, not re-serialized `JSON.stringify(req.body)`.
- **SSRF protection:** Webhook URLs pointing to loopback/private IP ranges are blocked in production.
