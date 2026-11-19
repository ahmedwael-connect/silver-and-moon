import {
  FIELD_TYPES,
  FILTER_OPERATORS_BY_FIELD_TYPE,
  SYSTEM_COLUMN_FILTER_OPERATORS,
  SYSTEM_COLUMN_NAMES,
  UI_FILTER_OPERATORS_BY_FIELD_TYPE,
  UI_SYSTEM_COLUMN_FILTER_OPERATORS,
  UI_SYSTEM_COLUMN_NAMES,
  uiOperatorToApiOperator,
  validateBooleanValue,
  validateCalendarDate,
  validateDecimalString,
  validateIsoDatetime,
  validateSafeInteger,
  validateSelectOption,
  validateTextValue,
  validateUuid,
} from "@erp/shared";
import { describe, expect, it } from "vitest";
import { FIELD_RUNTIME_REGISTRY, SERVER_VALIDATORS } from "../src/data/field-runtime.js";
import { SYSTEM_COLUMNS } from "../src/data/filter.js";

describe("Shared Filter Operator Contract (T4.2.1)", () => {
  it("server FIELD_RUNTIME_REGISTRY and SYSTEM_COLUMNS agree with @erp/shared contract", () => {
    for (const fieldType of FIELD_TYPES) {
      expect(FIELD_RUNTIME_REGISTRY[fieldType].allowedFilterOps).toEqual(
        FILTER_OPERATORS_BY_FIELD_TYPE[fieldType],
      );

      for (const uiOp of UI_FILTER_OPERATORS_BY_FIELD_TYPE[fieldType]) {
        const apiOp = uiOperatorToApiOperator(uiOp);
        expect(FIELD_RUNTIME_REGISTRY[fieldType].allowedFilterOps).toContain(apiOp);
      }
    }

    for (const sysCol of SYSTEM_COLUMN_NAMES) {
      expect(SYSTEM_COLUMNS[sysCol].allowedOps).toEqual(SYSTEM_COLUMN_FILTER_OPERATORS[sysCol]);
    }

    for (const uiSysCol of UI_SYSTEM_COLUMN_NAMES) {
      for (const uiOp of UI_SYSTEM_COLUMN_FILTER_OPERATORS[uiSysCol]) {
        const apiOp = uiOperatorToApiOperator(uiOp);
        expect(SYSTEM_COLUMNS[uiSysCol].allowedOps).toContain(apiOp);
      }
    }
  });

  it("V07: server field-runtime imports the exact same shared validator implementations", () => {
    expect(SERVER_VALIDATORS.validateTextValue).toBe(validateTextValue);
    expect(SERVER_VALIDATORS.validateSafeInteger).toBe(validateSafeInteger);
    expect(SERVER_VALIDATORS.validateDecimalString).toBe(validateDecimalString);
    expect(SERVER_VALIDATORS.validateBooleanValue).toBe(validateBooleanValue);
    expect(SERVER_VALIDATORS.validateCalendarDate).toBe(validateCalendarDate);
    expect(SERVER_VALIDATORS.validateIsoDatetime).toBe(validateIsoDatetime);
    expect(SERVER_VALIDATORS.validateSelectOption).toBe(validateSelectOption);
    expect(SERVER_VALIDATORS.validateUuid).toBe(validateUuid);
  });
});
