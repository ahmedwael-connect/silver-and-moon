import {
  PLATFORM_VERSION,
  extractSelectOptions,
  type CatalogApp,
  type CatalogField,
} from "@erp/shared";

function fieldToJsonSchema(field: CatalogField): Record<string, unknown> {
  let base: Record<string, unknown>;
  switch (field.type) {
    case "number":
      base = { type: "integer" };
      break;
    case "decimal":
      base = {
        type: "string",
        pattern: "^-?\\d+(?:\\.\\d+)?$",
        description: "Exact decimal string",
      };
      break;
    case "boolean":
      base = { type: "boolean" };
      break;
    case "date":
      base = { type: "string", format: "date" };
      break;
    case "datetime":
      base = { type: "string", format: "date-time" };
      break;
    case "select": {
      const options = extractSelectOptions(field.config).map((o) => o.value);
      base = options.length > 0 ? { type: "string", enum: options } : { type: "string" };
      break;
    }
    case "many_to_one":
      base = { type: "string", format: "uuid" };
      break;
    case "text":
    default:
      base = { type: "string" };
      break;
  }

  return {
    ...base,
    title: field.label,
    ...(!field.required ? { nullable: true } : {}),
  };
}

function buildCompanyHeaderParam(scope: "company" | "shared"): Array<Record<string, unknown>> {
  if (scope !== "company") return [];
  return [
    {
      name: "X-Company-Id",
      in: "header",
      required: false,
      schema: { type: "string", format: "uuid" },
      description: "Target company UUID (defaults to user's default company)",
    },
  ];
}

