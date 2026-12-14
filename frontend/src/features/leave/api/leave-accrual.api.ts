import { apiClient } from "../../../api/api-client";
import type { ApiSuccessResponse } from "../../../types/api.types";

export type LeaveAccrualMethod = "ANNUAL" | "SEMI_ANNUAL" | "QUARTERLY" | "MONTHLY";

export interface LeaveAccrualPreviewInput {
  leavePeriodId: string;
  accrualMethod: LeaveAccrualMethod;
  accrualFromDate: string;
  accrualToDate: string;
  postingDate: string;
}

export interface LeaveAccrualPreview {
  totalCandidates: number;
  eligibleCount: number;
  skippedCount: number;
  totalCalculatedUnits: number;
  items: Array<{
    employeeId: string;
    employeeCode: string;
    employeeName: string;
    leaveTypeId: string;
    leaveTypeName: string;
    annualEntitlementUnits: number;
    accrualRateUnits: number;
    calculatedUnits: number;
    projectedBalanceAfter: number;
    status: "ELIGIBLE" | "SKIPPED";
    skipReason: string | null;
  }>;
}

export async function previewLeaveAccrual(input: LeaveAccrualPreviewInput): Promise<LeaveAccrualPreview> {
  const response = await apiClient.post<ApiSuccessResponse<{ preview: LeaveAccrualPreview }>>(
    "/leave/accrual-runs/preview",
    input,
  );
  return response.data.data.preview;
}

export async function createAndProcessLeaveAccrual(input: LeaveAccrualPreviewInput): Promise<{ accrualRunId: string; successfulCount: number; skippedCount: number; failedCount: number; totalAppliedUnits: number }> {
  const idempotencyKey = globalThis.crypto?.randomUUID?.() ?? `leave-accrual-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const created = await apiClient.post<ApiSuccessResponse<{ accrualRun: { accrualRunId: string } }>>(
    "/leave/accrual-runs",
    {
      ...input,
      idempotencyKey,
      runName: `Accrual ${input.accrualMethod} ${input.accrualFromDate} to ${input.accrualToDate}`,
      runType: "REGULAR",
      isDryRun: false,
    },
  );
  const accrualRunId = created.data.data.accrualRun.accrualRunId;
  const processed = await apiClient.post<ApiSuccessResponse<{ run: { successfulCount: number; skippedCount: number; failedCount: number; totalAppliedUnits: number } }>>(
    `/leave/accrual-runs/${accrualRunId}/process`,
    { continueOnError: true, rebuildPendingDetails: true },
  );
  return { accrualRunId, ...processed.data.data.run };
}
