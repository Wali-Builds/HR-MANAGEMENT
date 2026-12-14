import { AppError } from "../../common/errors/app-error.js";
import { databasePool } from "../../database/pool.js";
import type { AuthContext } from "../auth/auth.types.js";
import { findAttendanceEmployeeTimeZone } from "./attendance.repository.js";
import { findEffectiveEmployeeShiftAssignmentRecord, findShiftRecordById, findWorkScheduleDayRecord } from "./attendance-scheduling.repository.js";
import type { AssignWorkModeInput, CreateFieldSiteInput, UpdateFieldSiteInput } from "./attendance-field.schema.js";

interface FieldSiteRow {
  field_site_id: string | number | bigint;
  company_id: string | number | bigint;
  branch_id: string | number | bigint | null;
  site_code: string;
  site_name: string;
  latitude: string | number;
  longitude: string | number;
  geofence_radius_meters: string | number;
  is_active: number | boolean;
}

interface WorkModeRow {
  work_mode_assignment_id: string | number | bigint;
  employee_id: string | number | bigint;
  work_mode: "REMOTE" | "SITE";
  field_site_id: string | number | bigint | null;
  effective_from: string;
  effective_to: string | null;
  site_name?: string | null;
  site_code?: string | null;
  latitude?: string | number | null;
  longitude?: string | number | null;
  geofence_radius_meters?: string | number | null;
  employee_name?: string;
  employee_code?: string;
  check_in_start_time?: string | null;
  check_in_end_time?: string | null;
  check_out_start_time?: string | null;
  check_out_end_time?: string | null;
  time_zone?: string | null;
}

function mapSite(row: FieldSiteRow) {
  return {
    fieldSiteId: String(row.field_site_id),
    branchId: row.branch_id === null ? null : String(row.branch_id),
    siteCode: row.site_code,
    siteName: row.site_name,
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    geofenceRadiusMeters: Number(row.geofence_radius_meters),
    isActive: row.is_active === true || Number(row.is_active) === 1,
  };
}

function mapWorkMode(row: WorkModeRow) {
  return {
    assignmentId: String(row.work_mode_assignment_id),
    employeeId: String(row.employee_id),
    workMode: row.work_mode,
    fieldSiteId: row.field_site_id === null ? null : String(row.field_site_id),
    fieldSiteName: row.site_name ?? null,
    fieldSiteCode: row.site_code ?? null,
    latitude: row.latitude === null || row.latitude === undefined ? null : Number(row.latitude),
    longitude: row.longitude === null || row.longitude === undefined ? null : Number(row.longitude),
    geofenceRadiusMeters: row.geofence_radius_meters === null || row.geofence_radius_meters === undefined
      ? null
      : Number(row.geofence_radius_meters),
    effectiveFrom: String(row.effective_from).slice(0, 10),
    effectiveTo: row.effective_to === null ? null : String(row.effective_to).slice(0, 10),
    checkInStartTime: row.check_in_start_time ?? null,
    checkInEndTime: row.check_in_end_time ?? null,
    checkOutStartTime: row.check_out_start_time ?? null,
    checkOutEndTime: row.check_out_end_time ?? null,
    timeZone: row.time_zone ?? null,
  };
}

async function findSite(companyId: string, fieldSiteId: string): Promise<FieldSiteRow | null> {
  const rows = await databasePool.query(
    `SELECT field_site_id, company_id, branch_id, site_code, site_name, latitude, longitude,
            geofence_radius_meters, is_active
       FROM attendance_field_sites
      WHERE company_id = ? AND field_site_id = ? AND deleted_at IS NULL
      LIMIT 1`,
    [companyId, fieldSiteId],
  );
  return (rows[0] as FieldSiteRow | undefined) ?? null;
}

function assertCompany(auth: AuthContext): string {
  if (!auth.companyId) {
    throw new AppError({ message: "A company context is required", statusCode: 403, code: "COMPANY_CONTEXT_REQUIRED" });
  }
  return auth.companyId;
}

function assertCompanyAdministrator(auth: AuthContext) {
  const isCompanyAdministrator = [...auth.roleCodes, ...auth.permissions].some((value) => {
    const normalized = value.trim().toUpperCase();
    return normalized === "COMPANY_ADMIN" || normalized === "COMP-ADMIN";
  });
  if (!auth.isPlatformAdmin && !isCompanyAdministrator) {
    throw new AppError({
      message: "Only a company administrator can manage attendance sites",
      statusCode: 403,
      code: "ATTENDANCE_FIELD_SITE_ADMIN_REQUIRED",
    });
  }
}

