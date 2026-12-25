import {
  type DataRecord,
  DataRecordSchema,
  type RecordReversalDto,
  RecordReversalDtoSchema,
  type RecordReversalStatusResponse,
  RecordReversalStatusResponseSchema,
  type ReverseRecordInput,
} from "@erp/shared";
import { z } from "zod";
import { apiRequest } from "./client";

export interface LedgerRecordTarget {
  companyId: string | null;
  app: string;
  model: string;
  recordId: string;
}

export interface ReverseLedgerRecordParams extends LedgerRecordTarget {
  body: ReverseRecordInput;
}

export interface ReverseLedgerRecordResponse {
  reversalRecord: DataRecord;
  reversal: RecordReversalDto;
}

const ReverseLedgerRecordResponseSchema = z.object({
  reversalRecord: DataRecordSchema,
  reversal: RecordReversalDtoSchema,
});

function buildRecordPath(target: LedgerRecordTarget, suffix: "reversal" | "reverse"): string {
  return `/data/${encodeURIComponent(target.app)}/${encodeURIComponent(target.model)}/${encodeURIComponent(target.recordId)}/${suffix}`;
}

export async function getRecordReversalStatus(
  target: LedgerRecordTarget,
  signal?: AbortSignal,
): Promise<RecordReversalStatusResponse> {
  return apiRequest<RecordReversalStatusResponse>(buildRecordPath(target, "reversal"), {
    companyId: target.companyId,
    schema: RecordReversalStatusResponseSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function reverseLedgerRecord(
  params: ReverseLedgerRecordParams,
): Promise<ReverseLedgerRecordResponse> {
  return apiRequest<ReverseLedgerRecordResponse>(buildRecordPath(params, "reverse"), {
    method: "POST",
    companyId: params.companyId,
    body: params.body,
    schema: ReverseLedgerRecordResponseSchema,
  });
}
