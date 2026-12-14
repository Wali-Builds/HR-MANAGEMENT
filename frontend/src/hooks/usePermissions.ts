import { useMemo } from "react";

import { useAuthStore } from "../app/store/auth.store";

export function usePermissions() {
  const user = useAuthStore((state) => state.user);

  return useMemo(() => {
    const permissionSet = new Set(
      user?.permissions ?? [],
    );

    // edited by wali: Give the Branch Admin marker only its agreed branch-scoped capabilities.
    const branchAdminPermissions = new Set([
      "branch.view",
      "department.view",
      "department.manage",
      "designation.view",
      "designation.manage",
      "position.view",
      "position.manage",
      "employee.view_all",
      "employee.view_self",
      "employee.create",
      "employee.update",
      "leave.period.view",
      "leave.request.view",
      "leave.request.approve",
      "leave.balance.view",
      "leave.balance.initialize",
      // added by wali: Let Branch Admins operate Attendance for employees and devices in their assigned branches.
      "attendance.view",
      // added by wali: Let Branch Admins finalize monthly attendance for employees in their assigned branches.
      "attendance.finalize",
      "attendance.adjustment.view",
      "attendance.adjustment.manage",
      "attendance.adjustment.approve",
      "attendance.scheduling.view",
      "attendance.scheduling.manage",
      "attendance.scheduling.assign",
      "biometric.manage",
    ]);
    const isBranchAdmin = Boolean(
      user?.companyId &&
      permissionSet.has("BRANCH_ADMIN"),
    );
    const isDepartmentAdmin = Boolean(
      user?.companyId &&
      (user?.departmentIds?.length ?? 0) > 0 &&
      permissionSet.has("DEPARTMENT_ADMIN"),
    );

    // edited by wali: Restrict workforce structure setup to the linked Company Admin.
    const isCompanyAdminOnlyPermission = (permission: string): boolean =>
      permission.startsWith("employee.") ||
      permission === "roles.manage" ||
      permission === "users.manage" ||
      permission === "branch.view" ||
      permission === "branch.manage" ||
      permission === "department.view" ||
      permission === "department.manage" ||
      permission === "designation.view" ||
      permission === "designation.manage" ||
      permission === "position.view" ||
      permission === "position.manage" ||
      // added by wali: Let tenant Company Admins view attendance and configure biometric devices.
      permission === "attendance.view" ||
      // added by wali: Match the backend rule so Company Admins can finalize reviewed attendance months.
      permission === "attendance.finalize" ||
      // added by wali: Let linked Company Admins access shift scheduling in their tenant.
      permission === "attendance.scheduling.view" ||
      permission === "attendance.scheduling.manage" ||
      permission === "biometric.manage" ||
      permission === "leave.balance.initialize" ||
      permission.startsWith("payroll.");

    // edited by wali: Give linked Company Administrators workforce and employee access within their tenant.
    // added by wali: A custom role such as HR_MAN can also receive Company Admin
    // access through the COMPANY_ADMIN permission without using the COMPANY_ADMIN role code.
    const isTenantCompanyAdmin = Boolean(
      !user?.isPlatformAdmin &&
      user?.companyId &&
      (
        // edited by wali: Normalize role markers so casing from legacy role records cannot hide Company Admin access.
        user.roleCodes.some(
          (roleCode) => ["COMPANY_ADMIN", "COMP-ADMIN"].includes(roleCode.trim().toUpperCase()),
        ) ||
        user.permissions?.some(
          (permission) => ["COMPANY_ADMIN", "COMP-ADMIN"].includes(permission.trim().toUpperCase()),
        )
      ),
    );
    const isCompanyAdminPermission = (permission: string): boolean =>
      isTenantCompanyAdmin &&
      (permission.startsWith("employee.") ||
        permission === "company.view" ||
        permission === "roles.manage" ||
        permission === "users.manage" ||
        permission === "company.manage" ||
        permission === "branch.view" ||
        permission === "branch.manage" ||
        permission === "department.view" ||
        permission === "department.manage" ||
        permission === "designation.view" ||
        permission === "designation.manage" ||
        permission === "position.view" ||
        permission === "position.manage" ||
        // added by wali: Keep tenant Company Admin finalization access consistent with the backend.
        permission === "attendance.finalize" ||
        permission === "attendance.scheduling.view" ||
        permission === "attendance.scheduling.manage" ||
        permission === "payroll.view" ||
        permission === "payroll.manage" ||
        permission === "payroll.approve");

    const hasPermission = (permission: string): boolean => {
      if (isDepartmentAdmin && permission === "leave.balance.initialize") {
        return false;
      }
      // edited by wali: Only linked Branch Admin accounts can open their own employee profile.
      if (
        isBranchAdmin &&
        branchAdminPermissions.has(permission) &&
        (permission !== "employee.view_self" || Boolean(user?.employeeId))
      ) {
        return true;
      }
      // Department Admin receives Branch Admin actions, limited to assigned departments.
      if (
        isDepartmentAdmin &&
        branchAdminPermissions.has(permission) &&
        permission !== "branch.view" &&
        permission !== "leave.balance.initialize" &&
        !permission.startsWith("attendance.scheduling.") &&
        permission !== "biometric.manage" &&
        (permission !== "employee.view_self" || Boolean(user?.employeeId))
      ) {
        return true;
      }
      // edited by wali: Normal employees can view only their own profile.
      // The EMPLOYEE permission represents normal employee self-service access.
      if (
        permission === "employee.view_self" &&
        !user?.isPlatformAdmin &&
        Boolean(user?.employeeId) &&
        (
          permissionSet.has("employee.view_self") ||
          permissionSet.has("EMPLOYEE")
        )
      ) {
        return true;
      }

      // Platform administrators can access everything.
      if (user?.isPlatformAdmin) {
        return true;
      }

      // Company Admin-only permissions are restricted to
      // Company Administrators within their own tenant.
      if (isCompanyAdminOnlyPermission(permission)) {
        return isTenantCompanyAdmin;
      }

      return Boolean(
        permissionSet.has(permission) ||
        (permission === "company.view" && permissionSet.has("company.manage")) ||
        isCompanyAdminPermission(permission),
      );
    };

    const hasAnyPermission = (
      permissions: string[],
    ): boolean =>
      permissions.some((permission) => hasPermission(permission));

    const hasAllPermissions = (
      permissions: string[],
    ): boolean =>
      permissions.every((permission) => hasPermission(permission));

    return {
      permissions: user?.permissions ?? [],
      roleCodes: user?.roleCodes ?? [],
      isPlatformAdmin:
        user?.isPlatformAdmin ?? false,
      isCompanyAdmin:
        isTenantCompanyAdmin,
      isBranchAdmin,
      isDepartmentAdmin,
      hasPermission,
      hasAnyPermission,
      hasAllPermissions,
    };
  }, [user]);
}