function departmentAdminDepartmentIds(auth: AuthContext): string[] {
  return auth.permissions.some((permission) => permission.trim().toUpperCase() === "DEPARTMENT_ADMIN")
    ? auth.departmentIds
    : [];
}

async function assertEmployeeDepartmentScope(employeeId: string, companyId: string, auth: AuthContext) {
  const departmentIds = departmentAdminDepartmentIds(auth);
  if (departmentIds.length === 0) return;
  const rows = await databasePool.query(
    `SELECT e.employee_id
       FROM employees e
       INNER JOIN employee_assignments ea ON ea.employee_id = e.employee_id AND ea.is_current = 1
      WHERE e.employee_id = ? AND e.company_id = ? AND e.deleted_at IS NULL
        AND ea.department_id IN (${departmentIds.map(() => "?").join(", ")})
      LIMIT 1`,
    [employeeId, companyId, ...departmentIds],
  );
  if (rows.length === 0) {
    throw new AppError({
      message: "You can manage attendance assignments only for employees in your department",
      statusCode: 403,
      code: "ATTENDANCE_WORK_MODE_EMPLOYEE_SCOPE_DENIED",
    });
  }
}

export async function listAttendanceFieldSites(auth: AuthContext) {
  const companyId = assertCompany(auth);
  const rows = await databasePool.query(
    `SELECT field_site_id, company_id, branch_id, site_code, site_name, latitude, longitude,
            geofence_radius_meters, is_active
       FROM attendance_field_sites
      WHERE company_id = ? AND deleted_at IS NULL
      ORDER BY is_active DESC, site_name ASC, field_site_id ASC`,
    [companyId],
  );
  return { fieldSites: (rows as FieldSiteRow[]).map(mapSite) };
}

