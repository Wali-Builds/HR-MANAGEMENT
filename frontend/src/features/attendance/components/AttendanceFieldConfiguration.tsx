import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Check, Edit3, MapPin, Plus, Trash2 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { normalizeApiError } from "../../../api/api-error";
import { useAuthStore } from "../../../app/store/auth.store";
import { usePermissions } from "../../../hooks/usePermissions";
import { listEmployeesRequest } from "../../employees/api/employee.api";
import { EmployeeMenuSelect } from "../../employees/components/EmployeeMenuSelect";
import { OrganisationEmptyState } from "../../organisation/components/OrganisationEmptyState";
import { OrganisationDialog } from "../../organisation/components/OrganisationDialog";
import { OrganisationField, TextInput } from "../../organisation/components/OrganisationField";
import { useAssignAttendanceWorkMode, useAttendanceFieldSites, useCreateAttendanceFieldSite, useDeactivateAttendanceWorkMode, useUpdateAttendanceFieldSite, useUpdateAttendanceWorkMode } from "../hooks/useAttendance";
import { listCompanyAttendanceWorkModesRequest } from "../api/attendance.api";
import type { AttendanceEmployeeWorkModeAssignment, AttendanceFieldSite, AttendanceFieldSiteInput, AttendanceWorkModeInput } from "../api/attendance.api";

