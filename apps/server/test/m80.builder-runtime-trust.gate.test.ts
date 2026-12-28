import type {
  ChatterTimelineResponse,
  ModelWithFieldsDto,
  RelationOptionsResponse,
  WizardDto,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m80-admin-01";

interface IdResponse {
  id: string;
}

describe("M80 Builder & Runtime Trust — Server Gate (D402–D404)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let appId = "";
  let departmentModelId = "";
  let employeeModelId = "";
  let taskModelId = "";
  let empCodeFieldId = "";
  const appApiName = "m80_trust_app";

  const adminHeaders = (): Record<string, string> => ({
    authorization: `Bearer ${ADMIN_TOKEN}`,
  });

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);
    app = await buildApp({
      db,
      databaseUrl: testDb.connectionUri,
      logLevel: "silent",
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      appsPaths: [],
    });
    await app.ready();

    const createAppRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: adminHeaders(),
      payload: {
        apiName: appApiName,
        label: "M80 Trust App",
      },
    });
    expect(createAppRes.statusCode).toBe(201);
    appId = (createAppRes.json() as IdResponse).id;

    // 1. Department model
    const createDeptRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: adminHeaders(),
      payload: {
        apiName: "department",
        label: "Department",
        scope: "company",
        fields: [
          {
            apiName: "name",
            label: "Name",
            type: "text",
            required: true,
            unique: false,
            config: {},
          },
        ],
      },
    });
    expect(createDeptRes.statusCode).toBe(201);
    departmentModelId = (createDeptRes.json() as ModelWithFieldsDto).id;

    // 2. Employee model (code is displayField, name differs from code)
    const createEmpRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: adminHeaders(),
      payload: {
        apiName: "employee",
        label: "Employee",
        scope: "company",
        fields: [
          {
            apiName: "code",
            label: "Code",
            type: "text",
            required: true,
            unique: false,
            config: {},
          },
          {
            apiName: "name",
            label: "Name",
            type: "text",
            required: true,
            unique: false,
            config: {},
          },
          {
            apiName: "department_id",
            label: "Department",
            type: "many_to_one",
            required: false,
            unique: false,
            config: {
              targetModelId: departmentModelId,
              onDelete: "restrict",
            },
          },
        ],
      },
    });
    expect(createEmpRes.statusCode).toBe(201);
    const empModel = createEmpRes.json() as ModelWithFieldsDto;
    employeeModelId = empModel.id;
    empCodeFieldId = empModel.fields.find((f) => f.apiName === "code")?.id ?? "";
    expect(empCodeFieldId).toBeTruthy();

    // Explicitly set employee displayFieldId to `code` so primary label is code (e.g. EMP-2026-0001)
    const patchEmpRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${employeeModelId}/settings`,
      headers: adminHeaders(),
      payload: {
        baseRevision: empModel.revision,
        displayFieldId: empCodeFieldId,
      },
    });
    expect(patchEmpRes.statusCode, patchEmpRes.body).toBe(200);

    // 3. Task model referencing employee (for relation-options) + child O2M on employee
    const createTaskRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: adminHeaders(),
      payload: {
        apiName: "task",
        label: "Task",
        scope: "company",
        fields: [
          {
            apiName: "title",
            label: "Title",
            type: "text",
            required: true,
            unique: false,
            config: {},
          },
          {
            apiName: "employee_id",
            label: "Employee",
            type: "many_to_one",
            required: false,
            unique: false,
            config: {
              targetModelId: employeeModelId,
              onDelete: "set_null",
            },
          },
        ],
      },
    });
    expect(createTaskRes.statusCode).toBe(201);
    const taskModel = createTaskRes.json() as ModelWithFieldsDto;
    taskModelId = taskModel.id;
    const inverseFieldId = taskModel.fields.find((f) => f.apiName === "employee_id")?.id ?? "";
    expect(inverseFieldId).toBeTruthy();

    // Add O2M `tasks` on employee pointing to task.employee_id
    const addO2mRes = await app.inject({
      method: "POST",
      url: `/meta/models/${employeeModelId}/one-to-many-wizard`,
      headers: adminHeaders(),
      payload: {
        mode: "existing_model",
        targetModelId: taskModelId,
        inverseFieldId,
        field: {
          apiName: "tasks",
          label: "Tasks",
        },
      },
    });
    expect(addO2mRes.statusCode, addO2mRes.body).toBe(201);
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
  });

  it("D402: Chatter audit entries resolve many_to_one UUIDs to display names and never emit [object Object] for O2M", async () => {
    // Create two departments
    const engRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/department`,
      headers: adminHeaders(),
      payload: { name: "Engineering" },
    });
    expect(engRes.statusCode).toBe(201);
    const engId = (engRes.json() as { data: IdResponse }).data.id;

    const opsRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/department`,
      headers: adminHeaders(),
      payload: { name: "Operations" },
    });
    expect(opsRes.statusCode).toBe(201);
    const opsId = (opsRes.json() as { data: IdResponse }).data.id;

    // Create employee assigned to Engineering with no tasks
    const createEmpRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/employee`,
      headers: adminHeaders(),
      payload: {
        code: "EMP-2026-0001",
        name: "Ahmed Wael",
        department_id: engId,
      },
    });
    expect(createEmpRes.statusCode).toBe(201);
    const empId = (createEmpRes.json() as { data: IdResponse }).data.id;

    // Update employee: change department to Operations and leave tasks untouched
    const updateEmpRes = await app.inject({
      method: "PATCH",
      url: `/data/${appApiName}/employee/${empId}`,
      headers: adminHeaders(),
      payload: {
        department_id: opsId,
      },
    });
    expect(updateEmpRes.statusCode).toBe(200);

    // Fetch chatter timeline
    const chatterRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/employee/${empId}/chatter`,
      headers: adminHeaders(),
    });
    expect(chatterRes.statusCode).toBe(200);
    const timeline = chatterRes.json() as ChatterTimelineResponse;
    const audits = timeline.items.filter((i) => i.kind === "audit");
    expect(audits.length).toBeGreaterThanOrEqual(2);

    const createAudit = audits.find((a) => a.action === "create");
    expect(createAudit).toBeDefined();
    expect(createAudit?.changedFields?.department_id).toEqual({
      old: null,
      new: "Engineering",
    });
    // Empty O2M should be skipped on create
    expect(createAudit?.changedFields?.tasks).toBeUndefined();

    const updateAudit = audits.find((a) => a.action === "update");
    expect(updateAudit).toBeDefined();
    expect(updateAudit?.changedFields?.department_id).toEqual({
      old: "Engineering",
      new: "Operations",
    });
    // Unchanged empty O2M should be skipped on update
    expect(updateAudit?.changedFields?.tasks).toBeUndefined();

    // Ensure no serialized "[object Object]" appears anywhere in audit items
    expect(JSON.stringify(audits)).not.toContain("[object Object]");
  });

  it("D403: POST /data/:app/:model/relation-options/:field returns subtitle when primary label differs from name", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/task/relation-options/employee_id`,
      headers: adminHeaders(),
      payload: {
        limit: 20,
        offset: 0,
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as RelationOptionsResponse;
    const ahmed = body.items.find((i) => i.label === "EMP-2026-0001");
    expect(ahmed).toBeDefined();
    expect(ahmed?.subtitle).toBe("Ahmed Wael");
  });

  it("D404: POST /meta/wizards with launchButton atomically creates wizard, open_<wizard> script, and _sys_actions button", async () => {
    // Create the handler action script for wizard submission
    const submitScriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId: employeeModelId,
        name: "handle_promote_employee",
        label: "Handle Promote Employee",
        trigger: "action",
        sourceTs: `ui.toast("Promoted", "success");\n`,
      },
    });
    expect(submitScriptRes.statusCode).toBe(201);
    const submitScriptId = (submitScriptRes.json() as IdResponse).id;

    // Create wizard with launchButton
    const createWizRes = await app.inject({
      method: "POST",
      url: "/meta/wizards",
      headers: adminHeaders(),
      payload: {
        appId,
        scriptId: submitScriptId,
        name: "promote_employee",
        title: "Promote Employee",
        fields: [
          {
            apiName: "new_title",
            label: "New Title",
            type: "text",
            required: true,
            config: {},
          },
        ],
        launchButton: {
          modelId: employeeModelId,
          label: "Promote",
          placement: "form",
          variant: "default",
        },
      },
    });
    expect(createWizRes.statusCode).toBe(201);
    const wizard = createWizRes.json() as WizardDto;
    expect(wizard.name).toBe("promote_employee");
    expect(wizard.launchAction).toBeDefined();
    expect(wizard.launchAction?.scriptName).toBe("open_promote_employee");
    expect(wizard.launchAction?.modelId).toBe(employeeModelId);
    expect(wizard.launchAction?.label).toBe("Promote");
    expect(wizard.launchAction?.placement).toBe("form");
    expect(wizard.launchAction?.variant).toBe("default");

    // Verify _sys_scripts row exists with expected name, trigger, and source
    const scriptRow = await db
      .selectFrom("_sys_scripts")
      .selectAll()
      .where("id", "=", wizard.launchAction?.scriptId ?? "")
      .executeTakeFirst();
    expect(scriptRow).toBeDefined();
    expect(scriptRow?.name).toBe("open_promote_employee");
    expect(scriptRow?.trigger).toBe("action");
    expect(scriptRow?.model_id).toBe(employeeModelId);
    expect(scriptRow?.source_ts).toContain('ui.openWizard("promote_employee"');
    expect(scriptRow?.compiled_js.length).toBeGreaterThan(0);

    // Verify _sys_actions row exists bound to that script on the target model
    const actionRow = await db
      .selectFrom("_sys_actions")
      .selectAll()
      .where("id", "=", wizard.launchAction?.actionId ?? "")
      .executeTakeFirst();
    expect(actionRow).toBeDefined();
    expect(actionRow?.script_id).toBe(scriptRow?.id);
    expect(actionRow?.model_id).toBe(employeeModelId);
    expect(actionRow?.label).toBe("Promote");
    expect(actionRow?.placement).toBe("form");
    expect(actionRow?.variant).toBe("default");
  });
});