export function generateOpenApiSpec(params: {
  apps: CatalogApp[];
  baseUrl: string;
}): Record<string, unknown> {
  const schemas: Record<string, unknown> = {
    ErrorResponse: {
      type: "object",
      required: ["error"],
      properties: {
        error: {
          type: "object",
          required: ["code", "message"],
          properties: {
            code: { type: "string" },
            message: { type: "string" },
          },
        },
      },
    },
  };

  const paths: Record<string, unknown> = {};

  for (const app of params.apps) {
    for (const model of app.models) {
      const schemaKey = `${app.apiName}_${model.apiName}`;
      const recordSchemaName = `${schemaKey}_Record`;
      const inputSchemaName = `${schemaKey}_Input`;

      const inputProperties: Record<string, unknown> = {};
      const requiredInputFields: string[] = [];

      for (const field of model.fields) {
        inputProperties[field.apiName] = fieldToJsonSchema(field);
        if (field.required) {
          requiredInputFields.push(field.apiName);
        }
      }

      schemas[inputSchemaName] = {
        type: "object",
        properties: inputProperties,
        ...(requiredInputFields.length > 0 ? { required: requiredInputFields } : {}),
      };

      schemas[recordSchemaName] = {
        type: "object",
        required: ["id", "createdAt", "updatedAt"],
        properties: {
          id: { type: "string", format: "uuid" },
          ...(model.scope === "company" ? { companyId: { type: "string", format: "uuid" } } : {}),
          ...inputProperties,
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
        },
      };

      const basePath = `/data/${app.apiName}/${model.apiName}`;
      const itemPath = `${basePath}/{id}`;
      const tag = `${app.label} / ${model.label}`;
      const companyParams = buildCompanyHeaderParam(model.scope);
      const idParam = {
        name: "id",
        in: "path",
        required: true,
        schema: { type: "string", format: "uuid" },
      };

      paths[basePath] = {
        get: {
          tags: [tag],
          summary: `List ${model.label} records`,
          parameters: [
            ...companyParams,
            { name: "q", in: "query", required: false, schema: { type: "string" } },
            { name: "limit", in: "query", required: false, schema: { type: "integer" } },
            { name: "offset", in: "query", required: false, schema: { type: "integer" } },
            { name: "sort", in: "query", required: false, schema: { type: "string" } },
            {
              name: "archived",
              in: "query",
              required: false,
              schema: { type: "string", enum: ["active", "archived", "all"] },
            },
          ],
          responses: {
            "200": {
              description: "Paginated record list",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      data: {
                        type: "array",
                        items: { $ref: `#/components/schemas/${recordSchemaName}` },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        post: {
          tags: [tag],
          summary: `Create ${model.label} record`,
          parameters: [...companyParams],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: `#/components/schemas/${inputSchemaName}` },
              },
            },
          },
          responses: {
            "201": {
              description: "Created record",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      data: { $ref: `#/components/schemas/${recordSchemaName}` },
                    },
                  },
                },
              },
            },
          },
        },
      };

      paths[itemPath] = {
        get: {
          tags: [tag],
          summary: `Get ${model.label} record`,
          parameters: [...companyParams, idParam],
          responses: {
            "200": {
              description: "Record detail",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      data: { $ref: `#/components/schemas/${recordSchemaName}` },
                    },
                  },
                },
              },
            },
          },
        },
        patch: {
          tags: [tag],
          summary: `Update ${model.label} record`,
          parameters: [
            ...companyParams,
            idParam,
            {
              name: "If-Match",
              in: "header",
              required: false,
              schema: { type: "string" },
            },
          ],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: `#/components/schemas/${inputSchemaName}` },
              },
            },
          },
          responses: {
            "200": {
              description: "Updated record",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      data: { $ref: `#/components/schemas/${recordSchemaName}` },
                    },
                  },
                },
              },
            },
          },
        },
        delete: {
          tags: [tag],
          summary: `Delete ${model.label} record`,
          parameters: [...companyParams, idParam],
          responses: {
            "204": { description: "Record deleted" },
          },
        },
      };

      paths[`${basePath}/aggregate`] = {
        post: {
          tags: [tag],
          summary: `Aggregate ${model.label} records`,
          parameters: [...companyParams],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { type: "object" },
              },
            },
          },
          responses: {
            "200": { description: "Aggregated rows" },
          },
        },
      };

      paths[`${basePath}/export.csv`] = {
        get: {
          tags: [tag],
          summary: `Export ${model.label} records as CSV`,
          parameters: [...companyParams],
          responses: {
            "200": {
              description: "UTF-8 CSV stream",
              content: { "text/csv": { schema: { type: "string" } } },
            },
          },
        },
      };

      paths[`${basePath}/import`] = {
        post: {
          tags: [tag],
          summary: `Import ${model.label} records from CSV`,
          parameters: [...companyParams],
          responses: {
            "200": { description: "Import summary" },
          },
        },
      };

      paths[`${itemPath}/history`] = {
        get: {
          tags: [tag],
          summary: `Get ${model.label} record change history`,
          parameters: [...companyParams, idParam],
          responses: {
            "200": { description: "Change history entries" },
          },
        },
      };

      if (model.softDelete) {
        paths[`${itemPath}/archive`] = {
          post: {
            tags: [tag],
            summary: `Archive ${model.label} record`,
            parameters: [...companyParams, idParam],
            responses: { "200": { description: "Record archived" } },
          },
        };
        paths[`${itemPath}/restore`] = {
          post: {
            tags: [tag],
            summary: `Restore ${model.label} record`,
            parameters: [...companyParams, idParam],
            responses: { "200": { description: "Record restored" } },
          },
        };
      }

      if (model.workflow) {
        paths[`${itemPath}/transitions/{transitionName}`] = {
          post: {
            tags: [tag],
            summary: `Execute workflow transition on ${model.label}`,
            parameters: [
              ...companyParams,
              idParam,
              {
                name: "transitionName",
                in: "path",
                required: true,
                schema: { type: "string" },
              },
            ],
            responses: { "200": { description: "Transitioned record" } },
          },
        };
      }

      paths[`${itemPath}/attachments`] = {
        get: {
          tags: [tag],
          summary: `List attachments on ${model.label} record`,
          parameters: [...companyParams, idParam],
          responses: { "200": { description: "Attachments list" } },
        },
        post: {
          tags: [tag],
          summary: `Upload attachment to ${model.label} record`,
          parameters: [...companyParams, idParam],
          responses: { "201": { description: "Uploaded attachment" } },
        },
      };

      paths[`${itemPath}/print/{templateName}`] = {
        get: {
          tags: [tag],
          summary: `Render print template for ${model.label} record`,
          parameters: [
            ...companyParams,
            idParam,
            {
              name: "templateName",
              in: "path",
              required: true,
              schema: { type: "string" },
            },
          ],
          responses: { "200": { description: "Rendered HTML or PDF" } },
        },
      };
    }
  }

  return {
    openapi: "3.1.0",
    info: {
      title: "Silver & Moon Data API",
      version: PLATFORM_VERSION,
      description:
        "Generated OpenAPI 3.1.0 specification for active Silver & Moon applications and models.",
    },
    servers: [{ url: params.baseUrl }],
    security: [{ bearerAuth: [] }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "API Key (smk_...) or Session Token",
        },
      },
      schemas,
    },
    paths,
  };
}
