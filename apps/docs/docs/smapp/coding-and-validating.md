---
id: coding-and-validating
title: Coding & Validating .smapp Apps
sidebar_position: 2
---

# Coding & Validating `.smapp` Apps

## Local Validation (`pnpm smapp:validate`)

Before uploading or distributing any `.smapp` package, validate it locally with the repository validator (`skills/silver-and-moon/scripts/validate-smapp.mjs`):

```bash
# Validate official starter apps
pnpm smapp:validate starter-apps/*.smapp

# Validate the NovaTech Electronics showcase suite
pnpm smapp:validate showcase/electronics-store/*.smapp

# Validate a custom package or exploded app folder
pnpm smapp:validate path/to/my_app-2.0.0.smapp
pnpm smapp:validate path/to/my_app_folder/
```

### What `validateSmappFiles` Checks

1. **Zod Schema Conformance:** Validates `formatVersion: 1` & `2` `.smapp` files and exploded app folders (`manifest.json` + `scripts/*.ts`) against `SmappPackageSchema` (`packages/shared/dist/index.js`).
2. **Duplicate Detection:** Rejects duplicate model `apiName`s, field `apiName`s, or script `name`s within a package.
3. **Dependency Topology:** Resolves both `manifest.depends` and `manifest.dependencies`, detects missing cross-app dependencies or dependency cycles, and prints the resolved topological install order.
4. **QuickJS / `esbuild` Compilation:** Compiles every non-sealed script in the package (including `env.*` Fluent ORM v3 and `settings.get()`) using `compileScriptSource` (`apps/server/dist/scripting/compiler.js`), including same-app `lib:<name>` bundling and `FORBIDDEN_RULES` checks.

## Uploading & Upgrading in the Platform

1. Open **Builder → Packages** (`/builder/packages`).
2. Upload the `.smapp` file (or install a 1-click app from the **Starter Apps Gallery**).
3. Review the additive M2 schema plan (`planModelChange` / `applyModelChange`) and apply. Upgrading to a newer semver version preserves all existing records while applying additive metadata updates.