export async function createAttendanceFieldSite(input: CreateFieldSiteInput, auth: AuthContext) {
  const companyId = assertCompany(auth);
  assertCompanyAdministrator(auth);
  if (input.branchId) {
    const branches = await databasePool.query(
      "SELECT branch_id FROM branches WHERE branch_id = ? AND company_id = ? AND deleted_at IS NULL LIMIT 1",
      [input.branchId, companyId],
    );
    if (branches.length === 0) {
      throw new AppError({ message: "Branch was not found", statusCode: 422, code: "ATTENDANCE_FIELD_SITE_BRANCH_NOT_FOUND" });
    }
  }
  const result = await databasePool.query(
    `INSERT INTO attendance_field_sites
       (company_id, branch_id, site_code, site_name, latitude, longitude, geofence_radius_meters, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [companyId, input.branchId ?? null, input.siteCode.trim().toUpperCase(), input.siteName.trim(),
      input.latitude, input.longitude, input.geofenceRadiusMeters, input.isActive ? 1 : 0],
  );
  const site = await findSite(companyId, String(result.insertId));
  if (!site) throw new Error("CREATED_ATTENDANCE_FIELD_SITE_NOT_FOUND");
  return mapSite(site);
}

export async function updateAttendanceFieldSite(fieldSiteId: string, input: UpdateFieldSiteInput, auth: AuthContext) {
  const companyId = assertCompany(auth);
  assertCompanyAdministrator(auth);
  const current = await findSite(companyId, fieldSiteId);
  if (!current) throw new AppError({ message: "Field site was not found", statusCode: 404, code: "ATTENDANCE_FIELD_SITE_NOT_FOUND" });
  if (input.branchId) {
    const branches = await databasePool.query(
      "SELECT branch_id FROM branches WHERE branch_id = ? AND company_id = ? AND deleted_at IS NULL LIMIT 1",
      [input.branchId, companyId],
    );
    if (branches.length === 0) {
      throw new AppError({ message: "Branch was not found", statusCode: 422, code: "ATTENDANCE_FIELD_SITE_BRANCH_NOT_FOUND" });
    }
  }
  const fields: string[] = [];
  const values: unknown[] = [];
  const add = (column: string, value: unknown) => { fields.push(`${column} = ?`); values.push(value); };
  if (input.branchId !== undefined) add("branch_id", input.branchId);
  if (input.siteCode !== undefined) add("site_code", input.siteCode.trim().toUpperCase());
  if (input.siteName !== undefined) add("site_name", input.siteName.trim());
  if (input.latitude !== undefined) add("latitude", input.latitude);
  if (input.longitude !== undefined) add("longitude", input.longitude);
  if (input.geofenceRadiusMeters !== undefined) add("geofence_radius_meters", input.geofenceRadiusMeters);
  if (input.isActive !== undefined) add("is_active", input.isActive ? 1 : 0);
  values.push(fieldSiteId, companyId);
  await databasePool.query(
    `UPDATE attendance_field_sites SET ${fields.join(", ")} WHERE field_site_id = ? AND company_id = ? AND deleted_at IS NULL`,
    values,
  );
  const updated = await findSite(companyId, fieldSiteId);
  if (!updated) throw new Error("UPDATED_ATTENDANCE_FIELD_SITE_NOT_FOUND");
  return mapSite(updated);
}

export async function listEmployeeAttendanceWorkModes(employeeId: string, auth: AuthContext) {
  const companyId = assertCompany(auth);
  await assertEmployeeDepartmentScope(employeeId, companyId, auth);
  const rows = await databasePool.query(
    `SELECT w.work_mode_assignment_id, w.employee_id, w.work_mode, w.field_site_id,
            w.effective_from, w.effective_to, s.site_name, s.site_code, s.latitude, s.longitude,
            s.geofence_radius_meters
       FROM employee_attendance_work_modes w
       LEFT JOIN attendance_field_sites s ON s.field_site_id = w.field_site_id
      WHERE w.company_id = ? AND w.employee_id = ? AND w.is_active = 1
      ORDER BY w.effective_from DESC, w.work_mode_assignment_id DESC`,
    [companyId, employeeId],
  );
  return { assignments: (rows as WorkModeRow[]).map(mapWorkMode) };
}

export async function listCompanyAttendanceWorkModes(workMode: "REMOTE" | "SITE" | undefined, auth: AuthContext) {
  const companyId = assertCompany(auth);
  const modeFilter = workMode ? "AND w.work_mode = ?" : "";
  const departmentIds = departmentAdminDepartmentIds(auth);
  const departmentFilter = departmentIds.length > 0
    ? `AND EXISTS (
        SELECT 1 FROM employee_assignments ea_scope
         WHERE ea_scope.employee_id = e.employee_id AND ea_scope.is_current = 1
           AND ea_scope.department_id IN (${departmentIds.map(() => "?").join(", ")})
      )`
    : "";
  const params = [...(workMode ? [companyId, workMode] : [companyId]), ...departmentIds];
  const rows = await databasePool.query(
    `SELECT w.work_mode_assignment_id, w.employee_id, w.work_mode, w.field_site_id,
            w.effective_from, w.effective_to, s.site_name, s.site_code, s.latitude, s.longitude,
            s.geofence_radius_meters,
            TRIM(CONCAT_WS(' ', e.first_name, e.middle_name, e.last_name)) AS employee_name,
            e.employee_code
       FROM employee_attendance_work_modes w
       INNER JOIN employees e ON e.employee_id = w.employee_id AND e.company_id = w.company_id
       LEFT JOIN attendance_field_sites s ON s.field_site_id = w.field_site_id
      WHERE w.company_id = ? AND w.is_active = 1 AND e.deleted_at IS NULL
        ${modeFilter} ${departmentFilter}
      ORDER BY e.first_name ASC, e.last_name ASC, w.effective_from DESC, w.work_mode_assignment_id DESC`,
    params,
  );
  return {
    assignments: (rows as WorkModeRow[]).map((row) => ({
      ...mapWorkMode(row),
      employeeName: row.employee_name ?? "",
      employeeCode: row.employee_code ?? "",
    })),
  };
}

export async function getSelfAttendanceWorkMode(auth: AuthContext) {
  const companyId = assertCompany(auth);
  if (!auth.employeeId) {
    throw new AppError({ message: "A linked employee account is required", statusCode: 403, code: "EMPLOYEE_ACCOUNT_REQUIRED" });
  }
  const timeZone = await findAttendanceEmployeeTimeZone(companyId, auth.employeeId);
  const dateParts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const parts = Object.fromEntries(dateParts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  const attendanceDate = `${parts.year}-${parts.month}-${parts.day}`;
  const assignment = await findEffectiveEmployeeAttendanceWorkMode(companyId, auth.employeeId, attendanceDate);
  // Employees without a dated Remote or Site override use the company-wide Office default.
  if (!assignment) return { assignment: null };

  const shiftAssignment = await findEffectiveEmployeeShiftAssignmentRecord(companyId, auth.employeeId, attendanceDate);
  let shiftId = shiftAssignment?.shift_id == null ? null : String(shiftAssignment.shift_id);
  if (shiftAssignment?.schedule_id != null) {
    const day = new Date(`${attendanceDate}T00:00:00.000Z`).getUTCDay();
    const dayOfWeek = day === 0 ? 7 : day;
    const scheduleDay = await findWorkScheduleDayRecord(companyId, String(shiftAssignment.schedule_id), dayOfWeek);
    if (scheduleDay) {
      const isWorkingDay = scheduleDay.is_working_day === true || Number(scheduleDay.is_working_day) === 1;
      shiftId = isWorkingDay && scheduleDay.shift_id !== null
        ? String(scheduleDay.shift_id)
        : isWorkingDay ? shiftId : null;
    }
  }
  const shift = shiftId ? await findShiftRecordById(companyId, shiftId) : null;
  return {
    assignment: {
      ...assignment,
      checkInStartTime: shift?.check_in_start_time ?? null,
      checkInEndTime: shift?.check_in_end_time ?? null,
      checkOutStartTime: shift?.check_out_start_time ?? null,
      checkOutEndTime: shift?.check_out_end_time ?? null,
      timeZone,
    },
  };
}

export async function assignEmployeeAttendanceWorkMode(employeeId: string, input: AssignWorkModeInput, auth: AuthContext) {
  const companyId = assertCompany(auth);
  await assertEmployeeDepartmentScope(employeeId, companyId, auth);
  const connection = await databasePool.getConnection();
  let started = false;
  try {
    await connection.beginTransaction();
    started = true;
    const employees = await connection.query(
      "SELECT employee_id FROM employees WHERE employee_id = ? AND company_id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE",
      [employeeId, companyId],
    );
    if (employees.length === 0) throw new AppError({ message: "Employee was not found", statusCode: 404, code: "EMPLOYEE_NOT_FOUND" });
    if (input.workMode === "SITE" && input.fieldSiteId) {
      const sites = await connection.query(
        "SELECT field_site_id FROM attendance_field_sites WHERE field_site_id = ? AND company_id = ? AND is_active = 1 AND deleted_at IS NULL LIMIT 1 FOR UPDATE",
        [input.fieldSiteId, companyId],
      );
      if (sites.length === 0) throw new AppError({ message: "Active field site was not found", statusCode: 422, code: "ATTENDANCE_FIELD_SITE_NOT_FOUND" });
    }
    const overlaps = await connection.query(
      `SELECT work_mode_assignment_id FROM employee_attendance_work_modes
        WHERE company_id = ? AND employee_id = ? AND is_active = 1
          AND effective_from <= COALESCE(?, '9999-12-31')
          AND COALESCE(effective_to, '9999-12-31') >= ?
        LIMIT 1 FOR UPDATE`,
      [companyId, employeeId, input.effectiveTo ?? null, input.effectiveFrom],
    );
    if (overlaps.length > 0) {
      throw new AppError({ message: "This employee already has an attendance work-mode assignment overlapping those dates", statusCode: 409, code: "ATTENDANCE_WORK_MODE_OVERLAP" });
    }
    const result = await connection.query(
      `INSERT INTO employee_attendance_work_modes
         (company_id, employee_id, work_mode, field_site_id, effective_from, effective_to, is_active)
       VALUES (?, ?, ?, ?, ?, ?, 1)`,
      [companyId, employeeId, input.workMode, input.fieldSiteId ?? null, input.effectiveFrom, input.effectiveTo ?? null],
    );
    await connection.commit();
    started = false;
    const rows = await databasePool.query(
      `SELECT w.work_mode_assignment_id, w.employee_id, w.work_mode, w.field_site_id,
              w.effective_from, w.effective_to, s.site_name, s.site_code, s.latitude, s.longitude,
              s.geofence_radius_meters
         FROM employee_attendance_work_modes w
         LEFT JOIN attendance_field_sites s ON s.field_site_id = w.field_site_id
        WHERE w.company_id = ? AND w.work_mode_assignment_id = ? LIMIT 1`,
      [companyId, String(result.insertId)],
    );
    const created = rows[0] as WorkModeRow | undefined;
    if (!created) throw new Error("CREATED_ATTENDANCE_WORK_MODE_NOT_FOUND");
    return mapWorkMode(created);
  } catch (error) {
    if (started) await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function updateEmployeeAttendanceWorkMode(employeeId: string, assignmentId: string, input: AssignWorkModeInput, auth: AuthContext) {
  const companyId = assertCompany(auth);
  await assertEmployeeDepartmentScope(employeeId, companyId, auth);
  const connection = await databasePool.getConnection();
  let started = false;
  try {
    await connection.beginTransaction();
    started = true;
    const employees = await connection.query(
      "SELECT employee_id FROM employees WHERE employee_id = ? AND company_id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE",
      [employeeId, companyId],
    );
    if (employees.length === 0) throw new AppError({ message: "Employee was not found", statusCode: 404, code: "EMPLOYEE_NOT_FOUND" });
    const existing = await connection.query(
      `SELECT work_mode_assignment_id FROM employee_attendance_work_modes
        WHERE work_mode_assignment_id = ? AND company_id = ? AND employee_id = ? AND is_active = 1
        LIMIT 1 FOR UPDATE`,
      [assignmentId, companyId, employeeId],
    );
    if (existing.length === 0) {
      throw new AppError({ message: "Active attendance work-mode assignment was not found", statusCode: 404, code: "ATTENDANCE_WORK_MODE_ASSIGNMENT_NOT_FOUND" });
    }
    if (input.workMode === "SITE" && input.fieldSiteId) {
      const sites = await connection.query(
        "SELECT field_site_id FROM attendance_field_sites WHERE field_site_id = ? AND company_id = ? AND is_active = 1 AND deleted_at IS NULL LIMIT 1 FOR UPDATE",
        [input.fieldSiteId, companyId],
      );
      if (sites.length === 0) throw new AppError({ message: "Active field site was not found", statusCode: 422, code: "ATTENDANCE_FIELD_SITE_NOT_FOUND" });
    }
    const overlaps = await connection.query(
      `SELECT work_mode_assignment_id FROM employee_attendance_work_modes
        WHERE company_id = ? AND employee_id = ? AND is_active = 1 AND work_mode_assignment_id <> ?
          AND effective_from <= COALESCE(?, '9999-12-31')
          AND COALESCE(effective_to, '9999-12-31') >= ?
        LIMIT 1 FOR UPDATE`,
      [companyId, employeeId, assignmentId, input.effectiveTo ?? null, input.effectiveFrom],
    );
    if (overlaps.length > 0) {
      throw new AppError({ message: "This employee already has an attendance work-mode assignment overlapping those dates", statusCode: 409, code: "ATTENDANCE_WORK_MODE_OVERLAP" });
    }
    await connection.query(
      `UPDATE employee_attendance_work_modes
          SET work_mode = ?, field_site_id = ?, effective_from = ?, effective_to = ?
        WHERE work_mode_assignment_id = ? AND company_id = ? AND employee_id = ? AND is_active = 1`,
      [input.workMode, input.fieldSiteId ?? null, input.effectiveFrom, input.effectiveTo ?? null, assignmentId, companyId, employeeId],
    );
    await connection.commit();
    started = false;
    const rows = await databasePool.query(
      `SELECT w.work_mode_assignment_id, w.employee_id, w.work_mode, w.field_site_id,
              w.effective_from, w.effective_to, s.site_name, s.site_code, s.latitude, s.longitude,
              s.geofence_radius_meters
         FROM employee_attendance_work_modes w
         LEFT JOIN attendance_field_sites s ON s.field_site_id = w.field_site_id
        WHERE w.company_id = ? AND w.work_mode_assignment_id = ? LIMIT 1`,
      [companyId, assignmentId],
    );
    const updated = rows[0] as WorkModeRow | undefined;
    if (!updated) throw new Error("UPDATED_ATTENDANCE_WORK_MODE_NOT_FOUND");
    return mapWorkMode(updated);
  } catch (error) {
    if (started) await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function deactivateEmployeeAttendanceWorkMode(employeeId: string, assignmentId: string, auth: AuthContext) {
  const companyId = assertCompany(auth);
  await assertEmployeeDepartmentScope(employeeId, companyId, auth);
  const result = await databasePool.query(
    `UPDATE employee_attendance_work_modes
        SET is_active = 0
      WHERE work_mode_assignment_id = ? AND company_id = ? AND employee_id = ? AND is_active = 1`,
    [assignmentId, companyId, employeeId],
  );
  if (Number(result.affectedRows) === 0) {
    throw new AppError({ message: "Active attendance work-mode assignment was not found", statusCode: 404, code: "ATTENDANCE_WORK_MODE_ASSIGNMENT_NOT_FOUND" });
  }
  return { assignmentId, isActive: false };
}

export async function findEffectiveEmployeeAttendanceWorkMode(companyId: string, employeeId: string, attendanceDate: string) {
  const rows = await databasePool.query(
    `SELECT w.work_mode_assignment_id, w.employee_id, w.work_mode, w.field_site_id,
            w.effective_from, w.effective_to, s.site_name, s.site_code, s.latitude, s.longitude,
            s.geofence_radius_meters, s.is_active AS site_is_active
       FROM employee_attendance_work_modes w
       LEFT JOIN attendance_field_sites s ON s.field_site_id = w.field_site_id
      WHERE w.company_id = ? AND w.employee_id = ? AND w.is_active = 1
        AND w.effective_from <= ? AND (w.effective_to IS NULL OR w.effective_to >= ?)
      ORDER BY w.effective_from DESC, w.work_mode_assignment_id DESC LIMIT 2`,
    [companyId, employeeId, attendanceDate, attendanceDate],
  );
  if (rows.length > 1) throw new AppError({ message: "Employee has overlapping attendance work-mode assignments", statusCode: 409, code: "ATTENDANCE_WORK_MODE_AMBIGUOUS" });
  const row = rows[0] as (WorkModeRow & { site_is_active?: number | boolean }) | undefined;
  if (!row) return null;
  if (row.work_mode === "SITE" && (row.field_site_id === null || !(row.site_is_active === true || Number(row.site_is_active) === 1))) {
    throw new AppError({ message: "Assigned field site is unavailable", statusCode: 409, code: "ATTENDANCE_FIELD_SITE_INACTIVE" });
  }
  return mapWorkMode(row);
}

export function assertFieldPunchInsideSite(
  assignment: NonNullable<Awaited<ReturnType<typeof findEffectiveEmployeeAttendanceWorkMode>>>,
  input: { latitude: number; longitude: number; accuracyMeters: number },
) {
  if (assignment.workMode !== "SITE" || assignment.latitude === null || assignment.longitude === null || assignment.geofenceRadiusMeters === null) {
    throw new AppError({ message: "A site assignment is required for field attendance", statusCode: 403, code: "ATTENDANCE_FIELD_SITE_ASSIGNMENT_REQUIRED" });
  }
  if (input.accuracyMeters > 100) {
    throw new AppError({ message: "Your location accuracy is too low. Move to an open area and try again.", statusCode: 422, code: "ATTENDANCE_LOCATION_ACCURACY_TOO_LOW" });
  }
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const earthRadiusMeters = 6_371_000;
  const latitudeDelta = radians(input.latitude - assignment.latitude);
  const longitudeDelta = radians(input.longitude - assignment.longitude);
  const startLatitude = radians(assignment.latitude);
  const endLatitude = radians(input.latitude);
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(startLatitude) * Math.cos(endLatitude) * Math.sin(longitudeDelta / 2) ** 2;
  const distanceMeters = 2 * earthRadiusMeters * Math.asin(Math.sqrt(haversine));
  if (distanceMeters + input.accuracyMeters > assignment.geofenceRadiusMeters) {
    throw new AppError({
      message: `Your GPS position is about ${Math.round(distanceMeters)} m from the site centre (accuracy ±${Math.round(input.accuracyMeters)} m), so it cannot be confirmed inside the ${assignment.geofenceRadiusMeters} m attendance radius. Check the site coordinates or radius, then try again.`,
      statusCode: 403,
      code: "ATTENDANCE_OUTSIDE_FIELD_SITE",
    });
  }
  return { distanceMeters: Math.round(distanceMeters), fieldSiteId: assignment.fieldSiteId };
}
