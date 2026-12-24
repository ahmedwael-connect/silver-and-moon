---
id: builder-studio-v23
title: Builder Studio v2.3 & ER Diagram
sidebar_position: 11
---

# Builder Studio v2.3 & ER Diagram

Silver & Moon **`v2.3.0`** introduces a cohesive **Split-Screen Builder Studio**, an interactive **Schema ER Diagram**, a **Guided One-to-Many (O2M) Relation Wizard**, and **Docked App Navigation** controls.

## Highlights

- **Pinned App Dock Defaults (`M40`):** Set `manifest.iconConfig.pinned: true` on any preset or uploaded app icon so essential apps appear in the home dock by default. Users can pin/unpin apps interactively.
- **Audit Stabilization & Clean Form Controls (`M41`):** Print templates support deep relational dot-paths (e.g. `{{record.customer_id.full_name}}`), Gallery dependency scans verify `installed_state = "installed"`, and wizards emit structured `VALIDATION_ERROR` aborts on missing dependencies.
- **Split-Screen Builder Studio (`M42`):** Edit model metadata, fields, layout sections, workflows, and scripts in a dual-pane workspace with live preview and instant validation feedback.
- **Guided O2M Wizard & Readonly Sequences (`M43`):** Create linked parent-child (`many_to_one` + `one_to_many`) relationships in a single wizard step, and mark auto-numbered sequence fields with `config.sequenceReadonly: true` (default) so users cannot accidentally overwrite generated document numbers.
- **Interactive ER Diagram (`M44`):** Visualize models, field types, and cross-model foreign key relationships (`many_to_one`, `one_to_many`, `many_to_many`) as an interactive graph inside Builder Studio.
- **Visual Script Studio & Debugger (`M48`):** Author, lint, type-check, and dry-run LunarScript v4 scripts side-by-side with live Monaco IntelliSense, execution logs, and trace output.
