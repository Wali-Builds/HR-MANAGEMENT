import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, Check, ChevronLeft, ChevronRight, CircleAlert, LoaderCircle, Pencil, Umbrella, X } from "lucide-react";
import { normalizeApiError } from "../../../api/api-error";
import { usePermissions } from "../../../hooks/usePermissions";
import { EmployeeMenuSelect } from "../../employees/components/EmployeeMenuSelect";
import { approveCompanyLeaveRequest, editLeaveRequestDates, getCompanyLeaveRequests, rejectCompanyLeaveRequest } from "../api/leave-requests.api";
import type { CompanyLeaveRequestDetails } from "../types/leave-requests.types";
import "../leave-setup.css";

// edited by wali: Let authorized admins review scoped requests and record approval decisions.
export function LeaveRequestsPage() {
  const { isDepartmentAdmin, isBranchAdmin, isCompanyAdmin } = usePermissions();
  const queryClient = useQueryClient();
  const [pendingOnly, setPendingOnly] = useState(true);
  const [page, setPage] = useState(1);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [commentsByRequest, setCommentsByRequest] = useState<Record<string, string>>({});
  const [editingRequest, setEditingRequest] = useState<{ id: string; startDate: string; endDate: string } | null>(null);
  const requestsQuery = useQuery({
    queryKey: ["leave-requests", "company", pendingOnly, page],
    queryFn: () => getCompanyLeaveRequests(pendingOnly, page),
  });
  const decisionMutation = useMutation({
    mutationFn: async (input: { decision: "approve" | "reject"; requestId: string; approvalId: string; comments: string }) => {
      if (input.decision === "approve") return approveCompanyLeaveRequest(input.requestId, input.approvalId, input.comments || undefined);
      return rejectCompanyLeaveRequest(input.requestId, input.approvalId, input.comments);
    },
    onSuccess: async () => {
      setRejectingId(null);
      await queryClient.invalidateQueries({ queryKey: ["leave-requests", "company"] });
    },
  });
  const editMutation = useMutation({
    mutationFn: ({ leaveRequestId, input }: { leaveRequestId: string; input: { startDate: string; endDate: string } }) => editLeaveRequestDates(leaveRequestId, input),
    onSuccess: async () => {
      setEditingRequest(null);
      await queryClient.invalidateQueries({ queryKey: ["leave-requests", "company"] });
    },
  });

  const requests = (requestsQuery.data?.requests ?? []).filter(({ request }) => request.requestStatus !== "DRAFT").filter(({ request, approvals }) => {
    if (!pendingOnly || request.requestStatus !== "PENDING") return true;
    if (isCompanyAdmin) return true;
    const current = approvals.find((approval) => approval.decision === "PENDING");
    if (isDepartmentAdmin) return current?.approvalLevel === 1;
    if (isBranchAdmin) return current?.approvalLevel === 2;
    return true;
  });
  const error = requestsQuery.error ?? decisionMutation.error ?? editMutation.error;

  return <main className="page-stack leave-setup leave-setup--requests wf-org-page">
    <header className="leave-setup__header wf-org-hero">
      <div className="wf-org-hero__identity"><span className="wf-org-hero__identity-icon"><Umbrella size={19} /></span><div className="wf-org-hero__copy"><span className="wf-org-hero__eyebrow">Leave management</span><h1>Leave Requests</h1><p>Review submitted requests from employees in your company.</p></div></div>
      {/* edited by wali: The requests query updates on filter changes and after approval decisions. */}
      <div className="wf-org-hero__scope"><div className="wf-org-hero__scope-icon"><CalendarDays size={19} /></div><div><span>Approval queue</span><strong>Employee requests</strong></div></div>
    </header>
    {error && <div className="leave-setup__notice leave-setup__notice--error"><CircleAlert size={17} />{normalizeApiError(error).message}</div>}
    <section className="leave-setup__step leave-admin__toolbar">
      <div><h2>Requests</h2><p>{isCompanyAdmin ? "Review company requests, including Branch Admin leave, and make the appropriate decision." : isDepartmentAdmin ? "Review employee requests, edit the requested dates, then approve or reject." : isBranchAdmin ? "Review requests approved by the Department Admin and make the final decision." : "Review submitted requests and their current approval step."}</p></div>
      <div className="leave-admin__filters" role="group" aria-label="Filter requests">
        {/* edited by wali: Use the shared workforce dropdown for request status filtering. */}
        <label className="leave-admin__filter"><span>Request status</span><EmployeeMenuSelect className="leave-admin__select" value={pendingOnly ? "PENDING" : "ALL"} placeholder="Select request status" options={[{ value: "PENDING", label: "Pending" }, { value: "ALL", label: "All submitted" }]} onChange={(value) => { setPendingOnly(value === "PENDING"); setPage(1); }} allowClear={false} /></label>
      </div>
    </section>
    {requestsQuery.isLoading ? <div className="leave-setup__step"><div className="leave-setup__loading"><LoaderCircle size={16} />Loading company requests...</div></div>
      : requests.length === 0 ? <section className="leave-setup__step leave-admin__empty"><CalendarDays size={24} /><strong>{pendingOnly ? "No pending requests" : "No submitted requests yet"}</strong><p>Employee submissions will appear here for your review.</p></section>
        : <><div className="leave-admin__list">{requests.map((item) => <RequestCard key={item.request.leaveRequestId} item={item} canEditDates={isDepartmentAdmin || (isCompanyAdmin && item.request.employeeIsBranchAdmin)} editApprovalLevel={isCompanyAdmin ? (item.approvals.find((approval) => approval.decision === "PENDING")?.approvalLevel ?? 3) : 1} canActOnApproval={isCompanyAdmin || (!isDepartmentAdmin && !isBranchAdmin) || item.approvals.find((approval) => approval.decision === "PENDING")?.approvalLevel === (isDepartmentAdmin ? 1 : 2)} editing={editingRequest?.id === item.request.leaveRequestId ? editingRequest : null} onEditStart={() => setEditingRequest({ id: item.request.leaveRequestId, startDate: item.request.startDate, endDate: item.request.endDate })} onEditChange={(field, value) => setEditingRequest((current) => current ? { ...current, [field]: value } : current)} onEditCancel={() => setEditingRequest(null)} onEditSave={() => editingRequest && editMutation.mutate({ leaveRequestId: editingRequest.id, input: { startDate: editingRequest.startDate, endDate: editingRequest.endDate } })} editBusy={editMutation.isPending} rejecting={rejectingId === item.request.leaveRequestId} comments={commentsByRequest[item.request.leaveRequestId] ?? ""} busy={decisionMutation.isPending} onCommentsChange={(value) => setCommentsByRequest((previous) => ({ ...previous, [item.request.leaveRequestId]: value }))} onApprove={(approvalId) => decisionMutation.mutate({ decision: "approve", requestId: item.request.leaveRequestId, approvalId, comments: commentsByRequest[item.request.leaveRequestId] ?? "" })} onStartReject={() => setRejectingId(item.request.leaveRequestId)} onCancelReject={() => setRejectingId(null)} onReject={(approvalId) => decisionMutation.mutate({ decision: "reject", requestId: item.request.leaveRequestId, approvalId, comments: commentsByRequest[item.request.leaveRequestId] ?? "" })} />)}</div>
          {(requestsQuery.data?.pagination.totalPages ?? 0) > 1 && <div className="leave-admin__pagination"><span>Page {page} of {requestsQuery.data?.pagination.totalPages}</span><button className="leave-setup__icon-button" type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}><ChevronLeft size={17} /></button><button className="leave-setup__icon-button" type="button" aria-label="Next page" disabled={page >= (requestsQuery.data?.pagination.totalPages ?? 1)} onClick={() => setPage((current) => current + 1)}><ChevronRight size={17} /></button></div>}
        </>}
  </main>;
}

