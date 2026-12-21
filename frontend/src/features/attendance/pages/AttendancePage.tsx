import { useEffect, useMemo, useState } from "react";
import { Building2, CalendarCheck2, CheckCircle2, Clock3, Download, History, RefreshCw, Search, Umbrella, UserCheck, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { useQuery } from "@tanstack/react-query";
import { normalizeApiError } from "../../../api/api-error";
import { useAuthStore } from "../../../app/store/auth.store";
import { usePermissions } from "../../../hooks/usePermissions";
import { useCurrentCompanyIdentity } from "../../companies/hooks/useCompanies";
import { listBranchesRequest } from "../../branches/api/branch.api";
// added by wali: Load company departments for attendance filtering.
import { listDepartmentsRequest } from "../../organisation/api/organisation.api";
import { EmployeeMenuSelect } from "../../employees/components/EmployeeMenuSelect";
import { OrganisationEmptyState } from "../../organisation/components/OrganisationEmptyState";
import { listAttendanceRecordsRequest, listEmployeeAttendanceRequest } from "../api/attendance.api";
import { useAttendanceDailySummary, useAttendanceRecords, useAttendanceShifts, useSelfCheckInAttendance, useCheckOutAttendance, useSelfAttendanceWorkMode } from "../hooks/useAttendance";
import type { AttendanceRecord } from "../types/attendance.types";
import "../attendance.css";

function localDate(value = new Date()) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function displayDate(value: string) {
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${value.slice(0, 10)}T00:00:00Z`));
}

function displayTime(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

function displayHours(minutes: number) {
  if (!minutes) return "—";
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
}

function displayLateDuration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(remainder).padStart(2, "0")}:00`;
}

function isInsidePunchWindow(now: Date, timeZone: string | null, start: string | null, end: string | null) {
  if (!start || !end) return false;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timeZone ?? undefined,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  const punchMinute = Number(values.hour) * 60 + Number(values.minute);
  const startMinute = Number(start.slice(0, 2)) * 60 + Number(start.slice(3, 5));
  const endMinute = Number(end.slice(0, 2)) * 60 + Number(end.slice(3, 5));
  return startMinute <= endMinute
    ? punchMinute >= startMinute && punchMinute <= endMinute
    : punchMinute >= startMinute || punchMinute <= endMinute;
}

export function AttendancePage({ selfServiceOnly = false }: { selfServiceOnly?: boolean } = {}) {
  const user = useAuthStore((state) => state.user);
  const { hasAnyPermission, hasPermission, isBranchAdmin } = usePermissions();
  const companyId = user?.companyId ?? undefined;
  const employeeId = user?.employeeId ?? undefined;
  const today = localDate();
  const [showPreviousRecords, setShowPreviousRecords] = useState(false);
  const [punchClock, setPunchClock] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setPunchClock(new Date()), 15_000);
    return () => window.clearInterval(timer);
  }, []);
  const isOverview = !showPreviousRecords;
  const canViewTeam = hasAnyPermission(["attendance.view", "attendance.manage", "attendance.finalize"]);
  const personalView = Boolean(employeeId && hasPermission("employee.view_self") && (selfServiceOnly || !canViewTeam));
  const selfWorkModeQuery = useSelfAttendanceWorkMode(Boolean(personalView && employeeId));
  const companyIdentityQuery = useCurrentCompanyIdentity(companyId ?? null);
  const [search, setSearch] = useState("");
  const [branchId, setBranchId] = useState("ALL");
  const [shiftId, setShiftId] = useState("ALL");
  // added by wali: Keep department selection alongside branch and shift filters.
  const [departmentId, setDepartmentId] = useState("ALL");
  // added by wali: Keep finalization review filtering separate from attendance status, which is not used in Records.
  const [finalizationStatus, setFinalizationStatus] = useState<"ALL" | "FINALIZED" | "UNFINALIZED">("ALL");
  const [page, setPage] = useState(1);
  const [isDownloading, setIsDownloading] = useState(false);
  // added by wali: Prepare a previous-days range while the single Records page opens on today's activity.
  const [dateFrom, setDateFrom] = useState(() => { const start = new Date(); start.setDate(start.getDate() - 30); return localDate(start); });
  const [dateTo, setDateTo] = useState(() => { const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1); return localDate(yesterday); });
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const previousDate = localDate(yesterday);
  const shiftQuery = useAttendanceShifts(hasAnyPermission(["attendance.scheduling.view", "attendance.scheduling.manage", "attendance.scheduling.assign", "attendance.manage"]));
  const branchQuery = useQuery({
    queryKey: ["attendance", "branches", companyId],
    queryFn: () => listBranchesRequest({ page: 1, limit: 100, sortOrder: "ASC", sortBy: "branch_name", isActive: true, ...(companyId ? { companyId } : {}) }),
    enabled: Boolean(companyId && hasPermission("branch.view")),
  });
  const departmentQuery = useQuery({
    queryKey: ["attendance", "departments", companyId, branchId],
    queryFn: () => listDepartmentsRequest({ page: 1, limit: 100, sortOrder: "ASC", sortBy: "department_name", isActive: true, ...(companyId ? { companyId } : {}), ...(branchId !== "ALL" ? { branchId } : {}) }),
    enabled: Boolean(companyId && !personalView && hasPermission("department.view")),
  });
  const queryParams = useMemo(() => ({
    page,
    pageSize: 100,
    dateFrom: showPreviousRecords ? dateFrom : today,
    dateTo: showPreviousRecords ? dateTo : today,
    ...(!personalView && branchId !== "ALL" ? { branchId } : {}),
    ...(!personalView && departmentId !== "ALL" ? { departmentId } : {}),
    ...(!personalView && shiftId !== "ALL" ? { shiftId } : {}),
    ...(showPreviousRecords && finalizationStatus !== "ALL" ? { finalizationStatus } : {}),
    ...(!personalView && search.trim() ? { search: search.trim() } : {}),
  }), [branchId, dateFrom, dateTo, departmentId, finalizationStatus, page, personalView, search, shiftId, showPreviousRecords, today]);
  const queryEnabled = Boolean(personalView ? employeeId : companyId);
  const query = useAttendanceRecords(queryParams, personalView ? employeeId : undefined, queryEnabled);
  const employeeRosterParams = !personalView && hasPermission("employee.view_all") ? {
    ...(companyId ? { companyId } : {}),
    ...(branchId !== "ALL" ? { branchId } : {}),
    ...(departmentId !== "ALL" ? { departmentId } : {}),
    ...(search.trim() ? { search: search.trim() } : {}),
  } : undefined;
  const summaryQuery = useAttendanceDailySummary(queryParams, undefined, queryEnabled && !showPreviousRecords && !personalView, employeeRosterParams);
  const checkInMutation = useSelfCheckInAttendance();
  const checkOutMutation = useCheckOutAttendance();
  const records = query.data?.attendanceRecords ?? [];
  const visibleRecords = personalView && search.trim()
    ? records.filter((record) => `${record.statusName} ${record.shiftName ?? ""} ${record.scheduleName ?? ""} ${record.notes ?? ""}`.toLowerCase().includes(search.trim().toLowerCase()))
    : records;
  const todayRecord = personalView && !showPreviousRecords ? records.find((record) => record.attendanceDate.slice(0, 10) === today) : undefined;
  const todayCheckedIn = Boolean(todayRecord?.checkInAt);
  const todayCheckedOut = Boolean(todayRecord?.checkOutAt);
  const selfModeAssignment = selfWorkModeQuery.data;
  const effectiveWorkMode = selfModeAssignment?.workMode ?? "OFFICE";
  const hasAssignedPunchWindows = effectiveWorkMode === "REMOTE" || effectiveWorkMode === "SITE";
  const checkInWindowOpen = !hasAssignedPunchWindows || isInsidePunchWindow(punchClock, selfModeAssignment?.timeZone ?? null, selfModeAssignment?.checkInStartTime ?? null, selfModeAssignment?.checkInEndTime ?? null);
  const checkOutWindowOpen = !hasAssignedPunchWindows || isInsidePunchWindow(punchClock, selfModeAssignment?.timeZone ?? null, selfModeAssignment?.checkOutStartTime ?? null, selfModeAssignment?.checkOutEndTime ?? null);
  const busy = checkInMutation.isPending || checkOutMutation.isPending;
  const totalRecords = query.data?.pagination.totalRecords ?? records.length;
  const hasRecordFilters = Boolean(showPreviousRecords || search.trim() || branchId !== "ALL" || departmentId !== "ALL" || shiftId !== "ALL" || finalizationStatus !== "ALL");

  function getCurrentLocation(): Promise<{ latitude: number; longitude: number; accuracyMeters: number }> {
    if (!navigator.geolocation) return Promise.reject(new Error("This device does not support location access."));
    return new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(
      (position) => resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude, accuracyMeters: position.coords.accuracy }),
      (error) => reject(new Error(error.code === error.PERMISSION_DENIED ? "Allow location access in your browser to mark site attendance." : "Could not get an accurate location. Move to an open area and try again.")),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    ));
  }

  async function handleCheckIn() {
    try {
      const input = selfWorkModeQuery.data?.workMode === "SITE" ? await getCurrentLocation() : {};
      await checkInMutation.mutateAsync(input);
      toast.success("You’re checked in.");
    } catch (error) { toast.error(normalizeApiError(error).message); }
  }

  async function handleCheckOut(record: AttendanceRecord) {
    try {
      const input = selfWorkModeQuery.data?.workMode === "SITE" ? await getCurrentLocation() : {};
      await checkOutMutation.mutateAsync({ attendanceId: record.attendanceId, input });
      toast.success("You’re checked out.");
    } catch (error) { toast.error(normalizeApiError(error).message); }
  }

  function refreshRecords() {
    // added by wali: Return the attendance workspace to its top when the user refreshes the record list.
    window.scrollTo({ top: 0, left: 0, behavior: "smooth" });
    void query.refetch();
  }

  // added by wali: Switch between today's attendance and the previous-days record history in this single page.
  function toggleRecordPeriod() {
    setShowPreviousRecords((current) => !current);
    setPage(1);
    window.scrollTo({ top: 0, left: 0, behavior: "smooth" });
  }

  // added by wali: Export every row matching the active Records filters while retaining source timestamps.
  async function downloadRecords() {
    setIsDownloading(true);
    try {
      const requestPage = (requestedPage: number) => {
        const params = { ...queryParams, page: requestedPage, pageSize: 100 };
        return personalView && employeeId
          ? listEmployeeAttendanceRequest(employeeId, params)
          : listAttendanceRecordsRequest(params);
      };
      const firstPage = await requestPage(1);
      const laterPages = [];
      for (let firstPageNumber = 2; firstPageNumber <= firstPage.pagination.totalPages; firstPageNumber += 5) {
        const batch = Array.from(
          { length: Math.min(5, firstPage.pagination.totalPages - firstPageNumber + 1) },
          (_, index) => requestPage(firstPageNumber + index),
        );
        laterPages.push(...await Promise.all(batch));
      }
      const allRecords = [firstPage, ...laterPages].flatMap((result) => result.attendanceRecords);
      const cell = (value: string | number | null | undefined) => {
        const raw = value == null ? "" : String(value);
        return `"${raw.replaceAll('"', '""')}"`;
      };
      const rows = [
        ["Employee", "Employee code", "Date", "Shift", "Work schedule", "Check-in timestamp", "Check-out timestamp", "Work minutes", "Late duration (HH:MM:SS)", "Status", "Review"],
        ...allRecords.map((record) => [record.employeeName, record.employeeCode, record.attendanceDate.slice(0, 10), record.shiftName ?? "", record.scheduleName ?? "", record.checkInAt ?? "", record.checkOutAt ?? "", record.totalWorkMinutes, displayLateDuration(record.lateMinutes), record.statusName, record.isFinalized ? "Finalized" : "Open"]),
      ];
      const csv = `\uFEFF${rows.map((row) => row.map(cell).join(",")).join("\r\n")}`;
      const blobUrl = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = blobUrl;
      anchor.download = showPreviousRecords ? `attendance-records-${dateFrom}-to-${dateTo}.csv` : `attendance-records-${today}.csv`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
      toast.success(`Downloaded ${allRecords.length} attendance records.`);
    } catch (error) {
      toast.error(normalizeApiError(error).message);
    } finally {
      setIsDownloading(false);
    }
  }

  // added by wali: Ask for confirmation before starting the attendance CSV download.
  function confirmDownloadRecords() {
    const period = showPreviousRecords ? `${dateFrom} through ${dateTo}` : `today (${today})`;
    if (!window.confirm(`Download ${totalRecords} attendance records for ${period} as a CSV file?`)) return;
    void downloadRecords();
  }

  return (
    <section className="wf-org-page wf-attendance-page wf-attendance-page--records">
      <header className="wf-org-hero wf-org-hero--center-company">
        <div className="wf-org-hero__identity"><span className="wf-org-hero__identity-icon"><CalendarCheck2 size={19} /></span><div className="wf-org-hero__copy"><span className="wf-org-hero__eyebrow">People operations · {isOverview ? displayDate(today) : "Previous attendance"}</span><h1>Attendance records</h1><p>{isOverview ? personalView ? "Your check-in, check-out and work time for today." : "Today's employee check-ins, check-outs, late arrivals and absences." : "Review employee check-ins and check-outs from previous days."}</p></div></div>
        <div className="wf-org-hero__scope"><div className="wf-org-hero__scope-icon"><Building2 size={20} /></div><div><span>Working company</span><strong>{companyIdentityQuery.data?.displayName ?? (companyIdentityQuery.isLoading ? "Loading company…" : "Your company")}</strong></div></div>
      </header>

      {isOverview && !personalView && <div className="wf-org-health-strip wf-attendance-health">
        <div><span><UserCheck size={16} /></span><strong>{summaryQuery.data?.presentEmployees ?? "—"}</strong><small>Present today</small></div>
        <div><span><UsersRound size={16} /></span><strong>{summaryQuery.data?.absentEmployees ?? (summaryQuery.isLoading ? "—" : 0)}</strong><small>Absent today</small></div>
        <div><span><Umbrella size={16} /></span><strong>{summaryQuery.data?.employeesOnLeave ?? "—"}</strong><small>On leave today</small></div>
        <div><span><Clock3 size={16} /></span><strong>{summaryQuery.data?.lateArrivals ?? "—"}</strong><small>Late arrivals today</small></div>
      </div>}

      {isOverview && personalView && <section className="wf-attendance-punch-card"><div className="wf-attendance-punch-card__copy"><span className="wf-org-hero__eyebrow">Today · {displayDate(today)}</span><h2>{todayCheckedIn ? todayCheckedOut ? "Your workday is complete" : "You’re checked in" : "Ready to start your day?"}</h2><p>{effectiveWorkMode === "SITE" ? `Site attendance · ${selfModeAssignment?.fieldSiteName ?? "Assigned site"}. Location is checked for every punch.` : effectiveWorkMode === "REMOTE" ? "Remote attendance · check in through this page." : "Office attendance · use the registered office device to check in and out."}{todayRecord?.checkInAt ? ` · Checked in at ${displayTime(todayRecord.checkInAt)}${todayRecord.checkOutAt ? ` · checked out at ${displayTime(todayRecord.checkOutAt)}` : ""}` : ""}{selfWorkModeQuery.isError ? " · Attendance settings could not be loaded. Refresh the page before punching." : ""}</p></div><div className="wf-attendance-punch-card__action">{effectiveWorkMode !== "OFFICE" && !todayCheckedIn && checkInWindowOpen ? <button type="button" className="wf-org-button wf-org-button--primary" disabled={busy || Boolean(todayRecord?.isFinalized) || selfWorkModeQuery.isLoading || selfWorkModeQuery.isError} onClick={() => void handleCheckIn()}><Clock3 size={16} /> Check in</button> : effectiveWorkMode !== "OFFICE" && todayCheckedIn && !todayCheckedOut && todayRecord && checkOutWindowOpen ? <button type="button" className="wf-org-button wf-org-button--primary" disabled={busy || todayRecord.isFinalized || selfWorkModeQuery.isLoading || selfWorkModeQuery.isError} onClick={() => void handleCheckOut(todayRecord)}><CheckCircle2 size={16} /> Check out</button> : todayCheckedOut ? <span className="wf-attendance-complete"><CheckCircle2 size={16} /> Completed</span> : effectiveWorkMode === "OFFICE" ? <span className="wf-org-hero__eyebrow">Punch using the office attendance device</span> : hasAssignedPunchWindows ? <span className="wf-org-hero__eyebrow">{!todayCheckedIn ? selfModeAssignment?.checkInStartTime && selfModeAssignment.checkInEndTime ? `Check-in window: ${selfModeAssignment.checkInStartTime.slice(0, 5)}–${selfModeAssignment.checkInEndTime.slice(0, 5)}` : "Check-in window is not configured" : selfModeAssignment?.checkOutStartTime && selfModeAssignment.checkOutEndTime ? `Check-out window: ${selfModeAssignment.checkOutStartTime.slice(0, 5)}–${selfModeAssignment.checkOutEndTime.slice(0, 5)}` : "Check-out window is not configured"}</span> : null}</div></section>}

      <section className="wf-org-resource wf-attendance-resource">
        <header className="wf-org-resource-toolbar">
          <div className="wf-org-resource-toolbar__heading"><div><span>{isOverview ? `Today's records · ${displayDate(today)}` : "Previous records"}</span><h2>{personalView ? "My attendance" : isOverview ? "Today's attendance" : "Previous attendance records"}</h2><p>{personalView ? "Your check-in, check-out and attendance status." : isOverview ? "See today's check-ins, check-outs, late arrivals and absences." : "Filter and review check-ins and check-outs from earlier days."}</p></div><div className="wf-attendance-record-actions"><button type="button" className="wf-org-button wf-org-button--secondary" disabled={isDownloading || query.isLoading} onClick={confirmDownloadRecords}><Download size={15} />{isDownloading ? "Downloading…" : "Download"}</button><button type="button" className="wf-org-button wf-org-button--secondary wf-attendance-period-toggle" onClick={toggleRecordPeriod}>{showPreviousRecords ? <CalendarCheck2 size={15} /> : <History size={15} />}{showPreviousRecords ? "Today's records" : "Previous records"}</button></div></div>
          <div className={`wf-org-resource-toolbar__tools${showPreviousRecords ? " wf-attendance-record-tools--previous" : ""}`}>
            <label className="wf-org-search"><Search size={15} /><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder={personalView ? "Search records" : "Search employees"} /></label>
            {/* added by wali: Hide the branch filter for Branch Admins because backend records are already branch-scoped. */}
            {!personalView && !isBranchAdmin && branchQuery.data?.branches && branchQuery.data.branches.length > 0 && <EmployeeMenuSelect className="wf-org-menu-select wf-attendance-branch-select" value={branchId} placeholder="All branches" options={[{ value: "ALL", label: "All branches" }, ...branchQuery.data.branches.map((branch) => ({ value: branch.branchId, label: branch.branchName }))]} onChange={(value) => { setBranchId(value); setDepartmentId("ALL"); setPage(1); }} allowClear={false} />}
            {!personalView && departmentQuery.data?.departments && departmentQuery.data.departments.length > 0 && <EmployeeMenuSelect className="wf-org-menu-select wf-attendance-branch-select" value={departmentId} placeholder="All departments" options={[{ value: "ALL", label: "All departments" }, ...departmentQuery.data.departments.map((department) => ({ value: department.departmentId, label: department.departmentName }))]} onChange={(value) => { setDepartmentId(value); setPage(1); }} allowClear={false} />}
            {!personalView && shiftQuery.data && <EmployeeMenuSelect className="wf-org-menu-select wf-attendance-branch-select" value={shiftId} placeholder="All shifts" options={[{ value: "ALL", label: "All shifts" }, ...shiftQuery.data.map((shift) => ({ value: shift.shiftId, label: `${shift.shiftName} · ${shift.shiftCode}` }))]} onChange={(value) => { setShiftId(value); setPage(1); }} allowClear={false} />}
            {showPreviousRecords && !personalView && <span aria-hidden="true" className="wf-attendance-record-filter-break" />}
            {showPreviousRecords && <label className="wf-attendance-date-filter"><span>From</span><input type="date" value={dateFrom} max={dateTo} onChange={(event) => { setDateFrom(event.target.value); setPage(1); }} /></label>}
            {showPreviousRecords && <label className="wf-attendance-date-filter"><span>To</span><input type="date" value={dateTo} min={dateFrom} max={previousDate} onChange={(event) => { setDateTo(event.target.value); setPage(1); }} /> </label>}
            {showPreviousRecords && !personalView && <EmployeeMenuSelect className="wf-org-menu-select wf-attendance-record-filter-select" value={finalizationStatus} placeholder="Any finalization status" options={[{ value: "ALL", label: "Any finalization status" }, { value: "UNFINALIZED", label: "Needs finalization" }, { value: "FINALIZED", label: "Finalized" }]} onChange={(value) => { setFinalizationStatus(value as "ALL" | "FINALIZED" | "UNFINALIZED"); setPage(1); }} allowClear={false} />}
            <div className="wf-org-resource-toolbar__pager"><span>{totalRecords} {totalRecords === 1 ? "record" : "records"}</span><button type="button" title="Refresh" aria-label="Refresh" onClick={refreshRecords}><RefreshCw className={query.isFetching ? "spin" : ""} size={15} /></button></div>
          </div>
        </header>

        {query.isLoading ? <div className="wf-org-table-skeleton">Loading attendance records…</div> : query.isError ? <OrganisationEmptyState title="Attendance records could not be loaded" description="Check your connection and try again." error={normalizeApiError(query.error).message} canCreate={false} onCreate={() => undefined} onRetry={() => void query.refetch()} isRetrying={query.isFetching} /> : visibleRecords.length === 0 ? <OrganisationEmptyState title={hasRecordFilters ? "No matching records" : "No attendance records yet"} description={hasRecordFilters ? "Try another search, filter or date range." : personalView ? "Your attendance records will appear here when they are available." : "Attendance records will appear here as employees check in or records are created."} canCreate={false} onCreate={() => undefined} onRetry={() => void query.refetch()} isRetrying={query.isFetching} /> : (
          <div className="wf-org-table-wrap"><table className="wf-org-table wf-attendance-table"><thead><tr>{!personalView && <th>Employee</th>}<th>Date</th><th>Schedule</th><th>Check in</th><th>Check out</th><th>Work time</th><th>Late</th><th>Review</th></tr></thead><tbody>{visibleRecords.map((record) => <tr key={record.attendanceId} className={!showPreviousRecords && record.lateMinutes > 0 ? "wf-attendance-row--late" : undefined}>{!personalView && <td><div className="wf-org-record-title"><span className="wf-org-record-icon"><UsersRound size={16} /></span><div><strong>{record.employeeName}</strong><small>{record.employeeCode}{record.branchName ? ` · ${record.branchName}` : ""}</small></div></div></td>}<td>{displayDate(record.attendanceDate)}</td><td><div className="wf-org-contact-lines"><span>{record.shiftName ?? "No shift"}</span><span>{record.scheduleName ?? "No schedule"}</span></div></td><td>{displayTime(record.checkInAt)}</td><td>{displayTime(record.checkOutAt)}</td><td>{displayHours(record.totalWorkMinutes)}</td><td>{record.lateMinutes > 0 ? displayLateDuration(record.lateMinutes) : "—"}</td><td><span className={`wf-attendance-review ${record.isFinalized ? "is-finalized" : ""}`}>{record.isFinalized ? "Finalized" : "Open"}</span></td></tr>)}</tbody></table></div>
        )}
        {(query.data?.pagination.totalPages ?? 0) > 1 && <footer className="wf-attendance-pagination"><span>Page {page} of {query.data?.pagination.totalPages}</span><div><button type="button" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>Previous</button><button type="button" disabled={page >= (query.data?.pagination.totalPages ?? 1)} onClick={() => setPage((current) => current + 1)}>Next</button></div></footer>}
      </section>
    </section>
  );
}
