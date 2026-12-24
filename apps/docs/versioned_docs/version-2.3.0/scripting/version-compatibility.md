---
sidebar_position: 8
title: Version Compatibility
---

# Zero-Rewrite Version Compatibility Engine (`M24`)

Silver & Moon `v2.0.0` includes a **Zero-Rewrite Version Compatibility Engine** so `v1.0` and `v1.5` `.smapp` packages and scripts continue to import and execute without manual rewrites.

## `formatVersion`, `sdkVersion` & `minPlatformVersion`

- **`formatVersion`:** Supports `1` (legacy) and `2` (`v2.0.0` canonical export format).
- **`manifest.sdkVersion` / `scripts[].sdkVersion`:** `"1.0" | "1.5" | "2.0"`.
- **`manifest.minPlatformVersion`:** Optional semver floor. Packages requiring a newer platform return `422 PLATFORM_VERSION_TOO_OLD`; packages with `formatVersion > 2` return `422 UNSUPPORTED_FORMAT_VERSION`.

## Automatic `v1 -> v2` Migration & Signature Safety

When importing a `formatVersion: 1` `.smapp` package:

1. Ed25519 signature verification (`verifySmappPackageSignature`) runs **first** on the raw incoming payload.
2. Deterministic `v1 -> v2` manifest migration upgrades metadata (`sdkVersion`, `minPlatformVersion`, `depends`) in memory without altering user data.
3. The **Compatibility & Auto-Migration** banner in Builder -> Packages previews any applied migrations before you apply the plan.

## Runtime Shims (`ctx.runtime`)

Every script receives frozen runtime metadata:

```ts
ctx.runtime = {
  sdkVersion: "1.0" | "1.5" | "2.0",
  platformVersion: "2.0.0",
};
```

Scripts targeting `"1.0"` or `"1.5"` automatically receive compatibility shims (such as `db.find` alias and plain-object hook return auto-wrapping) and record non-blocking telemetry in `_sys_compat_notices`.

## Upgrading an App in Builder

Open **Builder -> Models -> App Compatibility** (`GET /meta/apps/:appId/compatibility`) to inspect applied migrations, view or clear runtime compatibility notices, and upgrade the app's `sdkVersion` to `"2.0"` when ready (`PATCH /meta/apps/:appId/compatibility`).
