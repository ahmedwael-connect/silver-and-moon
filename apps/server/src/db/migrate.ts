import { Migrator, type Migration, type MigrationProvider } from "kysely/migration";
import type { DbClient } from "./client.js";
import { initSysMetaMigration } from "./migrations/001_init_sys_meta.js";
import { metadataCatalogMigration } from "./migrations/002_metadata_catalog.js";
import { rebuildSupportMigration } from "./migrations/003_rebuild_support.js";
import { permissionsMigration } from "./migrations/004_permissions.js";
import { authMigration } from "./migrations/005_auth.js";
import { multiCompanyMigration } from "./migrations/006_multi_company.js";
import { modelSettingsMigration } from "./migrations/007_model_settings.js";
import { scriptingMigration } from "./migrations/008_scripting.js";
import { declarativeRulesMigration } from "./migrations/009_declarative_rules.js";
import { actionsMigration } from "./migrations/010_actions.js";
import { wizardsMigration } from "./migrations/011_wizards.js";
import { sequencesMigration } from "./migrations/012_sequences.js";
import { historyAndArchivesMigration } from "./migrations/013_history_and_archives.js";
import { workflowsMigration } from "./migrations/014_workflows.js";
import { jobsAndSchedulesMigration } from "./migrations/015_jobs_and_schedules.js";
import { notificationsMigration } from "./migrations/016_notifications.js";
import { attachmentsMigration } from "./migrations/017_attachments.js";
import { printTemplatesMigration } from "./migrations/018_print_templates.js";
import { searchExtensionsMigration } from "./migrations/019_search_extensions.js";
import { indexesAndDashboardsMigration } from "./migrations/020_indexes_and_dashboards.js";
import { integrationsMigration } from "./migrations/021_integrations.js";
import { packagesMigration } from "./migrations/022_packages.js";
import { signedLockedPackagesMigration } from "./migrations/023_signed_locked_packages.js";
import {
  ensureAppUserGrants,
  rlsAndCompositeFksMigration,
} from "./migrations/024_rls_and_composite_fks.js";
import { o2mAndM2mRelationsMigration } from "./migrations/025_o2m_and_m2m_relations.js";
import { appIconsMigration } from "./migrations/026_app_icons.js";
import { savedViewsMigration } from "./migrations/027_saved_views.js";
import { scriptingV2AndSecretsMigration } from "./migrations/028_scripting_v2_and_secrets.js";
import { devModeChatterActivitiesMigration } from "./migrations/029_dev_mode_chatter_activities.js";
import { appMenusAndSettingsMigration } from "./migrations/030_app_menus_and_settings.js";
import { versionCompatibilityMigration } from "./migrations/031_version_compatibility.js";
import { appGalleryLifecycleMigration } from "./migrations/032_app_gallery_lifecycle.js";
import { rlsHookHelpersMigration } from "./migrations/033_rls_hook_helpers.js";
import { recordRulesAndFieldAclMigration } from "./migrations/034_record_rules_and_field_acl.js";
import { fieldAttachmentsMigration } from "./migrations/035_field_attachments.js";
import { multiWorkflowsMigration } from "./migrations/036_multi_workflows.js";
import { appHomeDashboardMigration } from "./migrations/037_app_home_dashboard.js";
import { customViewsMigration } from "./migrations/038_custom_views.js";
import { printEngineV2Migration } from "./migrations/039_print_engine_v2.js";
import { emailTemplatesMigration } from "./migrations/040_email_templates.js";
import { multiCurrencyMigration } from "./migrations/041_multi_currency.js";
import { immutableLedgerMigration } from "./migrations/042_immutable_ledger.js";
import { docConversionsMigration } from "./migrations/043_doc_conversions.js";
import { automationsMigration } from "./migrations/044_automations.js";
import { portalLinksMigration } from "./migrations/045_portal_links.js";
import { customViewsV2Migration } from "./migrations/046_custom_views_v2.js";
import { rlsM58M65GrantsMigration } from "./migrations/047_rls_m58_m65_grants.js";
import { rlsChatterSystemHelperMigration } from "./migrations/048_rls_chatter_system_helper.js";
import { modelExtensionsMigration } from "./migrations/049_model_extensions.js";
import { printTemplateDesignMigration } from "./migrations/050_print_template_design.js";

