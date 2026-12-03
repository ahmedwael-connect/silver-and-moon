import type { PackageInstallRecord } from "@erp/shared";
import { sql } from "kysely";
import type { DbClient } from "../db/client.js";

export async function listPackageHistory(
  db: DbClient,
  options?: { appId?: string; limit?: number },
): Promise<PackageInstallRecord[]> {
  const limit = Math.min(Math.max(options?.limit ?? 50, 1), 200);

  let query = db
    .selectFrom("_sys_package_installs as pi")
    .leftJoin("_sys_users as u", (join) => join.on(sql`u.id::text`, "=", sql`pi.installed_by`))
    .select([
      "pi.id",
      "pi.app_id",
      "pi.app_api_name",
      "pi.package_version",
      "pi.previous_version",
      "pi.mode",
      "pi.checksum_sha256",
      "pi.summary_json",
      "pi.installed_by",
      "pi.installed_at",
      "u.display_name as installed_by_name",
    ])
    .orderBy("pi.installed_at", "desc")
    .limit(limit);

  if (options?.appId) {
    query = query.where("pi.app_id", "=", options.appId);
  }

  const rows = await query.execute();
  return rows.map((r) => ({
    id: r.id,
    appId: r.app_id,
    appApiName: r.app_api_name,
    packageVersion: r.package_version,
    previousVersion: r.previous_version,
    mode: r.mode,
    checksumSha256: r.checksum_sha256,
    summary: r.summary_json,
    installedBy: r.installed_by,
    installedByName: r.installed_by_name ?? null,
    installedAt: r.installed_at.toISOString(),
  }));
}
