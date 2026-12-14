import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, BadgeCheck, Check, LoaderCircle, Plus, Search, Umbrella, UsersRound, WalletCards, X } from "lucide-react";
import { normalizeApiError } from "../../../api/api-error";
import { usePermissions } from "../../../hooks/usePermissions";
import { listEmployeesRequest } from "../../employees/api/employee.api";
import type { Employee } from "../../employees/types/employee.types";
import { EmployeeMenuSelect } from "../../employees/components/EmployeeMenuSelect";
import { getCompanyLeaveBalances } from "../api/leave-balance.api";
import type { CompanyLeaveBalance } from "../types/leave-balance.types";
import { createAndProcessLeaveAccrual, previewLeaveAccrual, type LeaveAccrualMethod, type LeaveAccrualPreview, type LeaveAccrualPreviewInput } from "../api/leave-accrual.api";
import { assignEmployeeLeavePolicy, getLeavePeriods, getLeavePolicies, getLeaveTypes, getMyEffectiveLeavePolicy } from "../api/leave-setup.api";
import type { EffectiveLeavePolicyResult } from "../types/employee-leave.types";
import "../leave-setup.css";

const PAGE_SIZE = 100;

function todayLocal(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function getAccrualWindowStart(periodStart: string, throughDate: string, method: LeaveAccrualMethod): string {
  const start = new Date(`${periodStart}T00:00:00Z`);
  const through = new Date(`${throughDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(through.getTime()) || through < start) return periodStart;
  const intervalMonths = method === "MONTHLY" ? 1 : method === "QUARTERLY" ? 3 : method === "SEMI_ANNUAL" ? 6 : 12;
  const monthDifference = (through.getUTCFullYear() - start.getUTCFullYear()) * 12 + through.getUTCMonth() - start.getUTCMonth();
  const elapsedMonths = Math.floor(Math.max(0, monthDifference) / intervalMonths) * intervalMonths;
  const targetMonth = start.getUTCMonth() + elapsedMonths;
  const targetYear = start.getUTCFullYear() + Math.floor(targetMonth / 12);
  const normalizedMonth = targetMonth % 12;
  const lastDay = new Date(Date.UTC(targetYear, normalizedMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(targetYear, normalizedMonth, Math.min(start.getUTCDate(), lastDay))).toISOString().slice(0, 10);
}

// edited by wali: Fetch all employees visible to this administrator so staff without balances remain visible.
async function getAllCompanyEmployees(): Promise<Employee[]> {
  const firstPage = await listEmployeesRequest({ page: 1, limit: PAGE_SIZE, sortBy: "employee_code", sortOrder: "ASC" });
  const employees = [...firstPage.employees];
  for (let page = 2; page <= firstPage.pagination.totalPages; page += 1) {
    const result = await listEmployeesRequest({ page, limit: PAGE_SIZE, sortBy: "employee_code", sortOrder: "ASC" });
    employees.push(...result.employees);
  }
  return employees;
}

// edited by wali: Fetch all pages from the existing tenant-scoped leave-balance endpoint.
async function getAllCompanyBalances(): Promise<CompanyLeaveBalance[]> {
  const firstPage = await getCompanyLeaveBalances(1, PAGE_SIZE);
  const balances = [...firstPage.balances];
  for (let page = 2; page <= firstPage.pagination.totalPages; page += 1) {
    const result = await getCompanyLeaveBalances(page, PAGE_SIZE);
    balances.push(...result.balances);
  }
  return balances;
}

async function getEmployeePolicies(employees: Employee[]): Promise<Record<string, EffectiveLeavePolicyResult | null>> {
  const records: Array<readonly [string, EffectiveLeavePolicyResult | null]> = [];
  for (let offset = 0; offset < employees.length; offset += 20) {
    const batch = await Promise.all(employees.slice(offset, offset + 20).map(async (employee) => {
      return [employee.employeeId, await getMyEffectiveLeavePolicy(employee.employeeId)] as const;
    }));
    records.push(...batch);
  }
  return Object.fromEntries(records);
}

// edited by wali: Give authorized administrators a searchable overview limited to their employee scope.
export function LeaveBalancesPage() {
  const { hasPermission } = usePermissions();
  const canAssignPolicies = hasPermission("leave.balance.initialize");
  const canRunAccruals = hasPermission("leave.manage") || (hasPermission("leave.accrual.manage") && hasPermission("leave.accrual.process"));
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [periodId, setPeriodId] = useState("");
  const [leaveTypeId, setLeaveTypeId] = useState("");
  const [expandedEmployeeId, setExpandedEmployeeId] = useState("");
  const [isAssignmentFormOpen, setIsAssignmentFormOpen] = useState(false);
  const [isAccrualFormOpen, setIsAccrualFormOpen] = useState(false);
  const [assignmentEmployeeId, setAssignmentEmployeeId] = useState("");
  const [assignmentPolicyId, setAssignmentPolicyId] = useState("");
  const [assignmentEffectiveFrom, setAssignmentEffectiveFrom] = useState(todayLocal());
  const [assignmentRemarks, setAssignmentRemarks] = useState("");
  const [accrualPeriodId, setAccrualPeriodId] = useState("");
  const [accrualMethod, setAccrualMethod] = useState<LeaveAccrualMethod>("MONTHLY");
  const [accrualFromDate, setAccrualFromDate] = useState("");
  const [accrualToDate, setAccrualToDate] = useState(todayLocal());
  const [accrualPostingDate, setAccrualPostingDate] = useState(todayLocal());
  const [accrualPreview, setAccrualPreview] = useState<LeaveAccrualPreview | null>(null);
  const [notice, setNotice] = useState("");
  const balancesQuery = useQuery({
    queryKey: ["leave-balances", "company-overview"],
    queryFn: async () => {
      const [employees, balances] = await Promise.all([getAllCompanyEmployees(), getAllCompanyBalances()]);
      return { employees, balances, policies: await getEmployeePolicies(employees) };
    },
  });
  const typesQuery = useQuery({ queryKey: ["leave-setup", "types"], queryFn: getLeaveTypes });
  const periodsQuery = useQuery({ queryKey: ["leave-setup", "periods"], queryFn: getLeavePeriods });
  const policiesQuery = useQuery({ queryKey: ["leave-setup", "policies"], queryFn: getLeavePolicies, enabled: canAssignPolicies });

  const employees = balancesQuery.data?.employees ?? [];
  const balances = balancesQuery.data?.balances ?? [];
  const employeePolicies = balancesQuery.data?.policies ?? {};
  const periods = periodsQuery.data?.leavePeriods ?? [];
  const openPeriods = periods.filter((period) => period.isOpen);
  const currentDate = todayLocal();
  const currentOpenPeriod = openPeriods.find((period) => period.startDate <= currentDate && period.endDate >= currentDate);
  const selectedAccrualPeriodId = accrualPeriodId || currentOpenPeriod?.leavePeriodId || "";
  const selectedAccrualPeriod = openPeriods.find((period) => period.leavePeriodId === selectedAccrualPeriodId);
  const policies = policiesQuery.data?.leavePolicies ?? [];
  const leaveTypes = typesQuery.data?.leaveTypes ?? [];
  const activeEmployees = employees.filter((employee) => employee.isActive);
  const assignablePolicies = policies.filter((policy) => policy.isActive && policy.ruleCount > 0);
  const assignmentMutation = useMutation({
    mutationFn: ({ employeeId, policyId, effectiveFrom, remarks }: { employeeId: string; policyId: string; effectiveFrom: string; remarks: string }) =>
      assignEmployeeLeavePolicy(employeeId, { leavePolicyId: policyId, effectiveFrom, isCurrent: true, remarks: remarks || undefined }),
    onSuccess: async (_result, variables) => {
      setNotice("Leave policy assigned or changed. Any immediately eligible accrual was added to the employee’s balance.");
      setIsAssignmentFormOpen(false);
      setAssignmentRemarks("");
      setAssignmentEmployeeId("");
      setAssignmentPolicyId("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["leave-balances", "company-overview"] }),
        queryClient.invalidateQueries({ queryKey: ["leave-setup", "policies"] }),
        queryClient.invalidateQueries({ queryKey: ["leave-balances", variables.employeeId] }),
      ]);
    },
  });
  const previewAccrualMutation = useMutation({
    mutationFn: previewLeaveAccrual,
    onSuccess: (preview) => setAccrualPreview(preview),
  });
  const processAccrualMutation = useMutation({
    mutationFn: createAndProcessLeaveAccrual,
    onSuccess: async (result) => {
      setAccrualPreview(null);
      setNotice(`Accrual run processed: ${result.totalAppliedUnits} units posted; ${result.successfulCount} entries applied, ${result.skippedCount} skipped, ${result.failedCount} failed.`);
      await queryClient.invalidateQueries({ queryKey: ["leave-balances", "company-overview"] });
    },
  });
  const filteredEmployees = employees.filter((employee) => {
    const query = search.trim().toLowerCase();
    return !query || [
      employee.fullName,
      employee.employeeCode,
      employee.assignment.branchName ?? "",
      employee.assignment.departmentName ?? "",
      employee.assignment.designationName ?? "",
      employee.assignment.positionTitle ?? "",
      employee.employmentTypeName,
      employee.employeeStatusName,
      employee.personalEmail ?? "",
      employee.officialEmail ?? "",
      employeePolicies[employee.employeeId]?.assignment?.policyName ?? "",
    ].some((value) => value.toLowerCase().includes(query));
  });
  const assignedEmployeeCount = employees.filter((employee) => employeePolicies[employee.employeeId]?.source === "EMPLOYEE_ASSIGNMENT").length;
  const employeesWithoutPolicy = employees.length - assignedEmployeeCount;
  const error = balancesQuery.error ?? periodsQuery.error ?? typesQuery.error ?? (canAssignPolicies ? policiesQuery.error : null) ?? assignmentMutation.error ?? previewAccrualMutation.error ?? processAccrualMutation.error;
  const isPageLoading = balancesQuery.isLoading || periodsQuery.isLoading || typesQuery.isLoading || (canAssignPolicies && policiesQuery.isLoading);

  const buildAccrualInput = (): LeaveAccrualPreviewInput | null => {
    const fromDate = accrualFromDate || (selectedAccrualPeriod ? getAccrualWindowStart(selectedAccrualPeriod.startDate, accrualToDate, accrualMethod) : "");
    if (!selectedAccrualPeriodId || !fromDate || !accrualToDate || !accrualPostingDate) return null;
    return { leavePeriodId: selectedAccrualPeriodId, accrualMethod, accrualFromDate: fromDate, accrualToDate, postingDate: accrualPostingDate };
  };

  const submitAccrualPreview = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const input = buildAccrualInput();
    if (!input) return;
    setAccrualPreview(null);
    previewAccrualMutation.mutate(input);
  };

  const postAccrualRun = () => {
    const input = buildAccrualInput();
    if (!input || !accrualPreview) return;
    processAccrualMutation.mutate(input);
  };

  const submitAssignment = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice("");
    if (!assignmentEmployeeId || !assignmentPolicyId || !assignmentEffectiveFrom) return;
    assignmentMutation.mutate({ employeeId: assignmentEmployeeId, policyId: assignmentPolicyId, effectiveFrom: assignmentEffectiveFrom, remarks: assignmentRemarks.trim() });
  };

  return <main className="page-stack leave-setup leave-balances wf-org-page">
    <header className="leave-setup__header wf-org-hero">
      <div className="wf-org-hero__identity"><span className="wf-org-hero__identity-icon"><Umbrella size={19} /></span><div className="wf-org-hero__copy"><span className="wf-org-hero__eyebrow">Leave management</span><h1>Employee Leave Balances</h1><p>View leave balances by employee, leave type, and period.</p></div></div>
      <div className="wf-org-hero__scope"><div className="wf-org-hero__scope-icon"><WalletCards size={19} /></div><div><span>Balance tools</span>{canAssignPolicies && <button className="leave-setup__button leave-setup__button--primary" type="button" aria-expanded={isAssignmentFormOpen} onClick={() => { setIsAssignmentFormOpen((open) => !open); setIsAccrualFormOpen(false); setNotice(""); assignmentMutation.reset(); }}>{isAssignmentFormOpen ? <X size={17} /> : <Plus size={17} />}{isAssignmentFormOpen ? "Close assignment" : "Assign leave policy"}</button>}{canRunAccruals && <button className="leave-setup__button" type="button" aria-expanded={isAccrualFormOpen} onClick={() => { setIsAccrualFormOpen((open) => !open); setIsAssignmentFormOpen(false); setAccrualPreview(null); setNotice(""); previewAccrualMutation.reset(); processAccrualMutation.reset(); }}>{isAccrualFormOpen ? <X size={17} /> : <WalletCards size={17} />}{isAccrualFormOpen ? "Close accrual" : "Process accrual"}</button>}</div></div>
    </header>

    {notice && <div className="leave-setup__notice leave-setup__notice--success"><Check size={17} />{notice}</div>}
    {error && <div className="leave-setup__notice leave-setup__notice--error"><AlertCircle size={17} />{normalizeApiError(error).message}</div>}

    {canAssignPolicies && isAssignmentFormOpen && <section className="leave-setup__step leave-balances__initializer">
      <div className="leave-setup__step-heading"><span><BadgeCheck size={17} /></span><div><h2>Assign or change leave policy</h2><p>Choose a policy for an employee. Its leave rules determine eligible leave types and accrual.</p></div><button className="leave-setup__button leave-employee__form-close" type="button" aria-label="Close policy assignment" title="Close" onClick={() => { setIsAssignmentFormOpen(false); setNotice(""); assignmentMutation.reset(); }}><X size={16} /></button></div>
      {!policies.some((policy) => policy.isActive && policy.ruleCount > 0) && <div className="leave-setup__hint"><AlertCircle size={16} />Create an active policy with at least one leave rule before assigning it.</div>}
      <div className="leave-setup__hint"><AlertCircle size={16} />Assignment creates balance entries and posts the first applicable installment from each automated rule. Mid-period assignments follow the rule’s proration setting. Later installments are posted through accrual runs; manual rules remain at zero.</div>
      <div className="leave-setup__hint"><AlertCircle size={16} />If the employee already has a policy, this switches to the selected policy from the effective date. The previous assignment and earned balance history are retained.</div>
      <form className="leave-setup__form leave-setup__form--balance" onSubmit={submitAssignment}>
        <label><span>Employee</span><EmployeeMenuSelect className="leave-setup__select" value={assignmentEmployeeId} placeholder="Select an employee" options={activeEmployees.map((employee) => ({ value: employee.employeeId, label: `${employee.fullName} (${employee.employeeCode})` }))} onChange={(value) => { setAssignmentEmployeeId(value); setAssignmentPolicyId(""); }} searchable searchPlaceholder="Search employees" allowClear={false} /></label>
        <label><span>Policy</span><EmployeeMenuSelect className="leave-setup__select" value={assignmentPolicyId} placeholder="Select a policy" options={assignablePolicies.map((policy) => ({ value: policy.leavePolicyId, label: `${policy.policyName} (${policy.policyCode})` }))} onChange={setAssignmentPolicyId} disabled={!assignablePolicies.length} searchable searchPlaceholder="Search policies" allowClear={false} /></label>
        <label><span>Effective from</span><input type="date" required value={assignmentEffectiveFrom} onChange={(event) => { setAssignmentEffectiveFrom(event.target.value); setAssignmentPolicyId(""); }} /></label>
        <label className="leave-setup__balance-remarks"><span>Notes <small>(optional)</small></span><input maxLength={500} value={assignmentRemarks} onChange={(event) => setAssignmentRemarks(event.target.value)} placeholder="Optional assignment note" /></label>
        <button className="leave-setup__button leave-setup__button--primary" type="submit" disabled={!assignmentEmployeeId || !assignablePolicies.some((policy) => policy.leavePolicyId === assignmentPolicyId) || !assignmentEffectiveFrom || assignmentMutation.isPending || isPageLoading}><Plus size={16} />{assignmentMutation.isPending ? "Saving..." : "Assign / change policy"}</button>
      </form>
    </section>}

    {canRunAccruals && isAccrualFormOpen && <section className="leave-setup__step leave-balances__initializer">
      <div className="leave-setup__step-heading"><span><WalletCards size={17} /></span><div><h2>Process policy accrual</h2><p>Preview and post accrual units from active employee policy rules for this company.</p></div><button className="leave-setup__button leave-employee__form-close" type="button" aria-label="Close accrual processor" title="Close" onClick={() => { setIsAccrualFormOpen(false); setAccrualPreview(null); previewAccrualMutation.reset(); processAccrualMutation.reset(); }}><X size={16} /></button></div>
      {openPeriods.length === 0 && <div className="leave-setup__hint"><AlertCircle size={16} />Create and open a leave period before processing accruals.</div>}
      <div className="leave-setup__hint"><AlertCircle size={16} />Choose the accrual method configured in the policy rules. Review the preview before posting; this processes matching employees company-wide.</div>
      <form className="leave-setup__form leave-setup__form--balance" onSubmit={submitAccrualPreview}>
        <label><span>Open leave period</span><EmployeeMenuSelect className="leave-setup__select" value={selectedAccrualPeriodId} placeholder="Select an open period" options={openPeriods.map((period) => ({ value: period.leavePeriodId, label: period.periodName }))} onChange={(periodId) => { const period = openPeriods.find((item) => item.leavePeriodId === periodId); setAccrualPeriodId(periodId); if (period) { const toDate = currentDate < period.startDate ? period.startDate : currentDate > period.endDate ? period.endDate : currentDate; setAccrualToDate(toDate); setAccrualPostingDate(toDate); setAccrualFromDate(getAccrualWindowStart(period.startDate, toDate, accrualMethod)); } setAccrualPreview(null); }} disabled={!openPeriods.length} allowClear={false} /></label>
        <label><span>Accrual method</span><EmployeeMenuSelect className="leave-setup__select" value={accrualMethod} placeholder="Select method" options={[{ value: "MONTHLY", label: "Monthly" }, { value: "QUARTERLY", label: "Quarterly" }, { value: "SEMI_ANNUAL", label: "Semiannual" }, { value: "ANNUAL", label: "Annual" }]} onChange={(method) => { const nextMethod = method as LeaveAccrualMethod; setAccrualMethod(nextMethod); if (selectedAccrualPeriod) setAccrualFromDate(getAccrualWindowStart(selectedAccrualPeriod.startDate, accrualToDate, nextMethod)); setAccrualPreview(null); }} allowClear={false} /></label>
        <label><span>Accrual from</span><input type="date" required min={selectedAccrualPeriod?.startDate} max={accrualToDate} value={accrualFromDate || (selectedAccrualPeriod ? getAccrualWindowStart(selectedAccrualPeriod.startDate, accrualToDate, accrualMethod) : "")} onChange={(event) => { setAccrualFromDate(event.target.value); setAccrualPreview(null); }} /></label>
        <label><span>Accrual through</span><input type="date" required min={selectedAccrualPeriod?.startDate} max={selectedAccrualPeriod?.endDate} value={accrualToDate} onChange={(event) => { setAccrualToDate(event.target.value); setAccrualFromDate(""); setAccrualPreview(null); }} /></label>
        <label><span>Posting date</span><input type="date" required min={selectedAccrualPeriod?.startDate} max={selectedAccrualPeriod?.endDate} value={accrualPostingDate} onChange={(event) => { setAccrualPostingDate(event.target.value); setAccrualPreview(null); }} /></label>
        <button className="leave-setup__button leave-setup__button--primary" type="submit" disabled={!selectedAccrualPeriodId || !buildAccrualInput() || previewAccrualMutation.isPending || processAccrualMutation.isPending}><Search size={16} />{previewAccrualMutation.isPending ? "Preparing preview..." : "Preview accrual"}</button>
      </form>
      {accrualPreview && <div className="leave-setup__hint leave-setup__hint--success"><Check size={16} />Preview: {accrualPreview.eligibleCount} eligible, {accrualPreview.skippedCount} skipped, {accrualPreview.totalCalculatedUnits} units calculated across {accrualPreview.totalCandidates} candidates.</div>}
      {accrualPreview && accrualPreview.totalCandidates === 0 && <p className="leave-setup__empty">No active policy rules matched the selected accrual method.</p>}
      {accrualPreview && accrualPreview.items.length > 0 && <div className="leave-balances__table-wrap"><table className="leave-balances__table"><thead><tr><th>Employee</th><th>Leave type</th><th>Calculated</th><th>Projected balance</th><th>Status</th></tr></thead><tbody>{accrualPreview.items.slice(0, 20).map((item) => <tr key={`${item.employeeId}-${item.leaveTypeId}`}><td>{item.employeeName}<small>{item.employeeCode}</small></td><td>{item.leaveTypeName}</td><td>{formatUnits(item.calculatedUnits)}</td><td>{formatUnits(item.projectedBalanceAfter)}</td><td>{item.status === "ELIGIBLE" ? "Eligible" : item.skipReason || "Skipped"}</td></tr>)}</tbody></table>{accrualPreview.items.length > 20 && <p className="leave-balances__count">Showing 20 of {accrualPreview.items.length} preview rows.</p>}</div>}
      {accrualPreview && <button className="leave-setup__button leave-setup__button--primary" type="button" onClick={postAccrualRun} disabled={processAccrualMutation.isPending || accrualPreview.eligibleCount === 0}>{processAccrualMutation.isPending ? "Posting accrual..." : "Post accrual"}</button>}
    </section>}

    {isPageLoading ? <section className="leave-setup__step"><div className="leave-setup__loading"><LoaderCircle size={17} />Loading company employees and balances...</div></section> : <>
      <section className="leave-balances__summary" aria-label="Balance summary">
        <SummaryCard icon={<UsersRound size={19} />} label="Employees" value={employees.length} />
        <SummaryCard icon={<BadgeCheck size={19} />} label="Policy assigned" value={assignedEmployeeCount} />
        <SummaryCard icon={<WalletCards size={19} />} label="Needs policy" value={employeesWithoutPolicy} />
      </section>

      <section className="leave-setup__step leave-balances__toolbar">
        <label className="leave-balances__search"><span>Search employees</span><div><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, employee code, or department" /></div></label>
        {/* edited by wali: Populate filters from the leave setup API's actual response fields. */}
        {/* edited by wali: Match balance filters to the shared dropdown style used across workforce pages. */}
        <label><span>Period</span><EmployeeMenuSelect className="leave-balances__select" value={periodId} placeholder="All periods" options={periods.map((period) => ({ value: period.leavePeriodId, label: period.periodName }))} onChange={setPeriodId} /></label>
        <label><span>Leave type</span><EmployeeMenuSelect className="leave-balances__select" value={leaveTypeId} placeholder="All leave types" options={leaveTypes.map((type) => ({ value: type.leaveTypeId, label: type.leaveTypeName }))} onChange={setLeaveTypeId} /></label>
      </section>

      {filteredEmployees.length === 0 ? <section className="leave-setup__step leave-balances__empty"><UsersRound size={24} /><strong>No employees found</strong><p>Try changing your search.</p></section> : <div className="leave-balances__employees-table-wrap"><table className="leave-balances__employees-table"><thead><tr><th>Employee</th><th>Employee code</th><th>Branch / Department</th><th>Designation</th><th>Assigned policy</th><th>Available now</th></tr></thead><tbody>
        {filteredEmployees.map((employee) => {
          const allEmployeeBalances = balances.filter((balance) => balance.employeeId === employee.employeeId);
          const employeeBalances = allEmployeeBalances.filter((balance) => (!periodId || balance.leavePeriodId === periodId) && (!leaveTypeId || balance.leaveTypeId === leaveTypeId));
          // edited by wali: Sum only balances active today, so historical periods are not double-counted.
          const currentBalances = allEmployeeBalances.filter((balance) => balance.periodStartDate <= currentDate && balance.periodEndDate >= currentDate);
          const currentAvailable = sumAvailableByUnit(currentBalances);
          const isExpanded = expandedEmployeeId === employee.employeeId;
          return <EmployeeBalanceTableRows key={employee.employeeId} employee={employee} balances={employeeBalances} combinedAvailable={currentAvailable} policy={employeePolicies[employee.employeeId] ?? null} isExpanded={isExpanded} onToggle={() => setExpandedEmployeeId((current) => current === employee.employeeId ? "" : employee.employeeId)} />;
        })}
      </tbody></table></div>}
      <p className="leave-balances__count">Showing {filteredEmployees.length} of {employees.length} employees</p>
    </>}
  </main>;
}

function SummaryCard({ icon, label, value }: { icon: ReactNode; label: string; value: number }) {
  return <article className="leave-balances__summary-card"><span>{icon}</span><div><small>{label}</small><strong>{value}</strong></div></article>;
}

function EmployeeBalanceTableRows({ employee, balances, combinedAvailable, policy, isExpanded, onToggle }: {
  employee: Employee;
  balances: CompanyLeaveBalance[];
  combinedAvailable: Array<{ unit: string; amount: number }>;
  policy: EffectiveLeavePolicyResult | null;
  isExpanded: boolean;
  onToggle: () => void;
}) {
  const emptyMessage = balances.length === 0 && policy?.source === "EMPLOYEE_ASSIGNMENT" ? "No accrual or balance entries have been posted for this period and leave type yet." : balances.length === 0 && policy?.source === "NONE" ? "No employee policy is assigned, so there are no policy balances to show." : "No balance matches the selected period and leave type.";
  return <>
    <tr className="leave-balances__employee-row" tabIndex={0} aria-expanded={isExpanded} aria-controls={`leave-balances-details-${employee.employeeId}`} onClick={onToggle} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onToggle(); } }}>
      <td><strong>{employee.fullName}</strong><small>{employee.officialEmail || employee.personalEmail || "No email recorded"}</small></td>
      <td>{employee.employeeCode}</td>
      <td>{[employee.assignment.branchName, employee.assignment.departmentName].filter(Boolean).join(" / ") || "—"}</td>
      <td>{employee.assignment.designationName || "—"}</td>
      <td>{policy?.source === "EMPLOYEE_ASSIGNMENT" ? <strong>{policy.assignment?.policyName}</strong> : policy?.source === "COMPANY_DEFAULT" ? <strong>{policy.policy?.policyName}</strong> : <span className="leave-balances__muted">No policy assigned</span>}</td>
      <td>{formatCombinedAvailable(combinedAvailable) || <span className="leave-balances__muted">No current balance</span>}</td>
    </tr>
    {isExpanded && <tr className="leave-balances__details-row" id={`leave-balances-details-${employee.employeeId}`}><td colSpan={6}>
      <div className="leave-balances__details">
        <div className="leave-balances__details-heading"><strong>{employee.fullName}’s leave balances</strong><span>{employee.assignment.branchName || "No branch"} · {employee.assignment.departmentName || "No department"}</span></div>
        {balances.length === 0 ? <p className="leave-balances__no-balance">{emptyMessage}</p> : <div className="leave-balances__table-wrap"><table className="leave-balances__table"><thead><tr><th>Leave type / period</th><th>Opening</th><th>Accrued</th><th>Carried forward</th><th>Used</th><th>Pending</th><th>Available</th></tr></thead><tbody>
          {balances.map((balance) => <tr key={balance.leaveBalanceId}><td><strong>{balance.leaveTypeName}</strong><small>{balance.periodName} · {balance.periodStartDate} to {balance.periodEndDate}</small>{!balance.isConsistent && <small className="leave-balances__warning">Balance needs review</small>}</td><td>{formatUnits(balance.openingBalance)} {balance.unitType.toLowerCase()}</td><td>{formatUnits(balance.accruedUnits)} {balance.unitType.toLowerCase()}</td><td>{formatUnits(balance.carriedForwardUnits)} {balance.unitType.toLowerCase()}</td><td>{formatUnits(balance.usedUnits)} {balance.unitType.toLowerCase()}</td><td>{formatUnits(balance.pendingUnits)} {balance.unitType.toLowerCase()}</td><td><strong>{formatUnits(balance.availableBalance)} {balance.unitType.toLowerCase()}</strong></td></tr>)}
        </tbody></table></div>}
        <p className="leave-balances__combined">Combined available now: <strong>{formatCombinedAvailable(combinedAvailable) || "No current balance"}</strong></p>
      </div>
    </td></tr>}
  </>;
}
function formatUnits(value: number): string {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
}

// edited by wali: Keep day and hour totals separate when combining available balances.
function sumAvailableByUnit(balances: CompanyLeaveBalance[]): Array<{ unit: string; amount: number }> {
  const totals = new Map<string, number>();
  balances.forEach((balance) => totals.set(balance.unitType, (totals.get(balance.unitType) ?? 0) + balance.availableBalance));
  return Array.from(totals, ([unit, amount]) => ({ unit: unit.toLowerCase(), amount }));
}

function formatCombinedAvailable(totals: Array<{ unit: string; amount: number }>): string {
  return totals.map(({ unit, amount }) => `${formatUnits(amount)} ${unit}`).join(" · ");
}
