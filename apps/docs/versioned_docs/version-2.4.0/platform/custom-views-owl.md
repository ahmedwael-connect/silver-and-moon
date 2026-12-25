---
id: custom-views-owl
title: Sandboxed Custom Views (POS & OWL)
sidebar_position: 15
---

# Sandboxed Custom Views (`v2.4.0`)

Silver & Moon `v2.4.0` introduces sandboxed **Custom Views** (`M54`–`M55`) — full-fidelity interactive workspaces (such as a Point of Sale terminal) packaged inside `.smapp` files and rendered inside a hardened iframe sandbox.

## Package Structure (`customViews[]`)

Each entry in `customViews[]` conforms to `SmappCustomViewSchema`:

```json
{
  "apiName": "pos_terminal",
  "label": "POS Terminal",
  "description": "Live sandboxed Point of Sale custom view powered by window.sm bridge.",
  "icon": "ShoppingBag",
  "fullScreen": true,
  "enabled": true,
  "allowedRoles": [],
  "sourceHtml": "<div id=\"pos-products\"></div>",
  "sourceCss": ".pos-grid { display: grid; gap: 1rem; }",
  "sourceTs": "const res = await window.sm.records.list('sales', 'product', { limit: 24 });"
}
```

## Security & Runtime Bridge

- Custom views compile safely in an isolated build step and execute inside a sandboxed iframe (`allow-scripts`) with strict CSP isolation.
- All data access flows through the typed `window.sm` postMessage bridge, which enforces company scope, RBAC permissions, and record rules server-side.
- Set `fullScreen: true` for kiosk-style workspaces like `pos_terminal` that claim the full viewport height inside the app shell.
- `validate-smapp.mjs` verifies uniqueness of `customViews[].apiName` and schema conformance across all packaged views.