function RequestCard({ item, canEditDates, editApprovalLevel, canActOnApproval, editing, onEditStart, onEditChange, onEditCancel, onEditSave, editBusy, rejecting, comments, busy, onCommentsChange, onApprove, onStartReject, onCancelReject, onReject }: {
  item: CompanyLeaveRequestDetails;
  canEditDates: boolean;
  editApprovalLevel: number;
  canActOnApproval: boolean;
  editing: { id: string; startDate: string; endDate: string } | null;
  onEditStart: () => void;
  onEditChange: (field: "startDate" | "endDate", value: string) => void;
  onEditCancel: () => void;
  onEditSave: () => void;
  editBusy: boolean;
  rejecting: boolean;
  comments: string;
  busy: boolean;
  onCommentsChange: (value: string) => void;
  onApprove: (approvalId: string) => void;
  onStartReject: () => void;
  onCancelReject: () => void;
  onReject: (approvalId: string) => void;
}) {
  const { request, approvals } = item;
  const pendingApproval = approvals.find((approval) => approval.decision === "PENDING");
  const canDecide = request.requestStatus === "PENDING" && Boolean(pendingApproval) && canActOnApproval;
  const canEdit = canEditDates && canDecide && pendingApproval?.approvalLevel === editApprovalLevel;
  const formatDate = (value: string) => {
    const [year, month, day] = value.slice(0, 10).split("-").map(Number);
    if (!year || !month || !day) return value;
    return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, day)));
  };
  const leaveUnit = request.leaveTypeUnitType.trim().toLowerCase();
  const singularLeaveUnit = leaveUnit.endsWith("s") ? leaveUnit.slice(0, -1) : leaveUnit;
  const chargeableLabel = `${request.chargeableUnits} ${singularLeaveUnit}${request.chargeableUnits === 1 ? "" : "s"}`;
  const requestStatus = request.requestStatus.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());

  return <article className="leave-admin__card">
    <div className="leave-admin__card-head">
      <div className="leave-admin__employee-details">
        <span className="leave-admin__employee">{request.employeeName}</span>
        <small>{request.employeeCode} | {request.requestNumber}</small>
      </div>
      <span className={`leave-admin__status leave-admin__status--${request.requestStatus.toLowerCase()}`}>{requestStatus}</span>
    </div>
    <div className="leave-admin__summary">
      <div><small>Leave type</small><strong>{request.leaveTypeName.replaceAll("_", " ")}</strong></div>
      <div><small>Dates</small><strong>{formatDate(request.startDate)} to {formatDate(request.endDate)}</strong></div>
      <div><small>Chargeable</small><strong>{chargeableLabel}</strong></div>
    </div>
    {request.notTakenDayCount > 0 && <p className="leave-admin__approval-note">Employee attended during this approved leave. {request.notTakenDayCount} day(s) marked as not taken{request.balanceRestoredUnits > 0 ? `; ${request.balanceRestoredUnits} ${leaveUnit} restored to the leave balance` : "; no leave balance units were deducted for these days"}. The request remains in the record.</p>}
    <div className="leave-admin__reason"><small>Reason</small><p>{request.reason}</p></div>
    {request.finalRemarks && <p className="leave-admin__approval-note">Decision note: {request.finalRemarks}</p>}
    {pendingApproval && <p className="leave-admin__approval-note">{pendingApproval.approvalLevel === 1 ? "Department Admin review" : pendingApproval.approvalLevel === 2 ? "Branch Admin final review" : pendingApproval.approvalLevel === 3 ? "Company Admin review" : `Approval step ${pendingApproval.approvalLevel}`}{pendingApproval.approverEmployeeName ? ` | ${pendingApproval.approverEmployeeName}` : ""}</p>}
    {canEdit && editing && <div className="leave-admin__reject-form leave-admin__date-form">
      <label><span>Start date</span><input type="date" value={editing.startDate} onChange={(event) => onEditChange("startDate", event.target.value)} /></label>
      <label><span>End date</span><input type="date" value={editing.endDate} onChange={(event) => onEditChange("endDate", event.target.value)} /></label>
      <button className="leave-setup__button leave-setup__button--primary" type="button" disabled={editBusy || editing.endDate < editing.startDate} onClick={onEditSave}>{editBusy ? "Saving..." : "Save dates"}</button>
      <button className="leave-setup__button" type="button" disabled={editBusy} onClick={onEditCancel}>Cancel</button>
    </div>}
    {(canEdit || canDecide) && <footer className="leave-admin__card-footer">
      {canEdit && !editing && <button className="leave-setup__button" type="button" disabled={editBusy} onClick={onEditStart}><Pencil size={16} />Edit dates</button>}
      {canDecide && <div className="leave-admin__actions">
        {!rejecting ? <><button className="leave-setup__button leave-setup__button--primary" type="button" disabled={busy} onClick={() => onApprove(pendingApproval!.leaveApprovalId)}><Check size={16} />Approve</button><button className="leave-setup__button leave-admin__reject" type="button" disabled={busy} onClick={onStartReject}><X size={16} />Reject</button></>
          : <div className="leave-admin__reject-form"><label><span>Reason for rejection</span><textarea required minLength={3} maxLength={5000} value={comments} onChange={(event) => onCommentsChange(event.target.value)} placeholder="Explain why this request is rejected" /></label><button className="leave-setup__button leave-admin__reject" type="button" disabled={busy || comments.trim().length < 3} onClick={() => onReject(pendingApproval!.leaveApprovalId)}>{busy ? "Saving..." : "Confirm rejection"}</button><button className="leave-setup__button" type="button" disabled={busy} onClick={onCancelReject}>Cancel</button></div>}
        {busy && <LoaderCircle size={17} className="leave-admin__spin" aria-label="Saving decision" />}
      </div>}
    </footer>}
  </article>;
}