const migrations: Record<string, Migration> = {
  "001_init_sys_meta": initSysMetaMigration,
  "002_metadata_catalog": metadataCatalogMigration,
  "003_rebuild_support": rebuildSupportMigration,
  "004_permissions": permissionsMigration,
  "005_auth": authMigration,
  "006_multi_company": multiCompanyMigration,
  "007_model_settings": modelSettingsMigration,
  "008_scripting": scriptingMigration,
  "009_declarative_rules": declarativeRulesMigration,
  "010_actions": actionsMigration,
  "011_wizards": wizardsMigration,
  "012_sequences": sequencesMigration,
  "013_history_and_archives": historyAndArchivesMigration,
  "014_workflows": workflowsMigration,
  "015_jobs_and_schedules": jobsAndSchedulesMigration,
  "016_notifications": notificationsMigration,
  "017_attachments": attachmentsMigration,
  "018_print_templates": printTemplatesMigration,
  "019_search_extensions": searchExtensionsMigration,
  "020_indexes_and_dashboards": indexesAndDashboardsMigration,
  "021_integrations": integrationsMigration,
  "022_packages": packagesMigration,
  "023_signed_locked_packages": signedLockedPackagesMigration,
  "024_rls_and_composite_fks": rlsAndCompositeFksMigration,
  "025_o2m_and_m2m_relations": o2mAndM2mRelationsMigration,
  "026_app_icons": appIconsMigration,
  "027_saved_views": savedViewsMigration,
  "028_scripting_v2_and_secrets": scriptingV2AndSecretsMigration,
  "029_dev_mode_chatter_activities": devModeChatterActivitiesMigration,
  "030_app_menus_and_settings": appMenusAndSettingsMigration,
  "031_version_compatibility": versionCompatibilityMigration,
  "032_app_gallery_lifecycle": appGalleryLifecycleMigration,
  "033_rls_hook_helpers": rlsHookHelpersMigration,
  "034_record_rules_and_field_acl": recordRulesAndFieldAclMigration,
  "035_field_attachments": fieldAttachmentsMigration,
  "036_multi_workflows": multiWorkflowsMigration,
  "037_app_home_dashboard": appHomeDashboardMigration,
  "038_custom_views": customViewsMigration,
  "039_print_engine_v2": printEngineV2Migration,
  "040_email_templates": emailTemplatesMigration,
  "041_multi_currency": multiCurrencyMigration,
  "042_immutable_ledger": immutableLedgerMigration,
  "043_doc_conversions": docConversionsMigration,
  "044_automations": automationsMigration,
  "045_portal_links": portalLinksMigration,
  "046_custom_views_v2": customViewsV2Migration,
  "047_rls_m58_m65_grants": rlsM58M65GrantsMigration,
  "048_rls_chatter_system_helper": rlsChatterSystemHelperMigration,
  "049_model_extensions": modelExtensionsMigration,
  "050_print_template_design": printTemplateDesignMigration,
};

const staticMigrationProvider: MigrationProvider = {
  async getMigrations() {
    return migrations;
  },
};

export async function runMigrations(db: DbClient): Promise<void> {
  const migrator = new Migrator({
    db,
    provider: staticMigrationProvider,
  });

  const { error, results } = await migrator.migrateToLatest();

  for (const result of results ?? []) {
    if (result.status === "Error") {
      throw new Error(`Migration "${result.migrationName}" failed`);
    }
  }

  if (error !== undefined) {
    throw error instanceof Error ? error : new Error(String(error));
  }

  // Re-ensure idempotent sm_app_user grants on boot (e.g. after pg_restore --no-privileges).
  await ensureAppUserGrants(db);
}