function localDate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function AttendanceFieldConfiguration({ section }: { section: "remote" | "site" }) {
  const companyId = useAuthStore((state) => state.user?.companyId);
  const { isCompanyAdmin } = usePermissions();
  const canManageSites = isCompanyAdmin;
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [remoteEmployeeId, setRemoteEmployeeId] = useState("");
  const [siteEmployeeId, setSiteEmployeeId] = useState("");
  const [editingAssignment, setEditingAssignment] = useState<AttendanceEmployeeWorkModeAssignment | null>(null);
  const [editAssignmentForm, setEditAssignmentForm] = useState({ fieldSiteId: "", effectiveFrom: "", effectiveTo: "" });
  const [editingSite, setEditingSite] = useState<AttendanceFieldSite | null>(null);
  const [editSiteForm, setEditSiteForm] = useState({ siteCode: "", siteName: "", latitude: "", longitude: "", geofenceRadiusMeters: "150" });
  const [siteForm, setSiteForm] = useState({ siteCode: "", siteName: "", latitude: "", longitude: "", geofenceRadiusMeters: "150" });
  const [siteAssignment, setSiteAssignment] = useState({ fieldSiteId: "", effectiveFrom: localDate(), effectiveTo: "" });
  const [remoteAssignment, setRemoteAssignment] = useState({ effectiveFrom: localDate(), effectiveTo: "" });
  const employeesQuery = useQuery({
    queryKey: ["attendance", "field-config", "employees", companyId, employeeSearch],
    queryFn: () => listEmployeesRequest({ page: 1, limit: 100, sortBy: "first_name", sortOrder: "ASC", ...(companyId ? { companyId } : {}), ...(employeeSearch.trim() ? { search: employeeSearch.trim() } : {}) }),
    enabled: Boolean(companyId),
  });
  const sitesQuery = useAttendanceFieldSites(Boolean(companyId));
  const employeeId = section === "remote" ? remoteEmployeeId : siteEmployeeId;
  const remoteRosterQuery = useQuery({
    queryKey: ["attendance", "work-modes", "company", "REMOTE", companyId],
    queryFn: () => listCompanyAttendanceWorkModesRequest("REMOTE"),
    enabled: Boolean(companyId && section === "remote"),
  });
  const siteRosterQuery = useQuery({
    queryKey: ["attendance", "work-modes", "company", "SITE", companyId],
    queryFn: () => listCompanyAttendanceWorkModesRequest("SITE"),
    enabled: Boolean(companyId && section === "site"),
  });
  const createSite = useCreateAttendanceFieldSite();
  const updateSite = useUpdateAttendanceFieldSite();
  const assignWorkMode = useAssignAttendanceWorkMode();
  const updateWorkMode = useUpdateAttendanceWorkMode();
  const deactivateWorkMode = useDeactivateAttendanceWorkMode();
  const employees = employeesQuery.data?.employees ?? [];
  const sites = sitesQuery.data ?? [];
  const remoteRoster = remoteRosterQuery.data ?? [];
  const siteRoster = siteRosterQuery.data ?? [];
  const siteOptions = useMemo(() => sites.filter((site) => site.isActive).map((site) => ({ value: site.fieldSiteId, label: `${site.siteName} · ${site.siteCode}` })), [sites]);

  async function saveSite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const latitude = Number(siteForm.latitude);
    const longitude = Number(siteForm.longitude);
    const radius = Number(siteForm.geofenceRadiusMeters);
    if (!siteForm.siteCode.trim() || !siteForm.siteName.trim() || !Number.isFinite(latitude) || latitude < -90 || latitude > 90
      || !Number.isFinite(longitude) || longitude < -180 || longitude > 180 || !Number.isInteger(radius) || radius < 25 || radius > 5000) {
      toast.error("Enter a site code, name, valid coordinates, and a radius from 25 to 5,000 metres.");
      return;
    }
    const input: AttendanceFieldSiteInput = { branchId: null, siteCode: siteForm.siteCode.trim().toUpperCase(), siteName: siteForm.siteName.trim(), latitude, longitude, geofenceRadiusMeters: radius, isActive: true };
    try {
      await createSite.mutateAsync(input);
      setSiteForm({ siteCode: "", siteName: "", latitude: "", longitude: "", geofenceRadiusMeters: "150" });
      toast.success("Field attendance site created.");
    } catch (error) { toast.error(normalizeApiError(error).message); }
  }

  function openEditSite(site: AttendanceFieldSite) {
    setEditingSite(site);
    setEditSiteForm({
      siteCode: site.siteCode,
      siteName: site.siteName,
      latitude: String(site.latitude),
      longitude: String(site.longitude),
      geofenceRadiusMeters: String(site.geofenceRadiusMeters),
    });
  }

  async function saveSiteEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingSite) return;
    const latitude = Number(editSiteForm.latitude);
    const longitude = Number(editSiteForm.longitude);
    const radius = Number(editSiteForm.geofenceRadiusMeters);
    if (!editSiteForm.siteCode.trim() || !editSiteForm.siteName.trim() || !Number.isFinite(latitude) || latitude < -90 || latitude > 90
      || !Number.isFinite(longitude) || longitude < -180 || longitude > 180 || !Number.isInteger(radius) || radius < 25 || radius > 5000) {
      toast.error("Enter a site code, name, valid coordinates, and a radius from 25 to 5,000 metres.");
      return;
    }
    const input: AttendanceFieldSiteInput = {
      branchId: editingSite.branchId,
      siteCode: editSiteForm.siteCode.trim().toUpperCase(),
      siteName: editSiteForm.siteName.trim(),
      latitude,
      longitude,
      geofenceRadiusMeters: radius,
      isActive: editingSite.isActive,
    };
    try {
      await updateSite.mutateAsync({ fieldSiteId: editingSite.fieldSiteId, input });
      toast.success("Field attendance site updated.");
      setEditingSite(null);
    } catch (error) { toast.error(normalizeApiError(error).message); }
  }

  async function assign(mode: "REMOTE" | "SITE") {
    const targetEmployeeId = mode === "REMOTE" ? remoteEmployeeId : siteEmployeeId;
    if (!targetEmployeeId) { toast.error("Select an employee first."); return; }
    const fields = mode === "REMOTE" ? remoteAssignment : siteAssignment;
    if (mode === "SITE" && !siteAssignment.fieldSiteId) { toast.error("Select the field site for this employee."); return; }
    const input: AttendanceWorkModeInput = {
      workMode: mode,
      fieldSiteId: mode === "SITE" ? siteAssignment.fieldSiteId : null,
      effectiveFrom: fields.effectiveFrom,
      effectiveTo: fields.effectiveTo || null,
    };
    try {
      await assignWorkMode.mutateAsync({ employeeId: targetEmployeeId, input });
      if (mode === "REMOTE") {
        setRemoteEmployeeId("");
        setRemoteAssignment({ effectiveFrom: localDate(), effectiveTo: "" });
      } else {
        setSiteEmployeeId("");
        setSiteAssignment({ fieldSiteId: "", effectiveFrom: localDate(), effectiveTo: "" });
      }
      toast.success(mode === "REMOTE" ? "Remote attendance assigned." : "Field site assigned to employee.");
    } catch (error) { toast.error(normalizeApiError(error).message); }
  }

  function openEditAssignment(assignment: AttendanceEmployeeWorkModeAssignment) {
    setEditingAssignment(assignment);
    setEditAssignmentForm({
      fieldSiteId: assignment.fieldSiteId ?? "",
      effectiveFrom: assignment.effectiveFrom.slice(0, 10),
      effectiveTo: assignment.effectiveTo?.slice(0, 10) ?? "",
    });
  }

  async function saveAssignmentEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingAssignment) return;
    if (editingAssignment.workMode === "SITE" && !editAssignmentForm.fieldSiteId) {
      toast.error("Select the field site for this employee.");
      return;
    }
    if (editAssignmentForm.effectiveTo && editAssignmentForm.effectiveTo < editAssignmentForm.effectiveFrom) {
      toast.error("End date must be on or after the start date.");
      return;
    }
    const input: AttendanceWorkModeInput = {
      workMode: editingAssignment.workMode,
      fieldSiteId: editingAssignment.workMode === "SITE" ? editAssignmentForm.fieldSiteId : null,
      effectiveFrom: editAssignmentForm.effectiveFrom,
      effectiveTo: editAssignmentForm.effectiveTo || null,
    };
    try {
      await updateWorkMode.mutateAsync({ employeeId: editingAssignment.employeeId, assignmentId: editingAssignment.assignmentId, input });
      toast.success("Attendance assignment updated.");
      setEditingAssignment(null);
    } catch (error) { toast.error(normalizeApiError(error).message); }
  }

  async function toggleSite(site: AttendanceFieldSite) {
    try {
      await updateSite.mutateAsync({ fieldSiteId: site.fieldSiteId, input: { isActive: !site.isActive } });
      toast.success(site.isActive ? "Field site deactivated." : "Field site activated.");
    } catch (error) { toast.error(normalizeApiError(error).message); }
  }

  async function deactivateEmployeeAssignment(targetEmployeeId: string, assignmentId: string) {
    try {
      await deactivateWorkMode.mutateAsync({ employeeId: targetEmployeeId, assignmentId });
      toast.success("Attendance assignment ended.");
    } catch (error) { toast.error(normalizeApiError(error).message); }
  }

  return <div className="wf-attendance-field-config">
    {section === "remote" && <section className="wf-org-resource wf-attendance-resource">
      <header className="wf-org-resource-toolbar"><div className="wf-org-resource-toolbar__heading"><div><span>Remote employees</span><h2>Remote attendance</h2><p>Assign employees who are allowed to check in and out remotely.</p></div></div></header>
      <div className="wf-attendance-field-assignment">
        <EmployeeMenuSelect searchable searchInField className="wf-org-menu-select" value={remoteEmployeeId} placeholder="Search and select employee" ariaLabel="Search and select employee for attendance assignment" options={employees.map((employee) => ({ value: employee.employeeId, label: `${employee.fullName} · ${employee.employeeCode}` }))} onChange={(value) => { setRemoteEmployeeId(value); setEmployeeSearch(""); }} onSearchChange={setEmployeeSearch} />
        <OrganisationField label="Starts on"><TextInput type="date" value={remoteAssignment.effectiveFrom} onChange={(event) => setRemoteAssignment((current) => ({ ...current, effectiveFrom: event.target.value }))} /></OrganisationField>
        <OrganisationField label="Ends on (optional)"><TextInput type="date" value={remoteAssignment.effectiveTo} onChange={(event) => setRemoteAssignment((current) => ({ ...current, effectiveTo: event.target.value }))} /></OrganisationField>
        <button type="button" className="wf-org-button wf-org-button--primary" disabled={!employeeId || assignWorkMode.isPending} onClick={() => void assign("REMOTE")}><Plus size={15} /> Assign remote</button>
      </div>
      <div className="wf-attendance-field-roster-heading"><div className="wf-attendance-field-roster-heading__copy"><span>REMOTE WORKFORCE</span><h3>Remote attendance employees</h3><p>Employees assigned to check in remotely.</p></div><span className="wf-attendance-field-roster-heading__count">{remoteRoster.length} assigned</span></div>
      {remoteRosterQuery.isLoading ? <div className="wf-org-table-skeleton">Loading remote employees…</div> : remoteRosterQuery.isError ? <OrganisationEmptyState title="Remote assignments could not be loaded" description="Check your connection and try again." error={normalizeApiError(remoteRosterQuery.error).message} canCreate={false} onCreate={() => undefined} onRetry={() => void remoteRosterQuery.refetch()} isRetrying={remoteRosterQuery.isFetching} /> : remoteRoster.length === 0 ? <div className="wf-attendance-field-empty">No employees have a remote attendance assignment yet.</div> : <div className="wf-org-table-wrap"><table className="wf-org-table wf-attendance-table"><thead><tr><th>Employee</th><th>Assignment period</th><th className="wf-attendance-action-heading">Action</th></tr></thead><tbody>{remoteRoster.map((assignment) => <tr key={assignment.assignmentId}><td><div className="wf-org-record-title"><span className="wf-org-record-icon"><Check size={16} /></span><div><strong>{assignment.employeeName}</strong><small>{assignment.employeeCode}</small></div></div></td><td>{assignment.effectiveFrom} – {assignment.effectiveTo ?? "No end date"}</td><td className="wf-attendance-action-cell"><div className="wf-attendance-row-actions"><button type="button" className="wf-attendance-edit-action" onClick={() => openEditAssignment(assignment)}><Edit3 size={14} /> Edit</button><button type="button" className="wf-attendance-destructive-action" onClick={() => void deactivateEmployeeAssignment(assignment.employeeId, assignment.assignmentId)} disabled={deactivateWorkMode.isPending}><Trash2 size={14} /> End assignment</button></div></td></tr>)}</tbody></table></div>}
    </section>}

    {section === "site" && <>
    <section className="wf-org-resource wf-attendance-resource">
      <header className="wf-org-resource-toolbar"><div className="wf-org-resource-toolbar__heading"><div><span>Surveyors and field staff</span><h2>Sites and Geofences</h2><p>{canManageSites ? "Create an attendance area, then assign an employee. Site punches require accurate GPS inside the configured boundary." : "Assign employees to a configured attendance area. Site punches require accurate GPS inside the configured boundary."}</p></div></div></header>
      {canManageSites && <form className="wf-attendance-site-form" onSubmit={(event) => void saveSite(event)}>
        <OrganisationField label="Site code"><TextInput value={siteForm.siteCode} maxLength={80} onChange={(event) => setSiteForm((current) => ({ ...current, siteCode: event.target.value }))} placeholder="e.g. SURVEY-01" /></OrganisationField>
        <OrganisationField label="Site name"><TextInput value={siteForm.siteName} maxLength={150} onChange={(event) => setSiteForm((current) => ({ ...current, siteName: event.target.value }))} placeholder="e.g. North district survey" /></OrganisationField>
        <OrganisationField label="Latitude"><TextInput type="number" step="any" min="-90" max="90" value={siteForm.latitude} onChange={(event) => setSiteForm((current) => ({ ...current, latitude: event.target.value }))} placeholder="24.8607" /></OrganisationField>
        <OrganisationField label="Longitude"><TextInput type="number" step="any" min="-180" max="180" value={siteForm.longitude} onChange={(event) => setSiteForm((current) => ({ ...current, longitude: event.target.value }))} placeholder="67.0011" /></OrganisationField>
        <OrganisationField label="Allowed radius (metres)"><TextInput type="number" min="25" max="5000" value={siteForm.geofenceRadiusMeters} onChange={(event) => setSiteForm((current) => ({ ...current, geofenceRadiusMeters: event.target.value }))} /></OrganisationField>
        <button type="submit" className="wf-org-button wf-org-button--primary" disabled={createSite.isPending}><Plus size={15} /> Add site</button>
      </form>}
      {sitesQuery.isLoading ? <div className="wf-org-table-skeleton">Loading field sites…</div> : sitesQuery.isError ? <OrganisationEmptyState title="Field sites could not be loaded" description="Check your connection and try again." error={normalizeApiError(sitesQuery.error).message} canCreate={false} onCreate={() => undefined} onRetry={() => void sitesQuery.refetch()} isRetrying={sitesQuery.isFetching} /> : sites.length === 0 ? <div className="wf-attendance-field-empty"><MapPin size={18} /> {canManageSites ? "Add a field site to assign attendance boundaries." : "Ask a company administrator to configure a field site first."}</div> : <div className="wf-org-table-wrap"><table className="wf-org-table wf-attendance-table"><thead><tr><th>Site</th><th>Centre coordinates</th><th>Allowed radius</th><th>Status</th>{canManageSites && <th className="wf-attendance-action-heading">Action</th>}</tr></thead><tbody>{sites.map((site) => <tr key={site.fieldSiteId}><td><div className="wf-org-record-title"><span className="wf-org-record-icon"><MapPin size={16} /></span><div><strong>{site.siteName}</strong><small>{site.siteCode}</small></div></div></td><td>{site.latitude.toFixed(6)}, {site.longitude.toFixed(6)}</td><td>{site.geofenceRadiusMeters} m</td><td>{site.isActive ? "Active" : "Inactive"}</td>{canManageSites && <td className="wf-attendance-action-cell"><div className="wf-attendance-row-actions"><button type="button" className="wf-attendance-edit-action" onClick={() => openEditSite(site)}><Edit3 size={14} /> Edit</button><button type="button" className={site.isActive ? "wf-attendance-destructive-action" : "wf-attendance-site-toggle is-inactive"} onClick={() => void toggleSite(site)} disabled={updateSite.isPending}>{site.isActive ? "Deactivate" : "Activate"}</button></div></td>}</tr>)}</tbody></table></div>}
    </section>
    <section className="wf-org-resource wf-attendance-resource">
      <header className="wf-org-resource-toolbar"><div className="wf-org-resource-toolbar__heading"><div><span>FIELD ASSIGNMENT</span><h2>Assign a surveyor</h2><p>Choose the employee, attendance site, and assignment dates.</p></div></div></header>
      <div className="wf-attendance-field-assignment wf-attendance-field-assignment--site">
        <EmployeeMenuSelect searchable searchInField className="wf-org-menu-select" value={siteEmployeeId} placeholder="Search and select employee" ariaLabel="Search and select employee for site assignment" options={employees.map((employee) => ({ value: employee.employeeId, label: `${employee.fullName} · ${employee.employeeCode}` }))} onChange={(value) => { setSiteEmployeeId(value); setEmployeeSearch(""); }} onSearchChange={setEmployeeSearch} />
        <EmployeeMenuSelect className="wf-org-menu-select" value={siteAssignment.fieldSiteId} placeholder="Choose active site" ariaLabel="Select field attendance site" options={siteOptions} onChange={(value) => setSiteAssignment((current) => ({ ...current, fieldSiteId: value }))} />
        <OrganisationField label="Starts on"><TextInput type="date" value={siteAssignment.effectiveFrom} onChange={(event) => setSiteAssignment((current) => ({ ...current, effectiveFrom: event.target.value }))} /></OrganisationField>
        <OrganisationField label="Ends on (optional)"><TextInput type="date" value={siteAssignment.effectiveTo} onChange={(event) => setSiteAssignment((current) => ({ ...current, effectiveTo: event.target.value }))} /></OrganisationField>
        <button type="button" className="wf-org-button wf-org-button--primary" disabled={!employeeId || !siteAssignment.fieldSiteId || assignWorkMode.isPending} onClick={() => void assign("SITE")}><Plus size={15} /> Assign site</button>
      </div>
      <div className="wf-attendance-field-roster-heading"><div className="wf-attendance-field-roster-heading__copy"><span>FIELD WORKFORCE</span><h3>Site attendance employees</h3><p>Surveyors and staff assigned to a geofenced site.</p></div><span className="wf-attendance-field-roster-heading__count">{siteRoster.length} assigned</span></div>
      {siteRosterQuery.isLoading ? <div className="wf-org-table-skeleton">Loading site employees…</div> : siteRosterQuery.isError ? <OrganisationEmptyState title="Site assignments could not be loaded" description="Check your connection and try again." error={normalizeApiError(siteRosterQuery.error).message} canCreate={false} onCreate={() => undefined} onRetry={() => void siteRosterQuery.refetch()} isRetrying={siteRosterQuery.isFetching} /> : siteRoster.length === 0 ? <div className="wf-attendance-field-empty">No employees have a site attendance assignment yet.</div> : <div className="wf-org-table-wrap"><table className="wf-org-table wf-attendance-table"><thead><tr><th>Employee</th><th>Site</th><th>Assignment period</th><th className="wf-attendance-action-heading">Action</th></tr></thead><tbody>{siteRoster.map((assignment) => <tr key={assignment.assignmentId}><td><div className="wf-org-record-title"><span className="wf-org-record-icon"><MapPin size={16} /></span><div><strong>{assignment.employeeName}</strong><small>{assignment.employeeCode}</small></div></div></td><td>{assignment.fieldSiteName ?? "Site unavailable"}</td><td>{assignment.effectiveFrom} – {assignment.effectiveTo ?? "No end date"}</td><td className="wf-attendance-action-cell"><div className="wf-attendance-row-actions"><button type="button" className="wf-attendance-edit-action" onClick={() => openEditAssignment(assignment)}><Edit3 size={14} /> Edit</button><button type="button" className="wf-attendance-destructive-action" onClick={() => void deactivateEmployeeAssignment(assignment.employeeId, assignment.assignmentId)} disabled={deactivateWorkMode.isPending}><Trash2 size={14} /> End assignment</button></div></td></tr>)}</tbody></table></div>}
    </section>
    </>}
    <OrganisationDialog
      open={Boolean(editingAssignment)}
      title={editingAssignment?.workMode === "SITE" ? "Edit site assignment" : "Edit remote assignment"}
      subtitle={editingAssignment ? `Update the attendance assignment for ${editingAssignment.employeeName}.` : "Update attendance assignment details."}
      submitLabel="Save changes"
      busy={updateWorkMode.isPending}
      onClose={() => setEditingAssignment(null)}
      onSubmit={(event) => void saveAssignmentEdit(event)}
    >
      {editingAssignment?.workMode === "SITE" && <OrganisationField label="Field site" required><EmployeeMenuSelect className="wf-org-menu-select" value={editAssignmentForm.fieldSiteId} placeholder="Choose active site" ariaLabel="Select field attendance site" options={siteOptions} onChange={(value) => setEditAssignmentForm((current) => ({ ...current, fieldSiteId: value }))} /></OrganisationField>}
      <OrganisationField label="Starts on" required><TextInput type="date" required value={editAssignmentForm.effectiveFrom} onChange={(event) => setEditAssignmentForm((current) => ({ ...current, effectiveFrom: event.target.value }))} /></OrganisationField>
      <OrganisationField label="Ends on (optional)"><TextInput type="date" min={editAssignmentForm.effectiveFrom} value={editAssignmentForm.effectiveTo} onChange={(event) => setEditAssignmentForm((current) => ({ ...current, effectiveTo: event.target.value }))} /></OrganisationField>
    </OrganisationDialog>
    <OrganisationDialog
      open={Boolean(editingSite)}
      title="Edit field site"
      subtitle={editingSite ? `Update ${editingSite.siteName} and its attendance boundary.` : "Update field site details and geofence."}
      submitLabel="Save site"
      busy={updateSite.isPending}
      onClose={() => setEditingSite(null)}
      onSubmit={(event) => void saveSiteEdit(event)}
    >
      <OrganisationField label="Site code" required><TextInput required value={editSiteForm.siteCode} maxLength={80} onChange={(event) => setEditSiteForm((current) => ({ ...current, siteCode: event.target.value }))} /></OrganisationField>
      <OrganisationField label="Site name" required><TextInput required value={editSiteForm.siteName} maxLength={150} onChange={(event) => setEditSiteForm((current) => ({ ...current, siteName: event.target.value }))} /></OrganisationField>
      <OrganisationField label="Latitude" required><TextInput required type="number" step="any" min="-90" max="90" value={editSiteForm.latitude} onChange={(event) => setEditSiteForm((current) => ({ ...current, latitude: event.target.value }))} /></OrganisationField>
      <OrganisationField label="Longitude" required><TextInput required type="number" step="any" min="-180" max="180" value={editSiteForm.longitude} onChange={(event) => setEditSiteForm((current) => ({ ...current, longitude: event.target.value }))} /></OrganisationField>
      <OrganisationField label="Allowed radius (metres)" required><TextInput required type="number" min="25" max="5000" value={editSiteForm.geofenceRadiusMeters} onChange={(event) => setEditSiteForm((current) => ({ ...current, geofenceRadiusMeters: event.target.value }))} /></OrganisationField>
    </OrganisationDialog>
  </div>;
}
